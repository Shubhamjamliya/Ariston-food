import express from 'express';
import {
    getAvailabilityController,
    createBookingController,
    createStaffBookingController,
    getMyBookingsController,
    cancelMyBookingController,
    getRestaurantBookingsController,
    getReservationsBoardController,
    updateBookingStatusController,
    moveBookingTableController,
    createBookingReviewController,
    listTablesController,
    createTableController,
    updateTableController,
    deleteTableController,
    getScheduleController,
    upsertScheduleController,
    verifyPaymentController,
    failPaymentController,
    updateBillStatusController,
    getPublicDiningSettingsController
} from '../controllers/diningBooking.controller.js';
import { releaseExpiredPaymentHolds } from '../services/diningConfig.service.js';
import { authMiddleware } from '../../../../core/auth/auth.middleware.js';
import { requireRoles } from '../../../../core/roles/role.middleware.js';

const router = express.Router();

if (process.env.NODE_ENV !== 'test') {
    const timer = setInterval(() => {
        void releaseExpiredPaymentHolds().catch(() => {});
    }, 60 * 1000);
    if (typeof timer.unref === 'function') timer.unref();
}

// Public policy & live customer availability
router.get('/settings/public', getPublicDiningSettingsController);
router.get('/availability/:restaurantIdentifier', getAvailabilityController);

// User bookings endpoints
router.post('/', authMiddleware, requireRoles('USER'), createBookingController);
router.get('/', authMiddleware, requireRoles('USER'), getMyBookingsController);
router.post('/:bookingId/verify-payment', authMiddleware, requireRoles('USER'), verifyPaymentController);
router.post('/:bookingId/fail-payment', authMiddleware, requireRoles('USER'), failPaymentController);
router.patch('/:bookingId/cancel', authMiddleware, requireRoles('USER'), cancelMyBookingController);
router.post('/:bookingId/review', authMiddleware, requireRoles('USER'), createBookingReviewController);

// Staff (Restaurant & Admin) reservations board, walk-in/phone booking, status & table moves
router.get('/board', authMiddleware, requireRoles('RESTAURANT'), getReservationsBoardController);
router.get('/board/:restaurantIdentifier', authMiddleware, requireRoles('RESTAURANT', 'ADMIN'), getReservationsBoardController);
router.post('/staff', authMiddleware, requireRoles('RESTAURANT', 'ADMIN'), createStaffBookingController);
router.patch('/:bookingId/move-table', authMiddleware, requireRoles('RESTAURANT', 'ADMIN'), moveBookingTableController);
router.patch('/:bookingId/status', authMiddleware, requireRoles('RESTAURANT', 'ADMIN'), updateBookingStatusController);
router.patch('/:bookingId/bill-status', authMiddleware, requireRoles('RESTAURANT', 'ADMIN'), updateBillStatusController);

// Restaurant self-service table & schedule endpoints
router.get('/tables', authMiddleware, requireRoles('RESTAURANT'), listTablesController);
router.post('/tables', authMiddleware, requireRoles('RESTAURANT'), createTableController);
router.patch('/tables/:tableId', authMiddleware, requireRoles('RESTAURANT'), updateTableController);
router.delete('/tables/:tableId', authMiddleware, requireRoles('RESTAURANT'), deleteTableController);
router.get('/schedule', authMiddleware, requireRoles('RESTAURANT'), getScheduleController);
router.put('/schedule', authMiddleware, requireRoles('RESTAURANT'), upsertScheduleController);

// Shared booking view (User checking seating OR Restaurant/Admin viewing queue)
router.get('/by-restaurant/:restaurantIdentifier', authMiddleware, requireRoles('USER', 'RESTAURANT', 'ADMIN'), getRestaurantBookingsController);

export default router;
