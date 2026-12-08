import mongoose from 'mongoose';
import { ValidationError, ForbiddenError, NotFoundError } from '../../../../core/auth/errors.js';
import '../../../../core/users/user.model.js';
import { FoodDiningBooking } from '../models/diningBooking.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { DiningTable } from '../models/diningTable.model.js';
import { DiningTableLock } from '../models/diningTableLock.model.js';
import { ConflictError, releaseExpiredPaymentHolds, resolveRestaurant } from './diningConfig.service.js';
import { computeBookingGstBreakdown, getDiningGlobalSettings } from './diningSettings.service.js';
import * as defaultRazorpayHelper from '../../orders/helpers/razorpay.helper.js';
import {
    ACTIVE_BOOKING_STATUSES,
    PAYMENT_HOLD_MS,
    RELEASE_LOCK_STATUSES,
    addDaysIST,
    getBucketStarts,
    getScheduleForRestaurant,
    istDateTimeToUTC,
    resolveBookingWindow,
    resolveDayWindow,
    toISTDateString
} from './diningSchedule.helper.js';

const MAX_TX_RETRIES = 4;

function isRetryableTxError(err) {
    if (!err) return false;
    if (err.code === 11000) return true; // Concurrent lock collision -> retry to pick next free table
    if (typeof err.hasErrorLabel === 'function') {
        if (err.hasErrorLabel('TransientTransactionError') || err.hasErrorLabel('UnknownTransactionCommitResult')) {
            return true;
        }
    }
    return err.code === 112 || /WriteConflict/i.test(err.message || '');
}

function formatBooking(bookingDoc) {
    if (!bookingDoc) return null;
    const booking = bookingDoc.toObject ? bookingDoc.toObject() : bookingDoc;

    let restaurantObj = null;
    if (booking.restaurantId && typeof booking.restaurantId === 'object') {
        const rest = booking.restaurantId;
        const coverImage = Array.isArray(rest.coverImages)
            ? rest.coverImages.map((img) => (typeof img === 'string' ? img : img?.url || '')).find(Boolean)
            : '';
        const profilePhoto = typeof rest.profileImage === 'string'
            ? rest.profileImage
            : (rest.profileImage?.url || '');

        restaurantObj = {
            _id: rest._id,
            id: rest._id,
            name: rest.restaurantName || rest.name || 'Restaurant',
            restaurantName: rest.restaurantName || rest.name || 'Restaurant',
            profileImage: rest.profileImage || null,
            image: coverImage || profilePhoto || '',
            location: rest.location || null,
            slug: rest.slug || '',
            gstNumber: rest.gstNumber || ''
        };
    } else if (booking.restaurantId) {
        restaurantObj = {
            _id: booking.restaurantId,
            id: booking.restaurantId,
            name: 'Restaurant',
            restaurantName: 'Restaurant',
            profileImage: null,
            image: '',
            location: null,
            slug: ''
        };
    }

    let userObj = null;
    if (booking.userId && typeof booking.userId === 'object') {
        const u = booking.userId;
        userObj = {
            _id: u._id,
            id: u._id,
            name: booking.guestName || u.name || 'Guest',
            phone: booking.guestPhone || u.phone || '',
            email: u.email || ''
        };
    } else if (booking.userId) {
        userObj = {
            _id: booking.userId,
            id: booking.userId,
            name: booking.guestName || 'Guest',
            phone: booking.guestPhone || '',
            email: ''
        };
    } else {
        userObj = {
            _id: null,
            id: null,
            name: booking.guestName || (booking.source === 'phone' ? 'Phone Guest' : 'Walk-in Guest'),
            phone: booking.guestPhone || '',
            email: ''
        };
    }

    const tableObj =
        booking.tableId && typeof booking.tableId === 'object'
            ? {
                  _id: booking.tableId._id,
                  id: booking.tableId._id,
                  name: booking.tableId.name,
                  area: booking.tableId.area,
                  minSeats: booking.tableId.minSeats,
                  maxSeats: booking.tableId.maxSeats
              }
            : booking.tableId
              ? { _id: booking.tableId, id: booking.tableId, name: booking.tableName || '' }
              : null;

    return {
        _id: booking._id,
        id: booking._id,
        bookingId: booking.bookingId,
        restaurantId: booking.restaurantId?._id || booking.restaurantId,
        restaurant: restaurantObj,
        userId: booking.userId?._id || booking.userId || null,
        user: userObj,
        tableId: booking.tableId?._id || booking.tableId || null,
        tableName: booking.tableName || tableObj?.name || '',
        table: tableObj,
        guests: booking.guests,
        date: booking.date,
        timeSlot: booking.timeSlot,
        startAt: booking.startAt || null,
        endAt: booking.endAt || null,
        source: booking.source || 'online',
        guestName: booking.guestName || '',
        guestPhone: booking.guestPhone || '',
        specialRequest: booking.specialRequest || '',
        status: booking.status || 'confirmed',
        holdExpiresAt: booking.holdExpiresAt || null,
        pricing: booking.pricing || {
            bookingFee: 0,
            gstRate: 5,
            baseAmount: 0,
            gstAmount: 0,
            cgst: 0,
            sgst: 0,
            totalAmount: 0,
            currency: 'INR',
            gstin: '',
            deductedFromFoodBill: true
        },
        payment: booking.payment || { method: 'free', status: 'not_required' },
        bill: booking.bill || { status: 'none', printAttempts: 0 },
        advanceRedeemedOrderId: booking.advanceRedeemedOrderId || null,
        checkedInAt: booking.checkedInAt || null,
        completedAt: booking.completedAt || null,
        cancelledAt: booking.cancelledAt || null,
        noShowAt: booking.noShowAt || null,
        review: booking.review || null,
        createdAt: booking.createdAt,
        updatedAt: booking.updatedAt
    };
}

