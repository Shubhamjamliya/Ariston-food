import mongoose from 'mongoose';
import { ValidationError, NotFoundError } from '../../../../core/auth/errors.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { DiningTable } from '../models/diningTable.model.js';
import { DiningSchedule, DEFAULT_WEEKLY_HOURS } from '../models/diningSchedule.model.js';
import { DiningTableLock } from '../models/diningTableLock.model.js';
import { FoodDiningBooking } from '../models/diningBooking.model.js';
import { getDiningGlobalSettings } from './diningSettings.service.js';
import {
    ACTIVE_BOOKING_STATUSES,
    addDaysIST,
    formatMinutes12,
    formatMinutes24,
    getBucketStarts,
    getScheduleForRestaurant,
    istDateTimeToUTC,
    parseISTDateString,
    resolveDayWindow,
    toISTDateString
} from './diningSchedule.helper.js';

export class ConflictError extends Error {
    constructor(message, details = null) {
        super(message);
        this.name = 'ConflictError';
        this.statusCode = 409;
        if (details) this.details = details;
    }
}

export async function resolveRestaurant(identifier) {
    if (!identifier) throw new ValidationError('Restaurant identifier is required');
    let rest = null;
    if (mongoose.Types.ObjectId.isValid(identifier)) {
        rest = await FoodRestaurant.findById(identifier).lean();
    }
    if (!rest) {
        rest = await FoodRestaurant.findOne({ slug: String(identifier).trim() }).lean();
    }
    if (!rest) throw new NotFoundError('Restaurant not found');
    return rest;
}

export async function listTables(restaurantIdentifier, { includeInactive = true } = {}) {
    const rest = await resolveRestaurant(restaurantIdentifier);
    const query = { restaurantId: rest._id };
    if (!includeInactive) query.active = true;
    return DiningTable.find(query).sort({ area: 1, maxSeats: 1, name: 1 }).lean();
}

export async function createTable(restaurantIdentifier, payload = {}) {
    const rest = await resolveRestaurant(restaurantIdentifier);
    const name = String(payload.name || '').trim();
    if (!name) throw new ValidationError('Table name is required');

    const minSeats = Math.max(1, Number(payload.minSeats) || 1);
    const maxSeats = Math.max(1, Number(payload.maxSeats) || 4);
    if (minSeats > maxSeats) {
        throw new ValidationError('Minimum seats cannot exceed maximum seats');
    }

    try {
        const doc = await DiningTable.create({
            restaurantId: rest._id,
            name,
            minSeats,
            maxSeats,
            area: String(payload.area || 'Main Hall').trim() || 'Main Hall',
            bookingFee: Math.max(0, Number(payload.bookingFee) || 0),
            active: payload.active !== undefined ? Boolean(payload.active) : true
        });
        return doc.toObject();
    } catch (err) {
        if (err?.code === 11000) {
            throw new ConflictError(`A table named "${name}" already exists for this restaurant`);
        }
        throw err;
    }
}

