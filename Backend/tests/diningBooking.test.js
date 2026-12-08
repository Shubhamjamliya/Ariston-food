import 'dotenv/config';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { FoodRestaurant } from '../src/modules/Food/restaurant/models/restaurant.model.js';
import { DiningTable } from '../src/modules/Food/dining/models/diningTable.model.js';
import { DiningSchedule } from '../src/modules/Food/dining/models/diningSchedule.model.js';
import { DiningTableLock } from '../src/modules/Food/dining/models/diningTableLock.model.js';
import { FoodDiningBooking } from '../src/modules/Food/dining/models/diningBooking.model.js';
import * as configService from '../src/modules/Food/dining/services/diningConfig.service.js';
import * as bookingService from '../src/modules/Food/dining/services/diningBooking.service.js';
import { addDaysIST, toISTDateString } from '../src/modules/Food/dining/services/diningSchedule.helper.js';

process.env.NODE_ENV = 'test';

const TEST_DB_NAME = `ariston_dining_test_${Date.now()}`;
const FUTURE_DATE = addDaysIST(toISTDateString(new Date()), 3);

async function seedRestaurant({
    openTime = '11:00',
    closeTime = '23:00',
    slotIntervalMin = 30,
    diningDurationMin = 90,
    bufferMin = 15,
    maxActiveBookingsPerUser = 3
} = {}) {
    const ownerPhone = `999${Math.floor(1000000 + Math.random() * 8999999)}`;
    const rest = await FoodRestaurant.create({
        restaurantName: 'Test Bistro',
        ownerName: 'Tester',
        ownerPhone,
        slug: `test-bistro-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        diningEnabled: true
    });

    await DiningSchedule.create({
        restaurantId: rest._id,
        weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
            day,
            isOpen: true,
            openTime,
            closeTime
        })),
        slotIntervalMin,
        diningDurationMin,
        bufferMin,
        cutoffMin: 30,
        advanceDays: 14,
        maxActiveBookingsPerUser
    });

    return rest;
}

describe('Dynamic Table Booking System (Isolated Test DB)', () => {
    before(async () => {
        const uri = process.env.MONGODB_URI;
        assert.ok(uri, 'MONGODB_URI must be set in Backend/.env');
        await mongoose.connect(uri, { dbName: TEST_DB_NAME });
        await Promise.all([
            FoodRestaurant.syncIndexes(),
            DiningTable.syncIndexes(),
            DiningSchedule.syncIndexes(),
            DiningTableLock.syncIndexes(),
            FoodDiningBooking.syncIndexes()
        ]);
    });

    after(async () => {
        if (mongoose.connection.readyState === 1) {
            await mongoose.connection.dropDatabase();
            await mongoose.disconnect();
        }
    });

    beforeEach(async () => {
        await Promise.all([
            FoodDiningBooking.deleteMany({}),
            DiningTableLock.deleteMany({}),
            DiningTable.deleteMany({}),
            DiningSchedule.deleteMany({}),
            FoodRestaurant.deleteMany({})
        ]);
    });

    it('20 concurrent requests for the last table produce exactly 1 booking and 19 conflicts', async () => {
        const rest = await seedRestaurant();
        const table = await configService.createTable(rest._id, {
            name: 'Last-Table',
            minSeats: 1,
            maxSeats: 4,
            area: 'Main Hall'
        });

        const requests = Array.from({ length: 20 }, () => {
            const userId = new mongoose.Types.ObjectId();
            return bookingService.createBooking(
                userId,
                {
                    restaurantId: rest._id,
                    date: FUTURE_DATE,
                    timeSlot: '7:00 PM',
                    guests: 2
                },
                { skipNotifications: true }
            );
        });

        const results = await Promise.allSettled(requests);
        const fulfilled = results.filter((r) => r.status === 'fulfilled');
        const rejected = results.filter((r) => r.status === 'rejected');

        assert.equal(fulfilled.length, 1, 'Expected exactly 1 successful booking');
        assert.equal(rejected.length, 19, 'Expected 19 rejected bookings');
        assert.equal(String(fulfilled[0].value.tableId), String(table._id));

        const totalBookings = await FoodDiningBooking.countDocuments({ restaurantId: rest._id });
        assert.equal(totalBookings, 1);

        // 90m duration + 15m buffer = 105m -> 7 buckets of 15m
        const totalLocks = await DiningTableLock.countDocuments({ restaurantId: rest._id });
        assert.equal(totalLocks, 7);
    });

    it('auto-assigns the smallest fitting table and blocks large parties without merging tables', async () => {
        const rest = await seedRestaurant();
        const small = await configService.createTable(rest._id, {
            name: 'T-Small',
            minSeats: 1,
            maxSeats: 2
        });
        await configService.createTable(rest._id, {
            name: 'T-Large',
            minSeats: 2,
            maxSeats: 6
        });

        const userId = new mongoose.Types.ObjectId();
        const booking = await bookingService.createBooking(
            userId,
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true }
        );
        assert.equal(String(booking.tableId), String(small._id));

        await assert.rejects(
            () =>
                bookingService.createBooking(
                    new mongoose.Types.ObjectId(),
                    { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 8 },
                    { skipNotifications: true }
                ),
            /up to 6 guests/i
        );
    });

    it('releases locks on cancellation, no-show, and early completion', async () => {
        const rest = await seedRestaurant();
        await configService.createTable(rest._id, { name: 'T1', minSeats: 1, maxSeats: 4 });

        // 1. Cancel releases locks
        const u1 = new mongoose.Types.ObjectId();
        const b1 = await bookingService.createBooking(
            u1,
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true }
        );
        await bookingService.updateBookingStatus(b1._id, 'cancelled', { role: 'USER', userId: u1 });
        assert.equal(await DiningTableLock.countDocuments({ bookingId: b1._id }), 0);

        // 2. No-show releases locks
        const u2 = new mongoose.Types.ObjectId();
        const b2 = await bookingService.createBooking(
            u2,
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true }
        );
        await bookingService.updateBookingStatus(b2._id, 'no-show', {
            role: 'RESTAURANT',
            userId: rest._id,
            now: new Date(new Date(b2.startAt).getTime() + 16 * 60 * 1000)
        });
        assert.equal(await DiningTableLock.countDocuments({ bookingId: b2._id }), 0);

        // 3. Early completion releases locks
        const u3 = new mongoose.Types.ObjectId();
        const b3 = await bookingService.createBooking(
            u3,
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true }
        );
        await bookingService.updateBookingStatus(b3._id, 'seated', {
            role: 'RESTAURANT',
            userId: rest._id
        });
        await bookingService.updateBookingStatus(b3._id, 'completed', {
            role: 'RESTAURANT',
            userId: rest._id
        });
        assert.equal(await DiningTableLock.countDocuments({ bookingId: b3._id }), 0);

        // Slot is now free again
        const b4 = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true }
        );
        assert.equal(b4.status, 'confirmed');
    });

    it('blocks overlapping times (duration + buffer) and allows immediately after buffer', async () => {
        const rest = await seedRestaurant({ diningDurationMin: 90, bufferMin: 15, slotIntervalMin: 15 });
        await configService.createTable(rest._id, { name: 'T1', minSeats: 1, maxSeats: 4 });

        // 19:00 -> occupies 19:00..20:45 (with 15m buffer)
        await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true }
        );

        // 20:00 overlaps -> must fail
        await assert.rejects(
            () =>
                bookingService.createBooking(
                    new mongoose.Types.ObjectId(),
                    { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '20:00', guests: 2 },
                    { skipNotifications: true }
                ),
            /just taken/i
        );

        // 20:30 overlaps buffer (20:30..20:45) -> must fail
        await assert.rejects(
            () =>
                bookingService.createBooking(
                    new mongoose.Types.ObjectId(),
                    { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '20:30', guests: 2 },
                    { skipNotifications: true }
                ),
            /just taken/i
        );

        // 20:45 starts right when buffer ends -> must succeed
        const afterBuffer = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '20:45', guests: 2 },
            { skipNotifications: true }
        );
        assert.equal(afterBuffer.status, 'confirmed');
    });

    it('blocks disabling a table with future bookings unless autoReassign is requested, and excludes disabled tables', async () => {
        const rest = await seedRestaurant();
        const t1 = await configService.createTable(rest._id, { name: 'T1', minSeats: 1, maxSeats: 4 });
        const t2 = await configService.createTable(rest._id, { name: 'T2', minSeats: 1, maxSeats: 4 });

        const bk = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true }
        );
        assert.equal(String(bk.tableId), String(t1._id));

        // Disabling T1 without reassign fails with 409
        await assert.rejects(
            () => configService.updateTable(rest._id, t1._id, { active: false }),
            (err) => err.statusCode === 409 && err.details?.code === 'TABLE_HAS_FUTURE_BOOKINGS'
        );

        // Disabling T1 with autoReassign moves booking & locks to T2
        const updatedT1 = await configService.updateTable(rest._id, t1._id, {
            active: false,
            autoReassign: true
        });
        assert.equal(updatedT1.active, false);

        const movedBooking = await FoodDiningBooking.findById(bk._id).lean();
        assert.equal(String(movedBooking.tableId), String(t2._id));
        const lockOnT2 = await DiningTableLock.countDocuments({ bookingId: bk._id, tableId: t2._id });
        assert.equal(lockOnT2, 7);
    });

    it('handles IST past-midnight slots accurately', async () => {
        const rest = await seedRestaurant({
            openTime: '20:00',
            closeTime: '02:00', // Past midnight IST
            slotIntervalMin: 30,
            diningDurationMin: 90,
            bufferMin: 15
        });
        await configService.createTable(rest._id, { name: 'Late-1', minSeats: 1, maxSeats: 4 });

        const availability = await configService.getLiveAvailability(rest._id, {
            date: FUTURE_DATE,
            guests: 2
        });

        assert.equal(availability.isOpen, true);
        assert.equal(availability.crossesMidnight, true);
        const midnightSlot = availability.slots.find((s) => s.time24 === '00:30');
        assert.ok(midnightSlot, 'Expected 00:30 past-midnight slot to be generated');
        assert.equal(midnightSlot.isPastMidnight, true);
        assert.equal(midnightSlot.available, true);

        const lateBooking = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '12:30 AM', guests: 2 },
            { skipNotifications: true }
        );
        assert.equal(lateBooking.status, 'confirmed');
        // 00:30 IST on the next day > 20:00 IST on FUTURE_DATE
        const slot2000 = availability.slots.find((s) => s.time24 === '20:00');
        assert.ok(new Date(lateBooking.startAt).getTime() > new Date(slot2000.startAt).getTime());
    });

    it('enforces active bookings per user limit', async () => {
        const rest = await seedRestaurant({ maxActiveBookingsPerUser: 2 });
        await configService.createTable(rest._id, { name: 'T1', minSeats: 1, maxSeats: 4 });
        const userId = new mongoose.Types.ObjectId();

        await bookingService.createBooking(
            userId,
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '12:00', guests: 2 },
            { skipNotifications: true }
        );
        await bookingService.createBooking(
            userId,
            { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '15:00', guests: 2 },
            { skipNotifications: true }
        );

        await assert.rejects(
            () =>
                bookingService.createBooking(
                    userId,
                    { restaurantId: rest._id, date: FUTURE_DATE, timeSlot: '18:00', guests: 2 },
                    { skipNotifications: true }
                ),
            /at most 2 active table bookings/i
        );
    });
});
