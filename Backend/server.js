import http from 'http';
import { config } from './src/config/env.js';
import { validateConfig } from './src/config/validateEnv.js';
import { connectDB, disconnectDB } from './src/config/db.js';
import { loadEnvFromDb } from './src/config/envLoader.js';
import { repairNotificationIndexes } from './src/core/notifications/models/notification.model.js';
import { connectRedis, closeRedis } from './src/config/redis.js';
import { initSocket } from './src/config/socket.js';
import { initializeQueues, closeBullMQConnection } from './src/queues/index.js';
import { expireExpiredOffers } from './src/modules/food/admin/services/admin.service.js';
import { syncExpiredFssaiNotifications } from './src/modules/food/restaurant/services/fssaiExpiry.service.js';
import { getPlatformMode, isSingleVendor, getDefaultRestaurant, syncPlatformModeFromDB } from './src/config/platformMode.js';

import { logger } from './src/utils/logger.js';
import { initializeFirebaseRealtime } from './src/config/firebase.js';

const SHUTDOWN_TIMEOUT_MS = 10000;
let server = null;
let expireOffersInterval = null;
let fssaiExpiryInterval = null;
let paymentReconcileInterval = null;
let refundRetryInterval = null;
let dispatchSweepInterval = null;
let restaurantAutoRejectInterval = null;

