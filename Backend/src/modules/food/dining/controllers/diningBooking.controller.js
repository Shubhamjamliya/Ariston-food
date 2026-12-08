import * as bookingService from '../services/diningBooking.service.js';
import * as configService from '../services/diningConfig.service.js';
import * as settingsService from '../services/diningSettings.service.js';
import { sendResponse, sendError } from '../../../../utils/response.js';

function handleControllerError(res, next, error) {
    if (error?.statusCode === 409 && error?.details) {
        return res.status(409).json({
            success: false,
            message: error.message,
            ...error.details
        });
    }
    return next(error);
}

export async function getAvailabilityController(req, res, next) {
    try {
        const { restaurantIdentifier } = req.params;
        const { date, guests } = req.query;
        const data = await configService.getLiveAvailability(restaurantIdentifier, {
            date,
            guests: Number(guests) || 2
        });
        return sendResponse(res, 200, 'Live availability fetched successfully', data);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function createBookingController(req, res, next) {
    try {
        const userId = req.user?.userId;
        if (!userId) {
            return sendError(res, 401, 'Unauthorized');
        }

        const booking = await bookingService.createBooking(userId, req.body || {}, { isStaff: false });
        return sendResponse(res, 201, 'Table booked successfully', booking);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function createStaffBookingController(req, res, next) {
    try {
        const role = req.user?.role;
        const actorId = req.user?.userId;
        if (!actorId || !['RESTAURANT', 'ADMIN'].includes(role)) {
            return sendError(res, 403, 'Forbidden: Staff access required');
        }

        const payload = { ...(req.body || {}) };
        if (role === 'RESTAURANT') {
            payload.restaurantId = actorId;
            payload.restaurant = actorId;
        }

        const booking = await bookingService.createBooking(actorId, payload, { isStaff: true });
        return sendResponse(res, 201, 'Reservation created successfully', booking);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function getMyBookingsController(req, res, next) {
    try {
        const userId = req.user?.userId;
        if (!userId) {
            return sendError(res, 401, 'Unauthorized');
        }

        const bookings = await bookingService.listUserBookings(userId);
        return sendResponse(res, 200, 'Bookings fetched successfully', bookings);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function cancelMyBookingController(req, res, next) {
    try {
        const { bookingId } = req.params;
        const userId = req.user?.userId;
        if (!userId) {
            return sendError(res, 401, 'Unauthorized');
        }
        const booking = await bookingService.updateBookingStatus(bookingId, 'cancelled', {
            role: 'USER',
            userId
        });
        return sendResponse(res, 200, 'Booking cancelled successfully', booking);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function getRestaurantBookingsController(req, res, next) {
    try {
        const { restaurantIdentifier } = req.params;
        if (!restaurantIdentifier) {
            return sendError(res, 400, 'Restaurant identifier is required');
        }

        const requesterRole = req.user?.role;
        const requesterId = req.user?.userId;

        const bookings = await bookingService.listRestaurantBookings(restaurantIdentifier, {
            requesterRole,
            requesterId
        });

        return sendResponse(res, 200, 'Restaurant bookings fetched successfully', bookings);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function getReservationsBoardController(req, res, next) {
    try {
        const role = req.user?.role;
        const requesterId = req.user?.userId;
        const restaurantIdentifier =
            role === 'RESTAURANT'
                ? requesterId
                : (req.params.restaurantId || req.params.restaurantIdentifier || req.query.restaurantId);

        if (!restaurantIdentifier) {
            return sendError(res, 400, 'Restaurant identifier is required');
        }
        if (role === 'RESTAURANT' && req.params.restaurantIdentifier && String(req.params.restaurantIdentifier) !== String(requesterId)) {
            return sendError(res, 403, 'Forbidden: Cannot access another restaurant board');
        }

        const board = await bookingService.getReservationsBoard(restaurantIdentifier, {
            date: req.query.date
        });
        return sendResponse(res, 200, 'Reservations board fetched successfully', board);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function updateBookingStatusController(req, res, next) {
    try {
        const { bookingId } = req.params;
        const { status } = req.body || {};
        const actorId = req.user?.userId;
        const role = req.user?.role;

        if (!bookingId) return sendError(res, 400, 'Booking ID is required');
        if (!status) return sendError(res, 400, 'Status is required');
        if (!actorId || !['RESTAURANT', 'ADMIN'].includes(role)) {
            return sendError(res, 403, 'Forbidden: Restaurant or Admin access required');
        }

        const booking = await bookingService.updateBookingStatus(bookingId, status, {
            role,
            userId: actorId
        });
        return sendResponse(res, 200, 'Booking status updated successfully', booking);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function moveBookingTableController(req, res, next) {
    try {
        const { bookingId } = req.params;
        const { tableId, allowCapacityOverride } = req.body || {};
        const actorId = req.user?.userId;
        const role = req.user?.role;

        if (!actorId || !['RESTAURANT', 'ADMIN'].includes(role)) {
            return sendError(res, 403, 'Forbidden: Restaurant or Admin access required');
        }
        if (!tableId) {
            return sendError(res, 400, 'Target tableId is required');
        }

        const booking = await bookingService.moveBookingTable(bookingId, tableId, {
            role,
            userId: actorId,
            allowCapacityOverride: Boolean(allowCapacityOverride)
        });
        return sendResponse(res, 200, 'Booking moved to new table successfully', booking);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function createBookingReviewController(req, res, next) {
    try {
        const { bookingId } = req.params;
        const { rating, comment } = req.body || {};
        const userId = req.user?.userId;

        if (!bookingId) return sendError(res, 400, 'Booking ID is required');
        if (!rating) return sendError(res, 400, 'Rating is required');
        if (!userId) return sendError(res, 401, 'Unauthorized');

        const booking = await bookingService.submitBookingReview(bookingId, userId, rating, comment);
        return sendResponse(res, 200, 'Review submitted successfully', booking);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

// --- Table & Schedule Configuration Controllers (Admin + Restaurant) ---

function resolveScopedRestaurantId(req) {
    if (req.user?.role === 'RESTAURANT') {
        return req.user.userId;
    }
    return req.params.restaurantId || req.params.restaurantIdentifier || req.body?.restaurantId;
}

export async function listTablesController(req, res, next) {
    try {
        const restaurantId = resolveScopedRestaurantId(req);
        const tables = await configService.listTables(restaurantId, { includeInactive: true });
        return sendResponse(res, 200, 'Dining tables fetched successfully', tables);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function createTableController(req, res, next) {
    try {
        const restaurantId = resolveScopedRestaurantId(req);
        const table = await configService.createTable(restaurantId, req.body || {});
        return sendResponse(res, 201, 'Dining table created successfully', table);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function updateTableController(req, res, next) {
    try {
        const restaurantId = resolveScopedRestaurantId(req);
        const { tableId } = req.params;
        const table = await configService.updateTable(restaurantId, tableId, req.body || {});
        return sendResponse(res, 200, 'Dining table updated successfully', table);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function deleteTableController(req, res, next) {
    try {
        const restaurantId = resolveScopedRestaurantId(req);
        const { tableId } = req.params;
        const result = await configService.deleteTable(restaurantId, tableId);
        return sendResponse(res, 200, 'Dining table deleted successfully', result);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function getScheduleController(req, res, next) {
    try {
        const restaurantId = resolveScopedRestaurantId(req);
        const schedule = await configService.getSchedule(restaurantId);
        return sendResponse(res, 200, 'Dining schedule fetched successfully', schedule);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function upsertScheduleController(req, res, next) {
    try {
        const restaurantId = resolveScopedRestaurantId(req);
        const schedule = await configService.upsertSchedule(restaurantId, req.body || {});
        return sendResponse(res, 200, 'Dining schedule saved successfully', schedule);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

// --- Paid Booking Verification, Bill Status, & Admin Global Settings ---

export async function verifyPaymentController(req, res, next) {
    try {
        const { bookingId } = req.params;
        const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body || {};
        const result = await bookingService.confirmPaidBookingPayment({
            bookingId,
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature,
            fromWebhook: false
        });
        return sendResponse(
            res,
            200,
            result.refunded ? (result.message || 'Hold expired and payment refunded') : 'Payment verified and table confirmed',
            result
        );
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function failPaymentController(req, res, next) {
    try {
        const { bookingId } = req.params;
        const { reason } = req.body || {};
        const booking = await bookingService.failPaidBookingPayment(bookingId, reason, {
            role: req.user?.role,
            userId: req.user?.userId
        });
        return sendResponse(res, 200, 'Payment hold released', booking);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function updateBillStatusController(req, res, next) {
    try {
        const { bookingId } = req.params;
        const { status, error } = req.body || {};
        const booking = await bookingService.updateBookingBillStatus(
            bookingId,
            { status, error },
            { role: req.user?.role, userId: req.user?.userId }
        );
        return sendResponse(res, 200, 'Bill status updated', booking);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function getPublicDiningSettingsController(req, res, next) {
    try {
        const data = await settingsService.getDiningGlobalSettings();
        return sendResponse(res, 200, 'Dining policy settings fetched', data);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function getAdminDiningSettingsController(req, res, next) {
    try {
        const [settings, auditLogs] = await Promise.all([
            settingsService.getDiningGlobalSettings(),
            settingsService.listDiningSettingsAuditLogs(50)
        ]);
        return sendResponse(res, 200, 'Dining settings fetched', { settings, auditLogs });
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function updateAdminDiningSettingsController(req, res, next) {
    try {
        const settings = await settingsService.updateDiningGlobalSettings(req.body || {}, {
            role: req.user?.role,
            userId: req.user?.userId,
            email: req.user?.email || ''
        });
        const auditLogs = await settingsService.listDiningSettingsAuditLogs(50);
        return sendResponse(res, 200, 'Dining settings updated', { settings, auditLogs });
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}

export async function listDiningSettingsAuditLogsController(req, res, next) {
    try {
        const logs = await settingsService.listDiningSettingsAuditLogs(req.query?.limit);
        return sendResponse(res, 200, 'Audit logs fetched', logs);
    } catch (error) {
        return handleControllerError(res, next, error);
    }
}