async function emitBookingSocketEvents(eventName, booking, extra = {}) {
    try {
        const { getIO, rooms } = await import('../../../../config/socket.js');
        const io = getIO();
        if (!io) return;
        if (booking?.restaurantId) {
            io.to(rooms.restaurant(booking.restaurantId)).emit(eventName, booking);
            io.to(rooms.restaurant(booking.restaurantId)).emit('dining_board_updated', {
                action: extra.action || eventName,
                booking
            });
        }
        if (booking?.userId) {
            io.to(rooms.user(booking.userId)).emit('diningBookingStatusUpdate', booking);
        }
    } catch (err) {
        console.warn('Dining socket emit failed:', err?.message || err);
    }
}

async function notifyRestaurantAboutBooking(restaurantId, booking) {
    const title = booking?.source === 'online' ? 'New Table Booking' : `New ${booking?.source} Booking`;
    const body = `${booking?.user?.name || 'A guest'} booked ${booking?.tableName || 'a table'} for ${booking?.guests || 1} at ${booking?.timeSlot || ''}`.trim();

    await emitBookingSocketEvents('new_dining_booking', booking, { action: 'created' });

    if (process.env.NODE_ENV === 'test') return;

    try {
        const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
        await notifyOwnerSafely(
            { ownerType: 'RESTAURANT', ownerId: restaurantId },
            {
                title,
                body,
                data: {
                    type: 'new_dining_booking',
                    bookingId: String(booking?.bookingId || ''),
                    link: '/food/restaurant/reservations'
                }
            }
        );
    } catch (err) {
        console.warn('Dining booking push failed:', err?.message || err);
    }

    try {
        const { createInboxNotifications } = await import('../../../../core/notifications/notification.service.js');
        await createInboxNotifications({
            notifications: [
                {
                    ownerType: 'RESTAURANT',
                    ownerId: String(restaurantId),
                    title,
                    message: body,
                    category: 'dining',
                    source: 'ORDER_UPDATE',
                    link: '/food/restaurant/reservations'
                }
            ]
        });
    } catch (err) {
        console.warn('Dining booking inbox message failed:', err?.message || err);
    }
}