const gracefulShutdown = async (signal) => {
    logger.info(`${signal} received, starting graceful shutdown`);
    if (!server) {
        process.exit(0);
        return;
    }
    server.close(async () => {
        try {
            await disconnectDB();
            await closeRedis();
            await closeBullMQConnection();
            if (expireOffersInterval) clearInterval(expireOffersInterval);
            if (fssaiExpiryInterval) clearInterval(fssaiExpiryInterval);
            if (paymentReconcileInterval) clearInterval(paymentReconcileInterval);
            if (refundRetryInterval) clearInterval(refundRetryInterval);
            if (dispatchSweepInterval) clearInterval(dispatchSweepInterval);
            if (restaurantAutoRejectInterval) clearInterval(restaurantAutoRejectInterval);
            logger.info('Graceful shutdown complete');
            process.exit(0);
        } catch (err) {
            logger.error(`Shutdown error: ${err.message}`);
            process.exit(1);
        }
    });
    setTimeout(() => {
        logger.error('Shutdown timeout, forcing exit');
        process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
};

const startServer = async () => {
    try {
        validateConfig();

        // 1. Connect to Database (MongoDB)
        await connectDB();
        // Credentials saved in Admin > Env Managements override .env
        await loadEnvFromDb();
        initializeFirebaseRealtime();
        // Imported after the settings are loaded, so values read at import time (rate limits ...) use them
        const { default: app } = await import('./src/app.js');
        // Load dynamic platform mode saved in database (if any)
        await syncPlatformModeFromDB();
        // Old sparse unique index on food_notifications dropped inbox messages; replace it once.
        void repairNotificationIndexes();

        // 1a. Single-vendor boot check: fail fast if default restaurant missing from DB
        if (isSingleVendor()) {
            logger.info(`[platform] Running in single_vendor mode — verifying default restaurant…`);
            const defaultRest = await getDefaultRestaurant();
            if (!defaultRest) {
                logger.error(
                    `[platform] FATAL: single_vendor mode requires DEFAULT_RESTAURANT_ID="${config.defaultRestaurantId}" ` +
                    'to exist in the database. Run: npm run seed:default-restaurant'
                );
                process.exit(1);
            }
            logger.info(`[platform] Default restaurant confirmed: "${defaultRest.restaurantName}" (${defaultRest._id})`);
        } else {
            logger.info(`[platform] Running in marketplace mode`);
        }

        // 2. Create HTTP server from Express app
        const httpServer = http.createServer(app);

        // 3. Initialize Socket.IO with the HTTP server (Redis adapter when Redis enabled)
        await initSocket(httpServer);

        if (config.redisEnabled) {
            await connectRedis();
        }
        
        // 5a. Watchdog: Recover stuck orders from previous run
        try {
            const { recoverStuckOrders } = await import('./src/modules/food/orders/services/order.service.js');
            await recoverStuckOrders();
        } catch (err) {
            logger.error(`Watchdog startup error: ${err.message}`);
        }

        // 5. Conditionally initialize BullMQ queues.
        // BullMQ requires Redis; skip queue bootstrap when Redis is disabled.
        // Never block / crash API if Redis is temporarily down.
        if (config.bullmqEnabled && config.redisEnabled) {
            try {
                await initializeQueues();
            } catch (err) {
                logger.error(`BullMQ initialization error (server continues): ${err.message}`);
            }
        } else if (config.bullmqEnabled && !config.redisEnabled) {
            logger.warn('BullMQ is enabled but Redis is disabled. Queue initialization skipped.');
        }

        // 6. Start the HTTP server
        server = httpServer.listen(config.port, config.host, () => {
            logger.info(`Server running in ${config.nodeEnv} mode on ${config.host}:${config.port}`);
            console.log(`🌐 [URL] http://localhost:${config.port}`);
        });

        const runExpire = async () => {
            try {
                await expireExpiredOffers();
            } catch (err) {
                logger.error(`Expire offers error: ${err.message}`);
            }
        };
        runExpire();
        expireOffersInterval = setInterval(runExpire, 5 * 60 * 1000);

        const runFssaiExpirySync = async () => {
            try {
                await syncExpiredFssaiNotifications();
            } catch (err) {
                logger.error(`FSSAI expiry sync error: ${err.message}`);
            }
        };
        runFssaiExpirySync();
        fssaiExpiryInterval = setInterval(runFssaiExpirySync, 60 * 60 * 1000);

        // Paid-but-no-order safety net: create the order from the persisted intent, else auto-refund.
        const runPaymentReconcile = async () => {
            try {
                const { reconcilePendingOnlinePayments } = await import('./src/modules/food/orders/services/order.service.js');
                await reconcilePendingOnlinePayments();
            } catch (err) {
                logger.error(`Payment reconcile error: ${err.message}`);
            }
        };
        setTimeout(runPaymentReconcile, 30 * 1000);
        paymentReconcileInterval = setInterval(runPaymentReconcile, 2 * 60 * 1000);

        // Cancelled orders whose refund failed: retry every 10 minutes (max 5 attempts each).
        const runRefundRetry = async () => {
            try {
                const { retryFailedRefunds } = await import('./src/modules/food/orders/services/order.service.js');
                await retryFailedRefunds();
            } catch (err) {
                logger.error(`Refund retry error: ${err.message}`);
            }
        };
        refundRetryInterval = setInterval(runRefundRetry, 10 * 60 * 1000);

        // Delivery orders whose rider-search retry was lost (Redis/worker down, deploy): restart the hunt.
        const runDispatchSweep = async () => {
            try {
                const { resumeStalledDispatches } = await import('./src/modules/food/orders/services/order-dispatch.service.js');
                const count = await resumeStalledDispatches();
                if (count > 0) logger.info(`Dispatch sweep: restarted rider search for ${count} order(s)`);
            } catch (err) {
                logger.error(`Dispatch sweep error: ${err.message}`);
            }
        };
        dispatchSweepInterval = setInterval(runDispatchSweep, 60 * 1000);

        // New orders the restaurant did not accept within the admin's accept time: reject them (also when the
        // restaurant app is closed; the app's own countdown only runs while it is open).
        const runRestaurantAutoReject = async () => {
            try {
                const { autoRejectExpiredRestaurantOrders } = await import('./src/modules/food/orders/services/order.service.js');
                const count = await autoRejectExpiredRestaurantOrders();
                if (count > 0) logger.info(`Restaurant auto-reject: ${count} order(s) not accepted in time`);
            } catch (err) {
                logger.error(`Restaurant auto-reject error: ${err.message}`);
            }
        };
        restaurantAutoRejectInterval = setInterval(runRestaurantAutoReject, 30 * 1000);

        process.on('SIGINT', () => gracefulShutdown('SIGINT'));
        process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

        // Handle server errors (like EADDRINUSE)
        server.on('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                logger.error(`Port ${config.port} is already in use. Please kill the process or use a different port.`);
            } else {
                logger.error(`Server Error: ${err.message}`);
            }
            process.exit(1);
        });

        // Handle unhandled promise rejections
        process.on('unhandledRejection', (err) => {
            logger.error(`Unhandled Rejection: ${err?.message || err}`);
            if (config.nodeEnv === 'production') {
                if (server) server.close(() => process.exit(1));
                else process.exit(1);
            }
        });

        process.on('uncaughtException', (err) => {
            logger.error(`Uncaught Exception: ${err?.message || err}`);
            if (config.nodeEnv === 'production') {
                process.exit(1);
            }
        });

    } catch (error) {
        logger.error(`Error starting server: ${error.message}`);
        process.exit(1);
    }
};

startServer();