export async function updateTable(restaurantIdentifier, tableId, payload = {}) {
    const rest = await resolveRestaurant(restaurantIdentifier);
    if (!mongoose.Types.ObjectId.isValid(tableId)) {
        throw new ValidationError('Invalid table ID');
    }

    const table = await DiningTable.findOne({ _id: tableId, restaurantId: rest._id });
    if (!table) throw new NotFoundError('Table not found');

    const nextMin = payload.minSeats !== undefined ? Math.max(1, Number(payload.minSeats) || 1) : table.minSeats;
    const nextMax = payload.maxSeats !== undefined ? Math.max(1, Number(payload.maxSeats) || 1) : table.maxSeats;
    if (nextMin > nextMax) {
        throw new ValidationError('Minimum seats cannot exceed maximum seats');
    }

    const wantsDisable = payload.active === false && table.active === true;
    const now = new Date();

    if (wantsDisable) {
        const futureBookings = await FoodDiningBooking.find({
            restaurantId: rest._id,
            tableId: table._id,
            status: { $in: ACTIVE_BOOKING_STATUSES },
            $or: [{ endAt: { $gt: now } }, { startAt: null, date: { $gte: istDateTimeToUTC(toISTDateString(now), 0) } }]
        }).sort({ startAt: 1 }).lean();

        if (futureBookings.length > 0) {
            const schedule = await getScheduleForRestaurant(rest._id, rest);

            if (!payload.autoReassign && !payload.reassignToTableId) {
                throw new ConflictError(
                    `Cannot disable "${table.name}" because it has ${futureBookings.length} upcoming booking(s). Reassign them first.`,
                    { code: 'TABLE_HAS_FUTURE_BOOKINGS', futureBookingsCount: futureBookings.length }
                );
            }

            const session = await mongoose.startSession();
            try {
                await session.withTransaction(async () => {
                    const candidateTables = payload.reassignToTableId
                        ? await DiningTable.find({
                              _id: payload.reassignToTableId,
                              restaurantId: rest._id,
                              active: true
                          }).session(session).lean()
                        : await DiningTable.find({
                              _id: { $ne: table._id },
                              restaurantId: rest._id,
                              active: true
                          }).sort({ maxSeats: 1, minSeats: 1, name: 1 }).session(session).lean();

                    if (candidateTables.length === 0) {
                        throw new ConflictError('No active target table available for reassignment');
                    }

                    for (const bk of futureBookings) {
                        const start = bk.startAt || bk.date;
                        const end = bk.endAt || new Date(new Date(start).getTime() + (schedule.diningDurationMin || 90) * 60000);
                        const buckets = getBucketStarts(start, end, schedule.bufferMin);

                        const fitting = candidateTables.filter(
                            (t) => t.minSeats <= bk.guests && t.maxSeats >= bk.guests
                        );
                        if (fitting.length === 0) {
                            throw new ConflictError(
                                `No target table can fit ${bk.guests} guests for booking ${bk.bookingId}`
                            );
                        }

                        const existingLocks = await DiningTableLock.find({
                            restaurantId: rest._id,
                            tableId: { $in: fitting.map((t) => t._id) },
                            bucketStart: { $in: buckets }
                        }).session(session).lean();

                        const busyTableIds = new Set(existingLocks.map((l) => String(l.tableId)));
                        const chosen = fitting.find((t) => !busyTableIds.has(String(t._id)));
                        if (!chosen) {
                            throw new ConflictError(
                                `No free table available at ${bk.timeSlot} to reassign booking ${bk.bookingId}`
                            );
                        }

                        await DiningTableLock.deleteMany({ bookingId: bk._id }).session(session);
                        if (buckets.length > 0) {
                            await DiningTableLock.insertMany(
                                buckets.map((bucketStart) => ({
                                    restaurantId: rest._id,
                                    tableId: chosen._id,
                                    bookingId: bk._id,
                                    bucketStart
                                })),
                                { session }
                            );
                        }
                        await FoodDiningBooking.updateOne(
                            { _id: bk._id },
                            { $set: { tableId: chosen._id, tableName: chosen.name } },
                            { session }
                        );
                    }

                    table.active = false;
                    await table.save({ session });
                });
            } finally {
                await session.endSession();
            }

            return table.toObject();
        }
    }

    if (payload.name !== undefined) {
        const nextName = String(payload.name).trim();
        if (!nextName) throw new ValidationError('Table name cannot be empty');
        table.name = nextName;
    }
    table.minSeats = nextMin;
    table.maxSeats = nextMax;
    if (payload.area !== undefined) table.area = String(payload.area || 'Main Hall').trim() || 'Main Hall';
    if (payload.bookingFee !== undefined) table.bookingFee = Math.max(0, Number(payload.bookingFee) || 0);
    if (payload.active !== undefined) table.active = Boolean(payload.active);

    try {
        await table.save();
        return table.toObject();
    } catch (err) {
        if (err?.code === 11000) {
            throw new ConflictError(`A table named "${table.name}" already exists for this restaurant`);
        }
        throw err;
    }
}

export async function deleteTable(restaurantIdentifier, tableId) {
    const rest = await resolveRestaurant(restaurantIdentifier);
    if (!mongoose.Types.ObjectId.isValid(tableId)) {
        throw new ValidationError('Invalid table ID');
    }

    const table = await DiningTable.findOne({ _id: tableId, restaurantId: rest._id });
    if (!table) throw new NotFoundError('Table not found');

    const now = new Date();
    const futureCount = await FoodDiningBooking.countDocuments({
        restaurantId: rest._id,
        tableId: table._id,
        status: { $in: ACTIVE_BOOKING_STATUSES },
        $or: [{ endAt: { $gt: now } }, { startAt: null, date: { $gte: istDateTimeToUTC(toISTDateString(now), 0) } }]
    });

    if (futureCount > 0) {
        throw new ConflictError(
            `Cannot delete "${table.name}" with ${futureCount} upcoming booking(s). Disable and reassign them first.`
        );
    }

    await DiningTableLock.deleteMany({ tableId: table._id });
    await DiningTable.deleteOne({ _id: table._id });
    return { deleted: true, id: tableId };
}