export async function createBooking(actorId, payload = {}, options = {}) {
    const isStaff = Boolean(options.isStaff);
    const now = options.now instanceof Date ? options.now : new Date();
    const gateway = options.razorpayGateway || defaultRazorpayHelper;
    const restaurantIdentifier = payload.restaurant || payload.restaurantId;
    const restaurant = await resolveRestaurant(restaurantIdentifier);
    const restaurantId = restaurant._id;

    await releaseExpiredPaymentHolds(restaurantId, now);

    const guests = Math.max(1, Number(payload.guests) || 1);
    const source = isStaff && ['phone', 'walk-in', 'online'].includes(payload.source)
        ? payload.source
        : 'online';

    const [schedule, diningSettings] = await Promise.all([
        getScheduleForRestaurant(restaurantId, restaurant),
        getDiningGlobalSettings()
    ]);
    const window = resolveBookingWindow({
        date: payload.date,
        timeSlot: payload.timeSlot,
        startAt: payload.startAt,
        endAt: payload.endAt,
        schedule
    });

    if (!window) {
        throw new ValidationError('Valid booking date and time slot are required');
    }

    if (!isStaff) {
        const todayIST = toISTDateString(now);
        const maxDateIST = addDaysIST(todayIST, schedule.advanceDays);
        if (window.dateStr < todayIST || window.dateStr > maxDateIST) {
            throw new ValidationError(
                `Bookings are open from ${todayIST} up to ${schedule.advanceDays} days in advance.`
            );
        }

        const dayWindow = resolveDayWindow(schedule, window.dateStr);
        if (!dayWindow.isOpen) {
            throw new ValidationError(dayWindow.reason || 'Restaurant is closed on this date');
        }

        if (
            window.slotMin < dayWindow.openMin ||
            window.slotMin + schedule.diningDurationMin > dayWindow.closeMin
        ) {
            throw new ValidationError('Selected time slot is outside dining hours');
        }

        const cutoffMs = now.getTime() + (schedule.cutoffMin || 0) * 60000;
        if (window.startAt.getTime() < cutoffMs) {
            throw new ValidationError(
                schedule.cutoffMin > 0
                    ? `Bookings must be made at least ${schedule.cutoffMin} minutes in advance.`
                    : 'Selected time slot is already in the past.'
            );
        }

        if (actorId) {
            const activeCount = await FoodDiningBooking.countDocuments({
                userId: actorId,
                status: { $in: ACTIVE_BOOKING_STATUSES },
                $or: [
                    { endAt: { $gt: now } },
                    { startAt: null, date: { $gte: istDateTimeToUTC(todayIST, 0) } }
                ]
            });
            if (activeCount >= (schedule.maxActiveBookingsPerUser || 3)) {
                throw new ValidationError(
                    `You can have at most ${schedule.maxActiveBookingsPerUser || 3} active table bookings at a time.`
                );
            }
        }
    }

    const buckets = getBucketStarts(window.startAt, window.endAt, schedule.bufferMin);
    if (buckets.length === 0) {
        throw new ValidationError('Invalid booking duration');
    }

    let createdId = null;

    for (let attempt = 1; attempt <= MAX_TX_RETRIES; attempt++) {
        const session = await mongoose.startSession();
        try {
            await session.withTransaction(async () => {
                let candidateTables;
                if (payload.tableId) {
                    if (!mongoose.Types.ObjectId.isValid(payload.tableId)) {
                        throw new ValidationError('Invalid table ID');
                    }
                    const specific = await DiningTable.findOne({
                        _id: payload.tableId,
                        restaurantId,
                        active: true
                    })
                        .session(session)
                        .lean();
                    if (!specific) {
                        throw new ValidationError('Selected table is inactive or not found');
                    }
                    const allowOverride = isStaff && Boolean(payload.allowCapacityOverride);
                    if (!allowOverride && (guests < specific.minSeats || guests > specific.maxSeats)) {
                        throw new ValidationError(
                            `Table "${specific.name}" seats ${specific.minSeats}-${specific.maxSeats} guests`
                        );
                    }
                    candidateTables = [specific];
                } else {
                    const allActiveTables = await DiningTable.find({ restaurantId, active: true })
                        .sort({ maxSeats: 1, minSeats: 1, name: 1 })
                        .session(session)
                        .lean();

                    if (allActiveTables.length === 0) {
                        throw new ValidationError('No active dining tables configured for this restaurant.');
                    }

                    candidateTables = allActiveTables.filter(
                        (t) => t.minSeats <= guests && t.maxSeats >= guests
                    );

                    if (candidateTables.length === 0) {
                        const maxCap = allActiveTables.reduce((m, t) => Math.max(m, t.maxSeats), 0);
                        throw new ValidationError(
                            maxCap > 0
                                ? `Online booking supports up to ${maxCap} guests per table. Please contact the restaurant for larger parties.`
                                : 'No table fits this party size.'
                        );
                    }
                }

                const existingLocks = await DiningTableLock.find({
                    restaurantId,
                    tableId: { $in: candidateTables.map((t) => t._id) },
                    bucketStart: { $in: buckets }
                })
                    .select('tableId')
                    .session(session)
                    .lean();

                const busyTableIds = new Set(existingLocks.map((l) => String(l.tableId)));
                const chosenTable = candidateTables.find((t) => !busyTableIds.has(String(t._id)));

                if (!chosenTable) {
                    throw new ConflictError('This time slot was just taken. Please choose another slot.');
                }

                const uniqueDigits = Math.floor(10000000 + Math.random() * 90000000);
                const bookingId = `TB${uniqueDigits}`;
                const tableFee = !isStaff ? Math.max(0, Number(chosenTable.bookingFee) || 0) : 0;
                const isPaid = tableFee > 0;
                const requestedMethod = String(payload.paymentMethod || '').trim().toLowerCase();
                const isCashAtRestaurant = isPaid && ['cash', 'cod', 'pay_at_restaurant'].includes(requestedMethod);

                const pricing = computeBookingGstBreakdown(
                    tableFee,
                    diningSettings.gstRate,
                    restaurant.gstNumber || ''
                );
                const initialStatus = isPaid && !isCashAtRestaurant
                    ? 'pending_payment'
                    : (isStaff && ['confirmed', 'seated', 'checked-in'].includes(payload.status)
                          ? payload.status
                          : 'confirmed');

                const [newBooking] = await FoodDiningBooking.create(
                    [
                        {
                            bookingId,
                            restaurantId,
                            userId: !isStaff ? actorId : (payload.userId || null),
                            tableId: chosenTable._id,
                            tableName: chosenTable.name,
                            guests,
                            date: window.dateObj,
                            timeSlot: window.timeSlotLabel,
                            startAt: window.startAt,
                            endAt: window.endAt,
                            source,
                            guestName: String(payload.guestName || '').trim(),
                            guestPhone: String(payload.guestPhone || '').trim(),
                            specialRequest: String(payload.specialRequest || '').trim(),
                            status: initialStatus,
                            holdExpiresAt: isPaid && !isCashAtRestaurant ? new Date(now.getTime() + PAYMENT_HOLD_MS) : null,
                            pricing,
                            payment: {
                                method: !isPaid ? 'free' : isCashAtRestaurant ? 'cash' : 'razorpay',
                                status: !isPaid ? 'not_required' : 'pending'
                            },
                            bill: isCashAtRestaurant
                                ? {
                                      billNumber: `TBA-${bookingId}`,
                                      fileName: `dining-bill-${bookingId}.pdf`,
                                      status: 'pending',
                                      generatedAt: now,
                                      printAttempts: 0,
                                      lastError: ''
                                  }
                                : { status: 'none', printAttempts: 0 },
                            checkedInAt: ['seated', 'checked-in'].includes(initialStatus) ? now : null
                        }
                    ],
                    { session }
                );

                await DiningTableLock.insertMany(
                    buckets.map((bucketStart) => ({
                        restaurantId,
                        tableId: chosenTable._id,
                        bookingId: newBooking._id,
                        bucketStart
                    })),
                    { session }
                );

                createdId = newBooking._id;
            });

            break; // Transaction succeeded
        } catch (err) {
            if (attempt < MAX_TX_RETRIES && isRetryableTxError(err)) {
                continue;
            }
            if (err?.code === 11000) {
                throw new ConflictError('This time slot was just taken. Please choose another slot.');
            }
            throw err;
        } finally {
            await session.endSession();
        }
    }

    let createdDoc = await FoodDiningBooking.findById(createdId)
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId');

    if (createdDoc.status === 'pending_payment' && createdDoc.pricing?.totalAmount > 0) {
        try {
            const rzOrder = await gateway.createRazorpayOrder(
                Math.round(createdDoc.pricing.totalAmount * 100),
                'INR',
                createdDoc.bookingId
            );
            await FoodDiningBooking.updateOne(
                { _id: createdDoc._id },
                { $set: { 'payment.razorpayOrderId': rzOrder.id } }
            );
            createdDoc = await FoodDiningBooking.findById(createdId)
                .populate('restaurantId')
                .populate('userId')
                .populate('tableId');

            const formatted = formatBooking(createdDoc);
            return {
                ...formatted,
                razorpay: {
                    key: gateway.getRazorpayKeyId(),
                    orderId: rzOrder.id,
                    amount: Math.round(createdDoc.pricing.totalAmount * 100),
                    currency: 'INR'
                }
            };
        } catch (rzErr) {
            await DiningTableLock.deleteMany({ bookingId: createdDoc._id });
            await FoodDiningBooking.updateOne(
                { _id: createdDoc._id },
                {
                    $set: {
                        status: 'cancelled',
                        cancelledAt: new Date(),
                        'payment.status': 'failed',
                        'payment.failureReason': rzErr?.message || 'Failed to initiate Razorpay order'
                    }
                }
            );
            throw new ValidationError(rzErr?.message || 'Failed to initialize payment gateway');
        }
    }

    const formatted = formatBooking(createdDoc);
    if (!options.skipNotifications) {
        void notifyRestaurantAboutBooking(restaurantId, formatted);
    }
    return formatted;
}

