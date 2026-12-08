import mongoose from 'mongoose';
import { reconcileWallets, reconcileOrders, repairOrder, getLatestReport, getReportHistory, runFullCheck } from '../../core/payments/reconciliation.service.js';

// GET /food/admin/payments/reconciliation (customer wallets)
export const getWalletReconciliation = async (req, res, next) => {
    try {
        const data = await reconcileWallets();
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

// GET /food/admin/payments/reconciliation/orders?checkGateway=true
// Finds order / finance-record / ledger / gateway inconsistencies (read-only).
export const getOrderReconciliation = async (req, res, next) => {
    try {
        const data = await reconcileOrders({
            checkGateway: String(req.query.checkGateway || '') === 'true',
            limit: Math.min(Number(req.query.limit) || 500, 2000)
        });
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

// POST /food/admin/payments/reconciliation/orders/:orderId/repair
// Applies the safe repairs for one order and reports what was done.
export const repairOrderFinance = async (req, res, next) => {
    try {
        const { orderId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return res.status(400).json({ success: false, message: 'Invalid order id' });
        }
        const data = await repairOrder(new mongoose.Types.ObjectId(orderId), req.user?.userId);
        res.json({ success: true, data });
    } catch (error) {
        if (error.statusCode === 409) return res.status(409).json({ success: false, message: error.message });
        next(error);
    }
};

// GET /food/admin/payments/reconciliation/report/latest?kind=full|self_heal
// The latest scheduled run: what it found, what it repaired, and what still needs a human.
export const getLatestReconciliationReport = async (req, res, next) => {
    try {
        const kind = ['full', 'self_heal', 'manual'].includes(req.query.kind) ? req.query.kind : undefined;
        res.json({ success: true, data: await getLatestReport(kind) });
    } catch (error) {
        next(error);
    }
};

// POST /food/admin/payments/reconciliation/run
// Run the full check now and save it to the history.
export const runReconciliationNow = async (req, res, next) => {
    try {
        const report = await runFullCheck();
        if (!report) return res.status(409).json({ success: false, message: 'A reconciliation run is already in progress' });
        res.json({ success: true, data: report });
    } catch (error) {
        next(error);
    }
};

// GET /food/admin/payments/reconciliation/reports?limit=20
export const listReconciliationReports = async (req, res, next) => {
    try {
        res.json({ success: true, data: await getReportHistory(req.query.limit) });
    } catch (error) {
        next(error);
    }
};
