import 'dotenv/config';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { FoodRestaurant } from '../src/modules/Food/restaurant/models/restaurant.model.js';
import { DiningTable } from '../src/modules/Food/dining/models/diningTable.model.js';
import { DiningSchedule } from '../src/modules/Food/dining/models/diningSchedule.model.js';
import { DiningTableLock } from '../src/modules/Food/dining/models/diningTableLock.model.js';
import { DiningSettings, DiningSettingsAuditLog } from '../src/modules/Food/dining/models/diningSettings.model.js';
import { FoodDiningBooking } from '../src/modules/Food/dining/models/diningBooking.model.js';
import * as configService from '../src/modules/Food/dining/services/diningConfig.service.js';
import * as bookingService from '../src/modules/Food/dining/services/diningBooking.service.js';
import * as settingsService from '../src/modules/Food/dining/services/diningSettings.service.js';
import { addDaysIST, toISTDateString } from '../src/modules/Food/dining/services/diningSchedule.helper.js';

process.env.NODE_ENV = 'test';

const TEST_DB_NAME = `ariston_paid_dining_test_${Date.now()}`;
const FUTURE_DATE = addDaysIST(toISTDateString(new Date()), 3);

function makeMockRazorpayGateway({ refundCalls = [] } = {}) {
    let orderCounter = 1;
    return {
        getRazorpayKeyId: () => 'rzp_test_mock_key',
        createRazorpayOrder: async (amountPaise, currency, receipt) => ({
            id: `order_test_${orderCounter++}_${receipt}`,
            amount: amountPaise,
            currency
        }),
        verifyPaymentSignature: (orderId, paymentId, signature) =>
            Boolean(orderId && paymentId && signature === 'valid_sig'),
        initiateRazorpayRefund: async (paymentId, amount, notes) => {
            refundCalls.push({ paymentId, amount, notes });
            return {
                success: true,
                refundId: `rfnd_test_${refundCalls.length}`,
                status: 'processed'
            };
        }
    };
}