export async function listUserBookings(userId) {
    const docs = await FoodDiningBooking.find({ userId })
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId')
        .sort({ startAt: -1, date: -1, createdAt: -1 });

    return docs.map(formatBooking).filter(Boolean);
}

export async function listRestaurantBookings(restaurantIdentifier, authInfo = {}) {
    const rest = await resolveRestaurant(restaurantIdentifier);
    const restaurantId = rest._id;

    const isAuthorizedOwner =
        authInfo.requesterRole === 'ADMIN' ||
        (authInfo.requesterRole === 'RESTAURANT' && String(authInfo.requesterId) === String(restaurantId));

    const docs = await FoodDiningBooking.find({ restaurantId })
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId')
        .sort({ startAt: -1, date: -1, createdAt: -1 });

    const formatted = docs.map(formatBooking).filter(Boolean);

    if (!isAuthorizedOwner) {
        return formatted.map((b) => ({
            ...b,
            user: {
                _id: b.user?._id || null,
                id: b.user?.id || null,
                name: 'Guest',
                phone: '',
                email: ''
            },
            guestName: '',
            guestPhone: '',
            specialRequest: ''
        }));
    }

    return formatted;
}

export async function getReservationsBoard(restaurantIdentifier, { date } = {}) {
    const rest = await resolveRestaurant(restaurantIdentifier);
    const dateStr = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : toISTDateString(new Date());
    const dayStart = istDateTimeToUTC(dateStr, 0);
    const dayEnd = istDateTimeToUTC(dateStr, 24 * 60 + 360); // Include past-midnight service end

    const [schedule, tables, bookings] = await Promise.all([
        getScheduleForRestaurant(rest._id, rest),
        DiningTable.find({ restaurantId: rest._id }).sort({ area: 1, maxSeats: 1, name: 1 }).lean(),
        FoodDiningBooking.find({
            restaurantId: rest._id,
            $or: [
                { startAt: { $gte: dayStart, $lt: dayEnd } },
                { startAt: null, date: { $gte: dayStart, $lt: istDateTimeToUTC(dateStr, 1440) } }
            ]
        })
            .populate('restaurantId')
            .populate('userId')
            .populate('tableId')
            .sort({ startAt: 1, createdAt: 1 })
    ]);

    return {
        restaurantId: rest._id,
        date: dateStr,
        schedule,
        dayWindow: resolveDayWindow(schedule, dateStr),
        tables,
        bookings: bookings.map(formatBooking).filter(Boolean)
    };
}

async function findBookingByIdentifier(bookingId, session = null) {
    const query = mongoose.Types.ObjectId.isValid(bookingId)
        ? { _id: bookingId }
        : { bookingId: String(bookingId).trim() };
    let q = FoodDiningBooking.findOne(query);
    if (session) q = q.session(session);
    return q;
}