export async function getSchedule(restaurantIdentifier) {
    const rest = await resolveRestaurant(restaurantIdentifier);
    return getScheduleForRestaurant(rest._id, rest);
}

export async function upsertSchedule(restaurantIdentifier, payload = {}) {
    const rest = await resolveRestaurant(restaurantIdentifier);

    const weeklyHours = Array.isArray(payload.weeklyHours) && payload.weeklyHours.length === 7
        ? payload.weeklyHours.map((w, idx) => ({
              day: Number(w.day ?? idx),
              isOpen: Boolean(w.isOpen),
              openTime: String(w.openTime || '11:00').trim(),
              closeTime: String(w.closeTime || '23:00').trim()
          }))
        : DEFAULT_WEEKLY_HOURS;

    const holidays = Array.isArray(payload.holidays)
        ? payload.holidays
              .filter((h) => parseISTDateString(h?.date))
              .map((h) => ({ date: String(h.date).trim(), reason: String(h.reason || '').trim() }))
        : [];

    const update = {
        restaurantId: rest._id,
        weeklyHours,
        slotIntervalMin: Math.min(120, Math.max(15, Number(payload.slotIntervalMin) || 30)),
        diningDurationMin: Math.min(360, Math.max(30, Number(payload.diningDurationMin) || 90)),
        bufferMin: Math.min(120, Math.max(0, Number(payload.bufferMin ?? 15))),
        holidays,
        cutoffMin: Math.min(1440, Math.max(0, Number(payload.cutoffMin ?? 30))),
        advanceDays: Math.min(90, Math.max(1, Number(payload.advanceDays) || 14)),
        maxActiveBookingsPerUser: Math.min(20, Math.max(1, Number(payload.maxActiveBookingsPerUser) || 3))
    };

    const doc = await DiningSchedule.findOneAndUpdate(
        { restaurantId: rest._id },
        { $set: update },
        { new: true, upsert: true, runValidators: true }
    ).lean();

    return doc;
}

export async function releaseExpiredPaymentHolds(restaurantId = null, now = new Date()) {
    const filter = {
        status: 'pending_payment',
        holdExpiresAt: { $lte: now }
    };
    if (restaurantId) filter.restaurantId = restaurantId;
    const expired = await FoodDiningBooking.find(filter).select('_id').lean();
    if (expired.length === 0) return 0;
    const ids = expired.map((b) => b._id);
    await DiningTableLock.deleteMany({ bookingId: { $in: ids } });
    await FoodDiningBooking.updateMany(
        { _id: { $in: ids }, status: 'pending_payment' },
        {
            $set: {
                status: 'expired',
                'payment.status': 'failed',
                'payment.failureReason': '10-minute payment hold expired'
            }
        }
    );
    return ids.length;
}

/**
 * Live availability calculation per date, time, and party size.
 * Never stores a "tables left" counter.
 */
