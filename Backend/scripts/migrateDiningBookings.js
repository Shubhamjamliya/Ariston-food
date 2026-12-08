import 'dotenv/config';
import mongoose from 'mongoose';
import { FoodRestaurant } from '../src/modules/Food/restaurant/models/restaurant.model.js';
import { DiningTable } from '../src/modules/Food/dining/models/diningTable.model.js';
import { DiningSchedule } from '../src/modules/Food/dining/models/diningSchedule.model.js';
import { DiningTableLock } from '../src/modules/Food/dining/models/diningTableLock.model.js';
import { FoodDiningBooking } from '../src/modules/Food/dining/models/diningBooking.model.js';
import {
    ACTIVE_BOOKING_STATUSES,
    getBucketStarts,
    getScheduleForRestaurant,
    resolveBookingWindow
} from '../src/modules/Food/dining/services/diningSchedule.helper.js';

const applyChanges = process.argv.includes('--apply');

async function main() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('MONGODB_URI is not set in environment');
        process.exit(1);
    }

    await mongoose.connect(uri);
    console.log(`Connected to DB: ${mongoose.connection.name} (apply=${applyChanges})`);

    const restaurants = await FoodRestaurant.find({
        $or: [{ diningEnabled: true }, { 'diningSettings.enabled': true }]
    }).lean();

    console.log(`Found ${restaurants.length} dining-enabled restaurant(s).`);

    let schedulesCreated = 0;
    let tablesCreated = 0;
    let bookingsMigrated = 0;

    for (const rest of restaurants) {
        const existingSchedule = await DiningSchedule.findOne({ restaurantId: rest._id }).lean();
        if (!existingSchedule) {
            const fallback = await getScheduleForRestaurant(rest._id, rest);
            if (applyChanges) {
                await DiningSchedule.create(fallback);
            }
            schedulesCreated += 1;
        }

        const tableCount = await DiningTable.countDocuments({ restaurantId: rest._id });
        if (tableCount === 0) {
            const maxGuests = Math.max(4, Number(rest.diningSettings?.maxGuests) || 12);
            const approxTables = Math.max(1, Math.min(12, Math.ceil(maxGuests / 4)));
            if (applyChanges) {
                const starterTables = Array.from({ length: approxTables }, (_, idx) => ({
                    restaurantId: rest._id,
                    name: `T${idx + 1}`,
                    minSeats: 1,
                    maxSeats: 4,
                    area: 'Main Hall',
                    active: true
                }));
                await DiningTable.insertMany(starterTables);
            }
            tablesCreated += approxTables;
        }
    }

    const legacyBookings = await FoodDiningBooking.find({
        $or: [{ startAt: null }, { startAt: { $exists: false } }]
    });

    console.log(`Found ${legacyBookings.length} legacy booking(s) without startAt.`);

    for (const bk of legacyBookings) {
        const schedule = await getScheduleForRestaurant(bk.restaurantId);
        const window = resolveBookingWindow({
            date: bk.date,
            timeSlot: bk.timeSlot,
            schedule
        });
        if (!window) continue;

        bookingsMigrated += 1;
        if (!applyChanges) continue;

        bk.startAt = window.startAt;
        bk.endAt = window.endAt;
        if (!bk.source) bk.source = 'online';

        if (ACTIVE_BOOKING_STATUSES.includes(bk.status) && bk.endAt > new Date() && !bk.tableId) {
            const fittingTables = await DiningTable.find({
                restaurantId: bk.restaurantId,
                active: true,
                minSeats: { $lte: bk.guests },
                maxSeats: { $gte: bk.guests }
            })
                .sort({ maxSeats: 1, name: 1 })
                .lean();

            const buckets = getBucketStarts(bk.startAt, bk.endAt, schedule.bufferMin);
            for (const table of fittingTables) {
                const collision = await DiningTableLock.findOne({
                    tableId: table._id,
                    bucketStart: { $in: buckets }
                }).lean();
                if (!collision) {
                    bk.tableId = table._id;
                    bk.tableName = table.name;
                    await DiningTableLock.insertMany(
                        buckets.map((bucketStart) => ({
                            restaurantId: bk.restaurantId,
                            tableId: table._id,
                            bookingId: bk._id,
                            bucketStart
                        }))
                    );
                    break;
                }
            }
        }

        await bk.save();
    }

    console.log({
        mode: applyChanges ? 'APPLIED' : 'DRY_RUN',
        schedulesCreated,
        tablesCreated,
        bookingsMigrated
    });

    await mongoose.disconnect();
}

main().catch(async (err) => {
    console.error('Migration failed:', err);
    await mongoose.disconnect();
    process.exit(1);
});