export async function updateBookingStatus(bookingId, status, actor = {}) {
    const nextStatus = String(status || '').trim().toLowerCase();
    const allowedStatuses = [
        'pending',
        'accepted',
        'confirmed',
        'checked-in',
        'seated',
        'completed',
        'cancelled',
        'rejected',
        'no-show'
    ];
    if (!allowedStatuses.includes(nextStatus)) {
        throw new ValidationError(`Invalid booking status: ${nextStatus}`);
    }

    const actorRole = actor.role || 'RESTAURANT';
    const actorId = actor.userId || actor.restaurantId;
    const now = actor.now instanceof Date ? actor.now : new Date();
    const gateway = actor.razorpayGateway || defaultRazorpayHelper;

    const [diningSettings, existingBooking] = await Promise.all([
        getDiningGlobalSettings(),
        findBookingByIdentifier(bookingId)
    ]);
    if (!existingBooking) throw new NotFoundError('Booking not found');

    let refundResult = null;
    let refundEligible = false;
    const isPaid =
        existingBooking.payment?.status === 'paid' &&
        Number(existingBooking.pricing?.totalAmount || 0) > 0 &&
        Boolean(existingBooking.payment?.razorpayPaymentId);

    if (nextStatus === 'no-show') {
        const startMs = new Date(existingBooking.startAt || existingBooking.date).getTime();
        const graceMs = (diningSettings.noShowGraceMin ?? 15) * 60000;
        if (now.getTime() < startMs + graceMs) {
            throw new ValidationError(
                `Cannot mark no-show until ${diningSettings.noShowGraceMin ?? 15} minutes after the booking start time.`
            );
        }
    }

    if ((nextStatus === 'cancelled' || nextStatus === 'rejected') && isPaid) {
        if (actorRole === 'RESTAURANT' || actorRole === 'ADMIN') {
            refundEligible = true;
        } else if (actorRole === 'USER') {
            const startMs = new Date(existingBooking.startAt || existingBooking.date).getTime();
            const windowMs = (diningSettings.refundWindowMin ?? 120) * 60000;
            refundEligible = startMs - now.getTime() >= windowMs;
        }
    }

    const session = await mongoose.startSession();
    let updatedDocId = null;

    try {
        await session.withTransaction(async () => {
            const booking = await findBookingByIdentifier(bookingId, session);
            if (!booking) throw new NotFoundError('Booking not found');

            if (actorRole === 'USER') {
                if (!booking.userId || String(booking.userId) !== String(actorId)) {
                    throw new ForbiddenError('Unauthorized to update this booking');
                }
                if (nextStatus !== 'cancelled') {
                    throw new ForbiddenError('Customers can only cancel their own bookings');
                }
                if (!ACTIVE_BOOKING_STATUSES.includes(booking.status)) {
                    throw new ValidationError(`Cannot cancel a booking that is already ${booking.status}`);
                }
            } else if (actorRole === 'RESTAURANT') {
                if (String(booking.restaurantId) !== String(actorId)) {
                    throw new ForbiddenError('Unauthorized status update for this restaurant');
                }
            } else if (actorRole !== 'ADMIN') {
                throw new ForbiddenError('Forbidden');
            }

            booking.status = nextStatus;
            if (['seated', 'checked-in'].includes(nextStatus)) {
                booking.checkedInAt = booking.checkedInAt || now;
            } else if (nextStatus === 'completed') {
                booking.completedAt = now;
            } else if (nextStatus === 'cancelled' || nextStatus === 'rejected') {
                booking.cancelledAt = now;
                if (isPaid && !refundEligible) {
                    booking.payment.refundStatus = 'not_eligible';
                }
            } else if (nextStatus === 'no-show') {
                booking.noShowAt = now;
                if (isPaid) {
                    booking.payment.refundStatus = 'not_eligible';
                }
            }

            await booking.save({ session });

            if (RELEASE_LOCK_STATUSES.includes(nextStatus)) {
                await DiningTableLock.deleteMany({ bookingId: booking._id }).session(session);
            }

            updatedDocId = booking._id;
        });
    } finally {
        await session.endSession();
    }

    if (refundEligible && isPaid) {
        refundResult = await gateway.initiateRazorpayRefund(
            existingBooking.payment.razorpayPaymentId,
            existingBooking.pricing.totalAmount,
            {
                reason: `dining_booking_${nextStatus}`,
                bookingId: existingBooking.bookingId,
                actorRole
            }
        );
        if (refundResult?.success) {
            await FoodDiningBooking.updateOne(
                { _id: updatedDocId },
                {
                    $set: {
                        'payment.status': 'refunded',
                        'payment.refundId': refundResult.refundId || null,
                        'payment.refundStatus': refundResult.status || 'processed',
                        'payment.refundedAt': now
                    }
                }
            );
        } else {
            await FoodDiningBooking.updateOne(
                { _id: updatedDocId },
                {
                    $set: {
                        'payment.refundStatus': 'failed',
                        'payment.failureReason': refundResult?.error || 'Refund failed'
                    }
                }
            );
        }
    }

    const populated = await FoodDiningBooking.findById(updatedDocId)
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId');

    const formatted = formatBooking(populated);
    void emitBookingSocketEvents('diningBookingStatusUpdate', formatted, { action: 'status' });
    return formatted;
}

