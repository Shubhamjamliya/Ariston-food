import { DiningSchedule, DEFAULT_WEEKLY_HOURS } from '../models/diningSchedule.model.js';

export const IST_OFFSET_MS = 330 * 60 * 1000; // Asia/Kolkata (+05:30)
export const LOCK_BUCKET_MIN = 15;
export const PAYMENT_HOLD_MS = 10 * 60 * 1000; // 10-minute payment hold
export const ACTIVE_BOOKING_STATUSES = ['pending_payment', 'pending', 'accepted', 'confirmed', 'checked-in', 'seated'];
export const RELEASE_LOCK_STATUSES = ['completed', 'cancelled', 'rejected', 'no-show', 'expired'];

/**
 * Convert a JS Date to YYYY-MM-DD in IST (+05:30).
 */
export function toISTDateString(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return null;
    const ist = new Date(d.getTime() + IST_OFFSET_MS);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const day = String(ist.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/**
 * Parse YYYY-MM-DD into { year, month, day } or null.
 */
export function parseISTDateString(dateStr) {
    const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { year, month, day };
}

/**
 * Get day of week (0 = Sun ... 6 = Sat) for an IST YYYY-MM-DD string.
 */
export function getISTDayOfWeek(dateStr) {
    const parsed = parseISTDateString(dateStr);
    if (!parsed) return null;
    return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
}

/**
 * Add days to an IST YYYY-MM-DD string.
 */
export function addDaysIST(dateStr, days) {
    const parsed = parseISTDateString(dateStr);
    if (!parsed) return null;
    const utc = Date.UTC(parsed.year, parsed.month - 1, parsed.day + days);
    const d = new Date(utc);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/**
 * Parse "HH:mm" or "h:mm AM/PM" into minutes since 00:00 (0..1439).
 */
export function parseTimeToMinutes(value) {
    const raw = String(value || '').trim();
    const m = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?)?$/i);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2] || 0);
    if (min < 0 || min > 59 || h < 0 || h > 23) return null;
    const ap = (m[3] || '').toLowerCase().replace(/\./g, '');
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return h * 60 + min;
}

/**
 * Format minutes (may be >= 1440 for past-midnight) into "HH:mm" (24h).
 */
export function formatMinutes24(totalMin) {
    const norm = ((totalMin % 1440) + 1440) % 1440;
    const h = String(Math.floor(norm / 60)).padStart(2, '0');
    const m = String(norm % 60).padStart(2, '0');
    return `${h}:${m}`;
}

/**
 * Format minutes (may be >= 1440 for past-midnight) into "h:mm AM/PM".
 */