export async function getLiveAvailability(restaurantIdentifier, { date, guests = 2, now = new Date() } = {}) {
    const rest = await resolveRestaurant(restaurantIdentifier);
    await releaseExpiredPaymentHolds(rest._id, now);
    const partySize = Math.max(1, Number(guests) || 1);
    const [schedule, diningSettings] = await Promise.all([
        getScheduleForRestaurant(rest._id, rest),
        getDiningGlobalSettings()
    ]);

    const todayIST = toISTDateString(now);
    const dateStr = parseISTDateString(date) ? String(date).trim() : todayIST;
    const maxDateIST = addDaysIST(todayIST, schedule.advanceDays);

    const tables = await DiningTable.find({ restaurantId: rest._id, active: true })
        .sort({ maxSeats: 1, minSeats: 1, name: 1 })
        .lean();

    const maxTableCapacity = tables.reduce((m, t) => Math.max(m, Number(t.maxSeats) || 0), 0);
    const fittingTables = tables.filter((t) => t.minSeats <= partySize && t.maxSeats >= partySize);

    const baseResponse = {
        restaurantId: rest._id,
        date: dateStr,
        guests: partySize,
        configured: tables.length > 0,
        tablesCount: tables.length,
        maxTableCapacity,
        largeParty: tables.length > 0 && fittingTables.length === 0,
        schedule: {
            slotIntervalMin: schedule.slotIntervalMin,
            diningDurationMin: schedule.diningDurationMin,
            bufferMin: schedule.bufferMin,
            cutoffMin: schedule.cutoffMin,
            advanceDays: schedule.advanceDays,
            maxActiveBookingsPerUser: schedule.maxActiveBookingsPerUser
        },
        policy: {
            gstRate: diningSettings.gstRate,
            refundWindowMin: diningSettings.refundWindowMin,
            noShowGraceMin: diningSettings.noShowGraceMin
        }
    };

    if (tables.length === 0) {
        return {
            ...baseResponse,
            isOpen: false,
            reason: 'Online table booking is not configured for this restaurant yet.',
            slots: []
        };
    }

    if (dateStr < todayIST || dateStr > maxDateIST) {
        return {
            ...baseResponse,
            isOpen: false,
            reason: `Bookings are open from ${todayIST} up to ${schedule.advanceDays} days in advance.`,
            slots: []
        };
    }

    const window = resolveDayWindow(schedule, dateStr);
    if (!window.isOpen) {
        return {
            ...baseResponse,
            isOpen: false,
            reason: window.reason,
            holidayReason: window.holidayReason,
            slots: []
        };
    }

    if (fittingTables.length === 0) {
        return {
            ...baseResponse,
            isOpen: true,
            reason:
                maxTableCapacity > 0
                    ? `Online booking supports up to ${maxTableCapacity} guests per table. For parties of ${partySize}, please call the restaurant directly.`
                    : 'No tables available for this party size.',
            slots: []
        };
    }

    const windowStartUTC = istDateTimeToUTC(dateStr, window.openMin);
    const windowEndUTC = istDateTimeToUTC(
        dateStr,
        window.closeMin + (schedule.bufferMin || 0)
    );

    const locks = await DiningTableLock.find({
        restaurantId: rest._id,
        tableId: { $in: tables.map((t) => t._id) },
        bucketStart: { $gte: windowStartUTC, $lt: windowEndUTC }
    }).select('tableId bucketStart').lean();

    const lockSet = new Set(locks.map((l) => `${String(l.tableId)}:${new Date(l.bucketStart).getTime()}`));
    const cutoffMs = now.getTime() + (schedule.cutoffMin || 0) * 60000;

    const slots = [];
    for (let m = window.openMin; m + schedule.diningDurationMin <= window.closeMin; m += schedule.slotIntervalMin) {
        const slotStartAt = istDateTimeToUTC(dateStr, m);
        const slotEndAt = new Date(slotStartAt.getTime() + schedule.diningDurationMin * 60000);
        const cutoffPassed = slotStartAt.getTime() < cutoffMs;
        const buckets = getBucketStarts(slotStartAt, slotEndAt, schedule.bufferMin);

        let availableTablesCount = 0;
        const slotTables = tables.map((table) => {
            const tid = String(table._id);
            const fitsParty = table.minSeats <= partySize && table.maxSeats >= partySize;
            const reserved = buckets.some((b) => lockSet.has(`${tid}:${b.getTime()}`));
            const tableAvailable = !cutoffPassed && fitsParty && !reserved;
            if (tableAvailable) availableTablesCount += 1;
            return {
                _id: table._id,
                name: table.name,
                area: table.area || 'Main Hall',
                minSeats: table.minSeats,
                maxSeats: table.maxSeats,
                bookingFee: Math.max(0, Number(table.bookingFee) || 0),
                fitsParty,
                reserved,
                available: tableAvailable
            };
        });

        slots.push({
            time24: formatMinutes24(m),
            timeLabel: formatMinutes12(m),
            startAt: slotStartAt.toISOString(),
            endAt: slotEndAt.toISOString(),
            isPastMidnight: m >= 1440,
            availableTablesCount,
            available: !cutoffPassed && availableTablesCount > 0,
            cutoffPassed,
            tables: slotTables
        });
    }

    const anyAvailable = slots.some((s) => s.available);
    return {
        ...baseResponse,
        isOpen: true,
        allSoldOut: slots.length > 0 && !anyAvailable,
        openTime: window.openTime,
        closeTime: window.closeTime,
        crossesMidnight: window.crossesMidnight,
        slots
    };
}