export async function moveBookingTable(bookingId, targetTableId, actor = {}) {
    if (!mongoose.Types.ObjectId.isValid(targetTableId)) {
        throw new ValidationError('Valid target table ID is required');
    }

    const actorRole = actor.role || 'RESTAURANT';
    const actorId = actor.userId || actor.restaurantId;

    const session = await mongoose.startSession();
    let updatedDocId = null;

    try {
        await session.withTransaction(async () => {
            const booking = await findBookingByIdentifier(bookingId, session);
            if (!booking) throw new NotFoundError('Booking not found');

            if (actorRole === 'RESTAURANT' && String(booking.restaurantId) !== String(actorId)) {
                throw new ForbiddenError('Unauthorized to move table for this restaurant');
            }
            if (actorRole !== 'RESTAURANT' && actorRole !== 'ADMIN') {
                throw new ForbiddenError('Only restaurant staff or admin can move tables');
            }

            if (!ACTIVE_BOOKING_STATUSES.includes(booking.status)) {
                throw new ValidationError(`Cannot move table for a ${booking.status} booking`);
            }

            const targetTable = await DiningTable.findOne({
                _id: targetTableId,
                restaurantId: booking.restaurantId,
                active: true
            })
                .session(session)
                .lean();

            if (!targetTable) {
                throw new NotFoundError('Target table is inactive or not found');
            }

            if (!actor.allowCapacityOverride && (booking.guests < targetTable.minSeats || booking.guests > targetTable.maxSeats)) {
                throw new ValidationError(
                    `Table "${targetTable.name}" seats ${targetTable.minSeats}-${targetTable.maxSeats} guests`
                );
            }

            const schedule = await getScheduleForRestaurant(booking.restaurantId, null, session);
            const start = booking.startAt || booking.date;
            const end = booking.endAt || new Date(new Date(start).getTime() + (schedule.diningDurationMin || 90) * 60000);
            const buckets = getBucketStarts(start, end, schedule.bufferMin);

            const collision = await DiningTableLock.findOne({
                restaurantId: booking.restaurantId,
                tableId: targetTable._id,
                bookingId: { $ne: booking._id },
                bucketStart: { $in: buckets }
            })
                .session(session)
                .lean();

            if (collision) {
                throw new ConflictError(`Table "${targetTable.name}" is already occupied during this time.`);
            }

            await DiningTableLock.deleteMany({ bookingId: booking._id }).session(session);
            if (buckets.length > 0) {
                await DiningTableLock.insertMany(
                    buckets.map((bucketStart) => ({
                        restaurantId: booking.restaurantId,
                        tableId: targetTable._id,
                        bookingId: booking._id,
                        bucketStart
                    })),
                    { session }
                );
            }

            booking.tableId = targetTable._id;
            booking.tableName = targetTable.name;
            await booking.save({ session });
            updatedDocId = booking._id;
        });
    } finally {
        await session.endSession();
    }

    const populated = await FoodDiningBooking.findById(updatedDocId)
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId');

    const formatted = formatBooking(populated);
    void emitBookingSocketEvents('diningBookingStatusUpdate', formatted, { action: 'moved' });
    return formatted;
}

export async function submitBookingReview(bookingId, userId, rating, comment) {
    const booking = await findBookingByIdentifier(bookingId);
    if (!booking) {
        throw new NotFoundError('Booking not found');
    }

    if (!booking.userId || booking.userId.toString() !== userId.toString()) {
        throw new ForbiddenError('Unauthorized feedback submission');
    }

    booking.review = {
        rating: Math.min(5, Math.max(1, Number(rating) || 5)),
        comment: String(comment || '').trim(),
        createdAt: new Date()
    };

    await booking.save();

    const populated = await FoodDiningBooking.findById(booking._id)
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId');

    return formatBooking(populated);
}

/**
 * Idempotent payment confirmation for both client verify-payment and Razorpay webhooks.
 * - Handles duplicate deliveries safely.
 * - Re-acquires table locks if the 10-minute hold expired; if the table was already taken,
 *   issues a full refund and notifies the user.
 */