export function formatMinutes12(totalMin) {
    const norm = ((totalMin % 1440) + 1440) % 1440;
    const h24 = Math.floor(norm / 60);
    const m = String(norm % 60).padStart(2, '0');
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${m} ${period}`;
}

/**
 * Convert IST date string (YYYY-MM-DD) + minutesFromMidnight (can be >= 1440 for past-midnight)
 * into a UTC Date object.
 */
export function istDateTimeToUTC(dateStr, minutesFromMidnight) {
    const parsed = parseISTDateString(dateStr);
    if (!parsed) return null;
    const utcMidnightIST = Date.UTC(parsed.year, parsed.month - 1, parsed.day) - IST_OFFSET_MS;
    return new Date(utcMidnightIST + minutesFromMidnight * 60 * 1000);
}

/**
 * Compute all 15-minute bucketStart UTC Dates covering [startAt, endAt + bufferMin).
 */
export function getBucketStarts(startAt, endAt, bufferMin = 0, bucketSizeMin = LOCK_BUCKET_MIN) {
    const startMs = new Date(startAt).getTime();
    const endMs = new Date(endAt).getTime() + Math.max(0, Number(bufferMin) || 0) * 60 * 1000;
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return [];

    const bucketMs = bucketSizeMin * 60 * 1000;
    const firstBucket = Math.floor(startMs / bucketMs) * bucketMs;
    const buckets = [];
    for (let t = firstBucket; t < endMs; t += bucketMs) {
        buckets.push(new Date(t));
    }
    return buckets;
}

/**
 * Resolve schedule for a restaurant, falling back to sensible defaults (or restaurant.diningSettings).
 */
export async function getScheduleForRestaurant(restaurantId, restaurantDoc = null, session = null) {
    let q = DiningSchedule.findOne({ restaurantId });
    if (session) q = q.session(session);
    const existing = await q.lean();
    if (existing) {
        return {
            restaurantId,
            weeklyHours: existing.weeklyHours?.length === 7 ? existing.weeklyHours : DEFAULT_WEEKLY_HOURS,
            slotIntervalMin: existing.slotIntervalMin || 30,
            diningDurationMin: existing.diningDurationMin || 90,
            bufferMin: existing.bufferMin ?? 15,
            holidays: existing.holidays || [],
            cutoffMin: existing.cutoffMin ?? 30,
            advanceDays: existing.advanceDays || 14,
            maxActiveBookingsPerUser: existing.maxActiveBookingsPerUser || 3
        };
    }

    const basic = restaurantDoc?.diningSettings?.basic || {};
    const openTime = /^\d{2}:\d{2}$/.test(String(basic.openTime || '')) ? basic.openTime : '11:00';
    const closeTime = /^\d{2}:\d{2}$/.test(String(basic.closeTime || '')) ? basic.closeTime : '23:00';

    return {
        restaurantId,
        weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
            day,
            isOpen: true,
            openTime,
            closeTime
        })),
        slotIntervalMin: 30,
        diningDurationMin: 90,
        bufferMin: 15,
        holidays: [],
        cutoffMin: 30,
        advanceDays: 14,
        maxActiveBookingsPerUser: 3
    };
}

/**
 * Resolve open/close window in minutes for an IST date string.
 * Supports past-midnight closeTime (e.g. open 18:00, close 02:00 -> closeMin = 26 * 60 = 1560).
 */
export function resolveDayWindow(schedule, dateStr) {
    const holiday = (schedule.holidays || []).find((h) => String(h.date).trim() === dateStr);
    if (holiday) {
        return {
            isOpen: false,
            reason: holiday.reason ? `Closed (${holiday.reason})` : 'Closed on this holiday',
            holidayReason: holiday.reason || 'Holiday'
        };
    }

    const dow = getISTDayOfWeek(dateStr);
    const dayCfg = (schedule.weeklyHours || []).find((w) => Number(w.day) === dow) || {
        day: dow,
        isOpen: true,
        openTime: '11:00',
        closeTime: '23:00'
    };

    if (!dayCfg.isOpen) {
        return { isOpen: false, reason: 'Closed on this day', holidayReason: null };
    }

    const openMin = parseTimeToMinutes(dayCfg.openTime);
    let closeMin = parseTimeToMinutes(dayCfg.closeTime);
    if (openMin === null || closeMin === null) {
        return { isOpen: false, reason: 'Invalid schedule hours', holidayReason: null };
    }

    const crossesMidnight = closeMin <= openMin;
    if (crossesMidnight) {
        closeMin += 1440;
    }

    return {
        isOpen: true,
        openMin,
        closeMin,
        crossesMidnight,
        openTime: dayCfg.openTime,
        closeTime: dayCfg.closeTime,
        holidayReason: null
    };
}

/**
 * Resolve a booking's startAt/endAt and slot minutes from either explicit startAt/endAt
 * or legacy date + timeSlot on the given schedule.
 */
export function resolveBookingWindow({ date, timeSlot, startAt, endAt, schedule }) {
    const durationMin = schedule?.diningDurationMin || 90;

    if (startAt) {
        const s = new Date(startAt);
        if (Number.isNaN(s.getTime())) return null;
        const e = endAt ? new Date(endAt) : new Date(s.getTime() + durationMin * 60000);
        if (Number.isNaN(e.getTime()) || e <= s) return null;
        const istDate = toISTDateString(s);
        const istTime = new Date(s.getTime() + IST_OFFSET_MS);
        const minutes = istTime.getUTCHours() * 60 + istTime.getUTCMinutes();
        return {
            dateStr: istDate,
            dateObj: istDateTimeToUTC(istDate, 0),
            startAt: s,
            endAt: e,
            timeSlotLabel: timeSlot || formatMinutes12(minutes),
            slotMin: minutes
        };
    }

    const dateStr = parseISTDateString(String(date || '').slice(0, 10))
        ? String(date).slice(0, 10)
        : toISTDateString(date);
    if (!dateStr) return null;

    let slotMin = parseTimeToMinutes(timeSlot);
    if (slotMin === null) return null;

    // Handle past-midnight slots belonging to the dining service day that opened the previous evening
    const window = resolveDayWindow(schedule, dateStr);
    if (window.isOpen && window.crossesMidnight && slotMin < window.openMin && slotMin + 1440 <= window.closeMin) {
        slotMin += 1440;
    }

    const s = istDateTimeToUTC(dateStr, slotMin);
    const e = new Date(s.getTime() + durationMin * 60000);

    return {
        dateStr,
        dateObj: istDateTimeToUTC(dateStr, 0),
        startAt: s,
        endAt: e,
        timeSlotLabel: formatMinutes12(slotMin),
        slotMin
    };
}