async function seedPaidRestaurant(bookingFee = 525) {
    const ownerPhone = `988${Math.floor(1000000 + Math.random() * 8999999)}`;
    const rest = await FoodRestaurant.create({
        restaurantName: 'Paid Dining Bistro',
        ownerName: 'Tester',
        ownerPhone,
        gstNumber: '27AABCU9603R1ZM',
        slug: `paid-bistro-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        diningEnabled: true
    });

    await DiningSchedule.create({
        restaurantId: rest._id,
        weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
            day,
            isOpen: true,
            openTime: '11:00',
            closeTime: '23:00'
        })),
        slotIntervalMin: 30,
        diningDurationMin: 90,
        bufferMin: 15,
        cutoffMin: 30,
        advanceDays: 14,
        maxActiveBookingsPerUser: 5
    });

    const table = await configService.createTable(rest._id, {
        name: 'VIP-1',
        minSeats: 1,
        maxSeats: 4,
        area: 'Lounge',
        bookingFee
    });

    return { rest, table };
}

describe('Paid Table Booking System (Razorpay Test/Mocked)', () => {
    before(async () => {
        const uri = process.env.MONGODB_URI;
        assert.ok(uri, 'MONGODB_URI must be set in Backend/.env');
        await mongoose.connect(uri, { dbName: TEST_DB_NAME });
        await Promise.all([
            FoodRestaurant.syncIndexes(),
            DiningTable.syncIndexes(),
            DiningSchedule.syncIndexes(),
            DiningTableLock.syncIndexes(),
            DiningSettings.syncIndexes(),
            DiningSettingsAuditLog.syncIndexes(),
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
            DiningSettings.deleteMany({}),
            DiningSettingsAuditLog.deleteMany({}),
            FoodRestaurant.deleteMany({})
        ]);
    });

    it('creates pending_payment hold, verifies signature, saves GST snapshot & unique bill, and supports Pay at Restaurant (cash)', async () => {
        const { rest, table } = await seedPaidRestaurant(525);
        const gateway = makeMockRazorpayGateway();
        const userId = new mongoose.Types.ObjectId();

        // Client-sent price must be ignored; server computes 525 with 5% GST-inclusive -> base 500, cgst 12.5, sgst 12.5
        const pending = await bookingService.createBooking(
            userId,
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2, amount: 1 },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        assert.equal(pending.status, 'pending_payment');
        assert.equal(pending.pricing.totalAmount, 525);
        assert.equal(pending.pricing.baseAmount, 500);
        assert.equal(pending.pricing.cgst, 12.5);
        assert.equal(pending.pricing.sgst, 12.5);
        assert.equal(pending.pricing.gstin, '27AABCU9603R1ZM');
        assert.ok(pending.razorpay?.orderId);
        assert.equal(await DiningTableLock.countDocuments({ bookingId: pending._id }), 7);

        // Verify signature -> confirmed + unique bill
        const verified = await bookingService.confirmPaidBookingPayment(
            {
                bookingId: pending._id,
                razorpayOrderId: pending.razorpay.orderId,
                razorpayPaymentId: 'pay_test_1',
                razorpaySignature: 'valid_sig'
            },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        assert.equal(verified.alreadyConfirmed, false);
        assert.equal(verified.booking.status, 'confirmed');
        assert.equal(verified.booking.payment.status, 'paid');
        assert.equal(verified.booking.bill.fileName, `dining-bill-${pending.bookingId}.pdf`);
        assert.equal(verified.booking.bill.status, 'pending');

        // Pay at Restaurant (cash) confirms immediately with pending cash payment
        const cashBooking = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '21:00', guests: 2, paymentMethod: 'cash' },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        assert.equal(cashBooking.status, 'confirmed');
        assert.equal(cashBooking.payment.method, 'cash');
        assert.equal(cashBooking.payment.status, 'pending');
        assert.equal(cashBooking.pricing.totalAmount, 525);
        assert.equal(cashBooking.bill.fileName, `dining-bill-${cashBooking.bookingId}.pdf`);
    });

    it('handles payment failure by releasing locks immediately', async () => {
        const { rest, table } = await seedPaidRestaurant(525);
        const gateway = makeMockRazorpayGateway();
        const pending = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        const failed = await bookingService.failPaidBookingPayment(pending._id, 'User dismissed Razorpay');
        assert.equal(failed.status, 'cancelled');
        assert.equal(failed.payment.status, 'failed');
        assert.equal(await DiningTableLock.countDocuments({ bookingId: pending._id }), 0);
    });

    it('releases locks after 10-minute expiry and auto-refunds late payment if table was taken', async () => {
        const refundCalls = [];
        const gateway = makeMockRazorpayGateway({ refundCalls });
        const { rest, table } = await seedPaidRestaurant(525);

        const t0 = new Date();
        const pending1 = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway, now: t0 }
        );

        // Simulate 11 minutes passing -> hold expires
        const tAfter = new Date(t0.getTime() + 11 * 60 * 1000);
        const released = await configService.releaseExpiredPaymentHolds(rest._id, tAfter);
        assert.equal(released, 1);
        assert.equal(await DiningTableLock.countDocuments({ bookingId: pending1._id }), 0);

        // Another user books and pays for the now-free table
        const pending2 = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway, now: tAfter }
        );
        await bookingService.confirmPaidBookingPayment(
            {
                bookingId: pending2._id,
                razorpayOrderId: pending2.razorpay.orderId,
                razorpayPaymentId: 'pay_test_2',
                razorpaySignature: 'valid_sig'
            },
            { skipNotifications: true, razorpayGateway: gateway, now: tAfter }
        );

        // Late webhook arrives for pending1 -> table is taken -> auto-refund!
        const lateRes = await bookingService.confirmPaidBookingPayment(
            {
                razorpayOrderId: pending1.razorpay.orderId,
                razorpayPaymentId: 'pay_test_late_1',
                fromWebhook: true
            },
            { skipNotifications: true, razorpayGateway: gateway, now: tAfter }
        );
        assert.equal(lateRes.refunded, true);
        assert.equal(lateRes.booking.status, 'cancelled');
        assert.equal(lateRes.booking.payment.status, 'refunded');
        assert.equal(refundCalls.length, 1);
        assert.equal(refundCalls[0].paymentId, 'pay_test_late_1');
        assert.equal(refundCalls[0].amount, 525);
    });

    it('is idempotent when both verify-payment and duplicate webhooks arrive', async () => {
        const { rest, table } = await seedPaidRestaurant(525);
        const gateway = makeMockRazorpayGateway();
        const pending = await bookingService.createBooking(
            new mongoose.Types.ObjectId(),
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway }
        );

        const first = await bookingService.confirmPaidBookingPayment(
            {
                bookingId: pending._id,
                razorpayOrderId: pending.razorpay.orderId,
                razorpayPaymentId: 'pay_test_dup',
                razorpaySignature: 'valid_sig'
            },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        assert.equal(first.alreadyConfirmed, false);

        const second = await bookingService.confirmPaidBookingPayment(
            {
                razorpayOrderId: pending.razorpay.orderId,
                razorpayPaymentId: 'pay_test_dup',
                fromWebhook: true
            },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        assert.equal(second.alreadyConfirmed, true);
        assert.equal(second.booking.status, 'confirmed');
    });

    it('enforces refund window (2h), staff cancel (100% refund), and 15-min no-show grace period', async () => {
        const refundCalls = [];
        const gateway = makeMockRazorpayGateway({ refundCalls });
        const { rest, table } = await seedPaidRestaurant(525);

        // 1. Customer cancel >= 2h before slot -> 100% refund
        const u1 = new mongoose.Types.ObjectId();
        const p1 = await bookingService.createBooking(
            u1,
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        await bookingService.confirmPaidBookingPayment(
            { bookingId: p1._id, razorpayOrderId: p1.razorpay.orderId, razorpayPaymentId: 'pay_u1', razorpaySignature: 'valid_sig' },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        const startMs = new Date(p1.startAt).getTime();
        const c1 = await bookingService.updateBookingStatus(p1._id, 'cancelled', {
            role: 'USER',
            userId: u1,
            now: new Date(startMs - 150 * 60 * 1000),
            razorpayGateway: gateway
        });
        assert.equal(c1.payment.status, 'refunded');
        assert.equal(refundCalls.length, 1);

        // 2. Customer cancel < 2h before slot -> 0% refund
        const u2 = new mongoose.Types.ObjectId();
        const p2 = await bookingService.createBooking(
            u2,
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        await bookingService.confirmPaidBookingPayment(
            { bookingId: p2._id, razorpayOrderId: p2.razorpay.orderId, razorpayPaymentId: 'pay_u2', razorpaySignature: 'valid_sig' },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        const c2 = await bookingService.updateBookingStatus(p2._id, 'cancelled', {
            role: 'USER',
            userId: u2,
            now: new Date(startMs - 60 * 60 * 1000),
            razorpayGateway: gateway
        });
        assert.equal(c2.payment.status, 'paid');
        assert.equal(c2.payment.refundStatus, 'not_eligible');
        assert.equal(refundCalls.length, 1);

        // 3. No-show blocked before 15m grace, allowed after 15m with 0% refund
        const u3 = new mongoose.Types.ObjectId();
        const p3 = await bookingService.createBooking(
            u3,
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        await bookingService.confirmPaidBookingPayment(
            { bookingId: p3._id, razorpayOrderId: p3.razorpay.orderId, razorpayPaymentId: 'pay_u3', razorpaySignature: 'valid_sig' },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        await assert.rejects(
            () =>
                bookingService.updateBookingStatus(p3._id, 'no-show', {
                    role: 'RESTAURANT',
                    userId: rest._id,
                    now: new Date(startMs + 10 * 60 * 1000)
                }),
            /15 minutes after/i
        );
        const ns = await bookingService.updateBookingStatus(p3._id, 'no-show', {
            role: 'RESTAURANT',
            userId: rest._id,
            now: new Date(startMs + 16 * 60 * 1000),
            razorpayGateway: gateway
        });
        assert.equal(ns.status, 'no-show');
        assert.equal(ns.payment.refundStatus, 'not_eligible');

        // 4. Staff cancel anytime -> 100% refund
        const u4 = new mongoose.Types.ObjectId();
        const p4 = await bookingService.createBooking(
            u4,
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        await bookingService.confirmPaidBookingPayment(
            { bookingId: p4._id, razorpayOrderId: p4.razorpay.orderId, razorpayPaymentId: 'pay_u4', razorpaySignature: 'valid_sig' },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        const c4 = await bookingService.updateBookingStatus(p4._id, 'cancelled', {
            role: 'RESTAURANT',
            userId: rest._id,
            now: new Date(startMs - 5 * 60 * 1000),
            razorpayGateway: gateway
        });
        assert.equal(c4.payment.status, 'refunded');
        assert.equal(refundCalls.length, 2);
    });

    it('logs GST rate changes with admin audit, isolates existing bookings, tracks bill reprints, and deducts food bill without double GST', async () => {
        const gateway = makeMockRazorpayGateway();
        const { rest, table } = await seedPaidRestaurant(525);
        const adminId = new mongoose.Types.ObjectId();

        // Non-admin rejected
        await assert.rejects(
            () => settingsService.updateDiningGlobalSettings({ gstRate: 18 }, { role: 'USER', userId: adminId }),
            /Only authorized admins/i
        );
        // Invalid rate > 28 rejected
        await assert.rejects(
            () => settingsService.updateDiningGlobalSettings({ gstRate: 35 }, { role: 'ADMIN', userId: adminId }),
            /between 0 and 28/i
        );

        // Book at 5% GST
        const u1 = new mongoose.Types.ObjectId();
        const b1 = await bookingService.createBooking(
            u1,
            { restaurantId: rest._id, tableId: table._id, date: FUTURE_DATE, timeSlot: '19:00', guests: 2 },
            { skipNotifications: true, razorpayGateway: gateway }
        );
        await bookingService.confirmPaidBookingPayment(
            { bookingId: b1._id, razorpayOrderId: b1.razorpay.orderId, razorpayPaymentId: 'pay_b1', razorpaySignature: 'valid_sig' },
            { skipNotifications: true, razorpayGateway: gateway }
        );

        // Admin changes GST to 18% -> audit logged, b1 retains 5%
        await settingsService.updateDiningGlobalSettings(
            { gstRate: 18 },
            { role: 'ADMIN', userId: adminId, email: 'admin@ariston.test' }
        );
        const logs = await settingsService.listDiningSettingsAuditLogs();
        assert.equal(logs.length, 1);
        assert.equal(logs[0].oldValue, 5);
        assert.equal(logs[0].newValue, 18);

        const reloadedB1 = await FoodDiningBooking.findById(b1._id).lean();
        assert.equal(reloadedB1.pricing.gstRate, 5);

        // Bill reprint tracking
        const failedBill = await bookingService.updateBookingBillStatus(
            b1._id,
            { status: 'failed', error: 'Printer offline' },
            { role: 'RESTAURANT', userId: rest._id }
        );
        assert.equal(failedBill.bill.status, 'failed');
        assert.equal(failedBill.bill.printAttempts, 1);

        const printedBill = await bookingService.updateBookingBillStatus(
            b1._id,
            { status: 'printed' },
            { role: 'RESTAURANT', userId: rest._id }
        );
        assert.equal(printedBill.bill.status, 'printed');
        assert.equal(printedBill.bill.printAttempts, 2);

        // Deduct advance from food bill without double GST (1000 + 50 tax = 1050 minus 525 -> 25 netTax, 525 total)
        const deducted = await bookingService.applyDiningAdvanceToOrderPricing({
            diningBookingId: b1._id,
            userId: u1,
            restaurantId: rest._id,
            pricing: { subtotal: 1000, tax: 50, total: 1050 }
        });
        assert.equal(deducted.pricing.tax, 25);
        assert.equal(deducted.pricing.total, 525);
        assert.equal(deducted.pricing.diningAdvance.appliedAmount, 525);

        // Food bill lower than advance -> total floors at 0, no refund
        const lowerFood = await bookingService.applyDiningAdvanceToOrderPricing({
            diningBookingId: b1._id,
            userId: u1,
            restaurantId: rest._id,
            pricing: { subtotal: 300, tax: 15, total: 315 }
        });
        assert.equal(lowerFood.pricing.total, 0);
        assert.equal(lowerFood.pricing.tax, 0);
        assert.equal(lowerFood.pricing.diningAdvance.appliedAmount, 315);
    });
});