export async function confirmPaidBookingPayment(
    {
        bookingId = null,
        razorpayOrderId = null,
        razorpayPaymentId = null,
        razorpaySignature = null,
        fromWebhook = false
    } = {},
    options = {}
) {
    const now = options.now instanceof Date ? options.now : new Date();
    const gateway = options.razorpayGateway || defaultRazorpayHelper;

    if (!fromWebhook) {
        if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
            throw new ValidationError('Razorpay order ID, payment ID, and signature are required');
        }
        const ok = gateway.verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
        if (!ok) {
            throw new ValidationError('Invalid Razorpay payment signature');
        }
    }

    let booking = null;
    if (bookingId) {
        booking = await findBookingByIdentifier(bookingId);
    }
    if (!booking && razorpayOrderId) {
        booking = await FoodDiningBooking.findOne({ 'payment.razorpayOrderId': razorpayOrderId });
    }
    if (!booking) {
        throw new NotFoundError('Booking not found');
    }

    // Idempotency: already confirmed & paid -> return existing booking without duplicating bill/notifications
    if (booking.payment?.status === 'paid' && ['confirmed', 'seated', 'checked-in', 'completed'].includes(booking.status)) {
        const existingPop = await FoodDiningBooking.findById(booking._id)
            .populate('restaurantId')
            .populate('userId')
            .populate('tableId');
        return { booking: formatBooking(existingPop), alreadyConfirmed: true, refunded: false };
    }

    // Idempotency: already refunded (late payment already handled)
    if (booking.payment?.status === 'refunded') {
        const existingPop = await FoodDiningBooking.findById(booking._id)
            .populate('restaurantId')
            .populate('userId')
            .populate('tableId');
        return { booking: formatBooking(existingPop), alreadyConfirmed: false, refunded: true };
    }

    const schedule = await getScheduleForRestaurant(booking.restaurantId);
    const start = booking.startAt || booking.date;
    const end = booking.endAt || new Date(new Date(start).getTime() + (schedule.diningDurationMin || 90) * 60000);
    const buckets = getBucketStarts(start, end, schedule.bufferMin);

    let confirmedInTx = false;
    let tableTakenAfterExpiry = false;

    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            const fresh = await FoodDiningBooking.findById(booking._id).session(session);
            if (!fresh) throw new NotFoundError('Booking not found');

            if (fresh.payment?.status === 'paid' && ['confirmed', 'seated', 'checked-in', 'completed'].includes(fresh.status)) {
                confirmedInTx = true;
                return;
            }

            const existingLocksForThis = await DiningTableLock.countDocuments({
                bookingId: fresh._id
            }).session(session);

            if (existingLocksForThis === 0) {
                // Hold expired or was released -> check if table is still free
                const collision = await DiningTableLock.findOne({
                    restaurantId: fresh.restaurantId,
                    tableId: fresh.tableId,
                    bucketStart: { $in: buckets }
                })
                    .session(session)
                    .lean();

                if (collision) {
                    tableTakenAfterExpiry = true;
                    return;
                }

                if (buckets.length > 0) {
                    await DiningTableLock.insertMany(
                        buckets.map((bucketStart) => ({
                            restaurantId: fresh.restaurantId,
                            tableId: fresh.tableId,
                            bookingId: fresh._id,
                            bucketStart
                        })),
                        { session }
                    );
                }
            }

            fresh.status = 'confirmed';
            fresh.holdExpiresAt = null;
            fresh.payment = {
                ...(fresh.payment?.toObject ? fresh.payment.toObject() : fresh.payment || {}),
                method: 'razorpay',
                status: 'paid',
                razorpayOrderId: razorpayOrderId || fresh.payment?.razorpayOrderId || null,
                razorpayPaymentId: razorpayPaymentId || fresh.payment?.razorpayPaymentId || null,
                razorpaySignature: razorpaySignature || fresh.payment?.razorpaySignature || null,
                paidAt: now
            };

            if (!fresh.bill?.billNumber) {
                fresh.bill = {
                    billNumber: `TBA-${fresh.bookingId}`,
                    fileName: `dining-bill-${fresh.bookingId}.pdf`,
                    status: 'pending',
                    generatedAt: now,
                    printedAt: null,
                    printAttempts: 0,
                    lastError: ''
                };
            }

            await fresh.save({ session });
            confirmedInTx = true;
        });
    } catch (err) {
        if (err?.code === 11000) {
            tableTakenAfterExpiry = true;
        } else {
            throw err;
        }
    } finally {
        await session.endSession();
    }

    if (tableTakenAfterExpiry && !confirmedInTx) {
        const refundAmt = Number(booking.pricing?.totalAmount || 0);
        const refundRes = razorpayPaymentId
            ? await gateway.initiateRazorpayRefund(razorpayPaymentId, refundAmt, {
                  reason: 'dining_hold_expired_table_taken',
                  bookingId: booking.bookingId
              })
            : { success: false, error: 'Missing payment ID for refund' };

        await DiningTableLock.deleteMany({ bookingId: booking._id });
        await FoodDiningBooking.updateOne(
            { _id: booking._id },
            {
                $set: {
                    status: 'cancelled',
                    cancelledAt: now,
                    'payment.status': refundRes?.success ? 'refunded' : 'failed',
                    'payment.razorpayPaymentId': razorpayPaymentId || null,
                    'payment.refundId': refundRes?.refundId || null,
                    'payment.refundStatus': refundRes?.success ? (refundRes.status || 'processed') : 'failed',
                    'payment.refundedAt': refundRes?.success ? now : null,
                    'payment.failureReason': 'Table was taken after 10-minute payment hold expired; amount refunded.'
                }
            }
        );

        const refundedPop = await FoodDiningBooking.findById(booking._id)
            .populate('restaurantId')
            .populate('userId')
            .populate('tableId');
        const formattedRefunded = formatBooking(refundedPop);
        void emitBookingSocketEvents('diningBookingStatusUpdate', formattedRefunded, { action: 'refunded' });

        return {
            booking: formattedRefunded,
            alreadyConfirmed: false,
            refunded: true,
            message: 'Your 10-minute hold expired and the table was booked by someone else. Your payment has been refunded.'
        };
    }

    const populated = await FoodDiningBooking.findById(booking._id)
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId');

    const formatted = formatBooking(populated);
    if (!options.skipNotifications) {
        void notifyRestaurantAboutBooking(booking.restaurantId, formatted);
    }

    return { booking: formatted, alreadyConfirmed: false, refunded: false };
}

export async function failPaidBookingPayment(bookingId, reason = 'Payment cancelled or failed', actor = {}) {
    const booking = await findBookingByIdentifier(bookingId);
    if (!booking) throw new NotFoundError('Booking not found');

    if (actor.role === 'USER' && booking.userId && String(booking.userId) !== String(actor.userId)) {
        throw new ForbiddenError('Unauthorized');
    }

    if (booking.status === 'pending_payment') {
        await DiningTableLock.deleteMany({ bookingId: booking._id });
        booking.status = 'cancelled';
        booking.cancelledAt = new Date();
        booking.payment.status = 'failed';
        booking.payment.failureReason = String(reason || 'Payment failed');
        await booking.save();
    }

    const populated = await FoodDiningBooking.findById(booking._id)
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId');
    const formatted = formatBooking(populated);
    void emitBookingSocketEvents('diningBookingStatusUpdate', formatted, { action: 'cancelled' });
    return formatted;
}

/**
 * Deduct a paid table booking advance from a dining food order without charging GST twice.
 * If the food bill is lower than the advance, final total floors at 0 with no refund of the difference.
 */
export async function applyDiningAdvanceToOrderPricing({
    diningBookingId,
    userId,
    restaurantId,
    pricing
}) {
    if (!diningBookingId || !pricing) return { pricing, bookingObjectId: null };

    const booking = await findBookingByIdentifier(diningBookingId);
    if (!booking) throw new NotFoundError('Dining booking not found');

    if (String(booking.restaurantId) !== String(restaurantId)) {
        throw new ValidationError('Dining booking belongs to a different restaurant');
    }
    if (booking.userId && userId && String(booking.userId) !== String(userId)) {
        throw new ForbiddenError('Dining booking belongs to a different user');
    }
    if (!['confirmed', 'seated', 'checked-in', 'completed'].includes(booking.status)) {
        throw new ValidationError('Dining booking is not confirmed for advance deduction');
    }
    if (booking.payment?.status !== 'paid' || !(Number(booking.pricing?.totalAmount) > 0)) {
        throw new ValidationError('This dining booking has no paid advance to deduct');
    }
    if (booking.advanceRedeemedOrderId) {
        throw new ValidationError('This dining booking advance has already been applied to an order');
    }

    const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
    const advanceTotal = round2(booking.pricing.totalAmount);
    const advanceBase = round2(booking.pricing.baseAmount || advanceTotal);
    const advanceGst = round2(booking.pricing.gstAmount || 0);

    const originalTotal = round2(pricing.total || 0);
    const originalTax = round2(pricing.tax || 0);
    const originalSubtotal = round2(pricing.subtotal || 0);

    const gstDeducted = round2(Math.min(originalTax, advanceGst));
    const baseDeducted = round2(Math.min(originalSubtotal, advanceBase));
    const appliedAmount = round2(Math.min(originalTotal, advanceTotal));
    const finalTotal = round2(Math.max(0, originalTotal - advanceTotal));
    const netTax = round2(Math.max(0, originalTax - gstDeducted));

    return {
        bookingObjectId: booking._id,
        pricing: {
            ...pricing,
            tax: netTax,
            total: finalTotal,
            diningAdvance: {
                bookingId: booking.bookingId,
                totalAdvance: advanceTotal,
                baseDeducted,
                gstDeducted,
                appliedAmount
            }
        }
    };
}

export async function updateBookingBillStatus(bookingId, { status, error = '' } = {}, actor = {}) {
    const nextBillStatus = String(status || '').trim().toLowerCase();
    if (!['pending', 'printed', 'failed'].includes(nextBillStatus)) {
        throw new ValidationError('Invalid bill status');
    }

    const booking = await findBookingByIdentifier(bookingId);
    if (!booking) throw new NotFoundError('Booking not found');

    if (actor.role === 'RESTAURANT' && String(booking.restaurantId) !== String(actor.userId)) {
        throw new ForbiddenError('Unauthorized');
    }
    if (!['RESTAURANT', 'ADMIN'].includes(actor.role)) {
        throw new ForbiddenError('Forbidden');
    }

    booking.bill = booking.bill || {};
    booking.bill.status = nextBillStatus;
    booking.bill.printAttempts = Number(booking.bill.printAttempts || 0) + 1;
    if (nextBillStatus === 'printed') {
        booking.bill.printedAt = new Date();
        booking.bill.lastError = '';
    } else if (nextBillStatus === 'failed') {
        booking.bill.lastError = String(error || 'Printer error');
    }

    await booking.save();
    const populated = await FoodDiningBooking.findById(booking._id)
        .populate('restaurantId')
        .populate('userId')
        .populate('tableId');
    const formatted = formatBooking(populated);
    void emitBookingSocketEvents('diningBookingStatusUpdate', formatted, { action: 'cancelled' });
    return formatted;
}
