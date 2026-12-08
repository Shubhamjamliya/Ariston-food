import { FoodOrder } from '../../modules/food/orders/models/order.model.js';
import { FoodTransaction } from '../../modules/food/orders/models/foodTransaction.model.js';
import { PendingOnlinePayment } from '../../modules/food/orders/models/pendingOnlinePayment.model.js';
import { FoodUserWallet } from '../../modules/food/user/models/userWallet.model.js';
import { updateTransactionStatus } from '../../modules/food/orders/services/foodTransaction.service.js';
import { getRazorpayInstance, isRazorpayConfigured, fetchRazorpayPayment } from '../../modules/food/orders/helpers/razorpay.helper.js';
import { PaymentReconciliationReport } from './models/reconciliationReport.model.js';

/**
 * Payment reconciliation: compares orders, finance records, wallets and Razorpay.
 *
 * Checks never change anything. repairOrder() runs only when an admin presses Repair, and moves
 * money only through settleRefundOnCancel() (race-safe, credits the customer's wallet).
 * Failed refunds and paid-but-no-order payments are already retried by the jobs in server.js.
 */

const EPSILON = 0.01;
const MIN_AGE_MINUTES = 3; // never report something a request may still be working on
const STUCK_REFUND_MINUTES = 15;
const GATEWAY_PENDING_MINUTES = 10;
const CANCELLED = /^cancelled/;
const ONLINE = ['razorpay', 'razorpay_qr', 'wallet'];

const minutesAgo = (n) => new Date(Date.now() - n * 60 * 1000);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const issue = (type, severity, orderId, detail, extra = {}) => ({ type, severity, orderId: String(orderId || ''), detail, ...extra });

/** Wallet balance must equal credits minus debits in that wallet's own history. */
export async function reconcileWallets({ maxMismatches = 200 } = {}) {
    const wallets = await FoodUserWallet.find().select('userId balance transactions.type transactions.amount transactions.status').lean();
    const mismatches = [];
    let mismatched = 0;
    for (const wallet of wallets) {
        const rows = (wallet.transactions || []).filter((t) => String(t.status || 'Completed').toLowerCase() === 'completed');
        const ledger = round2(rows.reduce((sum, t) => sum + (t.type === 'deduction' ? -1 : 1) * (Number(t.amount) || 0), 0));
        const balance = round2(wallet.balance);
        const delta = round2(balance - ledger);
        if (Math.abs(delta) < EPSILON) continue;
        mismatched += 1;
        if (mismatches.length < maxMismatches) {
            mismatches.push({
                entityType: 'user', entityId: String(wallet.userId), walletBalance: balance,
                ledgerBalance: ledger, delta, ledgerTransactionCount: rows.length
            });
        }
    }
    return { checkedAt: new Date().toISOString(), checked: wallets.length, mismatched, mismatches };
}

/** Wallet history entries that mention these orders: Set of "orderId:type". */
async function walletEntries(orderIds) {
    if (!orderIds.length) return new Set();
    const ids = [...orderIds, ...orderIds.map(String)];
    const rows = await FoodUserWallet.aggregate([
        { $match: { 'transactions.metadata.orderId': { $in: ids } } },
        { $unwind: '$transactions' },
        { $match: { 'transactions.metadata.orderId': { $in: ids } } },
        { $project: { orderId: '$transactions.metadata.orderId', type: '$transactions.type' } }
    ]);
    return new Set(rows.map((r) => `${r.orderId}:${r.type}`));
}

/**
 * @param {Object} [opts]
 * @param {number} [opts.limit=500] max rows examined per check
 * @param {boolean} [opts.checkGateway=false] also ask Razorpay about recent unpaid online orders (read only)
 */
export async function reconcileOrders({ limit = 500, checkGateway = false } = {}) {
    const issues = [];
    const settledBefore = minutesAgo(MIN_AGE_MINUTES);
    const txCollection = FoodTransaction.collection.name;
    const orderCollection = FoodOrder.collection.name;

    // 1. Paid / refunded order with no finance record
    const noTx = await FoodOrder.aggregate([
        { $match: { 'payment.status': { $in: ['paid', 'refunded'] }, updatedAt: { $lt: settledBefore } } },
        { $sort: { updatedAt: -1 } },
        { $limit: limit },
        { $lookup: { from: txCollection, localField: '_id', foreignField: 'orderId', as: 'tx' } },
        { $match: { tx: { $size: 0 } } },
        { $project: { 'payment.status': 1 } }
    ]);
    for (const o of noTx) issues.push(issue('paid_order_without_transaction', 'critical', o._id, `Order is ${o.payment?.status} but has no finance record`));

    // 2. Finance record with no order
    const noOrder = await FoodTransaction.aggregate([
        { $sort: { createdAt: -1 } },
        { $limit: limit },
        { $lookup: { from: orderCollection, localField: 'orderId', foreignField: '_id', as: 'order' } },
        { $match: { order: { $size: 0 } } },
        { $project: { orderId: 1, status: 1 } }
    ]);
    for (const t of noOrder) issues.push(issue('transaction_without_order', 'warning', t.orderId, `Finance record (${t.status}) points at a missing order`));

    // 3. Order and finance record disagree
    const txs = await FoodTransaction.aggregate([
        { $match: { updatedAt: { $lt: settledBefore } } },
        { $sort: { updatedAt: -1 } },
        { $limit: limit },
        { $lookup: { from: orderCollection, localField: 'orderId', foreignField: '_id', as: 'order' } },
        { $unwind: '$order' },
        {
            $project: {
                orderId: 1, status: 1, settlement: 1,
                orderStatus: '$order.orderStatus', payStatus: '$order.payment.status', method: '$order.payment.method'
            }
        }
    ]);
    for (const t of txs) {
        const cancelled = CANCELLED.test(t.orderStatus || '');
        if (!cancelled && t.payStatus === 'paid' && ['pending', 'authorized', 'failed'].includes(t.status)) {
            issues.push(issue('order_transaction_status_mismatch', t.method === 'cash' ? 'warning' : 'critical', t.orderId,
                `Order says 'paid', finance record says '${t.status}'`, { repairable: 'resync' }));
        }
        if (t.payStatus === 'refunded' && t.status === 'captured') {
            issues.push(issue('order_refunded_transaction_not', 'warning', t.orderId, 'Order shows refunded but the finance record still says captured', { repairable: 'resync' }));
        }
        if (t.status === 'captured' && ONLINE.includes(t.method) && !['paid', 'refunded'].includes(t.payStatus)) {
            issues.push(issue('captured_record_order_unpaid', 'critical', t.orderId, `Finance record is captured but the order says '${t.payStatus}'`));
        }
        if (t.settlement?.isRestaurantSettled && t.status !== 'captured') {
            issues.push(issue('restaurant_settled_not_captured', 'warning', t.orderId, `Restaurant payout marked settled but payment status is '${t.status}'`));
        }
    }

    // 4. Money taken for a cancelled order and not returned
    const cancelledPaid = await FoodOrder.find({
        orderStatus: CANCELLED,
        'payment.status': 'paid',
        'payment.method': { $in: ONLINE },
        'payment.refund.status': { $ne: 'processed' },
        updatedAt: { $lt: settledBefore }
    }).select('payment.method payment.refund updatedAt').sort({ updatedAt: -1 }).limit(limit).lean();
    const alreadyCredited = await walletEntries(cancelledPaid.map((o) => o._id));
    for (const o of cancelledPaid) {
        if (o.payment?.refund?.status === 'pending') {
            if (o.updatedAt < minutesAgo(STUCK_REFUND_MINUTES)) {
                issues.push(issue('refund_stuck', 'critical', o._id, `Refund has been 'pending' for over ${STUCK_REFUND_MINUTES} minutes`));
            }
            continue;
        }
        const credited = alreadyCredited.has(`${o._id}:refund`);
        issues.push(issue('captured_payment_on_cancelled_order', 'critical', o._id,
            credited ? 'Wallet already has a refund entry for this order, but the order still says paid' : 'Customer paid but the cancelled order was not refunded',
            !credited && o.payment?.method !== 'razorpay_qr' ? { repairable: 'refund' } : {}));
    }

    // 5. Wallet payments / refunds must appear in the wallet history
    const walletOrders = await FoodOrder.find({ 'payment.method': 'wallet', 'payment.status': { $in: ['paid', 'refunded'] }, updatedAt: { $lt: settledBefore } })
        .select('payment.status payment.refund').sort({ updatedAt: -1 }).limit(limit).lean();
    const entries = await walletEntries(walletOrders.map((o) => o._id));
    for (const o of walletOrders) {
        if (!entries.has(`${o._id}:deduction`)) issues.push(issue('wallet_payment_missing_ledger_row', 'critical', o._id, 'Wallet-paid order has no wallet debit'));
        if (o.payment?.refund?.destination === 'wallet' && o.payment.refund.status === 'processed' && !entries.has(`${o._id}:refund`)) {
            issues.push(issue('wallet_refund_missing_ledger_row', 'critical', o._id, 'Refund marked as sent to wallet but there is no wallet credit'));
        }
    }

    // 6. Paid online, no order could be made, and the automatic refund failed
    const failedRefunds = await PendingOnlinePayment.find({ status: 'refund_failed' }).select('rzOrderId lastError').limit(limit).lean();
    for (const p of failedRefunds) {
        issues.push(issue('payment_without_order_refund_failed', 'critical', '', `Razorpay order ${p.rzOrderId}: ${p.lastError || 'refund failed'}`));
    }

    // 7. Razorpay says paid, we say unpaid (optional, only reads from Razorpay)
    if (checkGateway && isRazorpayConfigured()) {
        const instance = getRazorpayInstance();
        const unpaid = await FoodOrder.find({
            'payment.method': 'razorpay',
            'payment.status': { $in: ['created', 'authorized', 'failed'] },
            'payment.razorpay.orderId': { $gt: '' },
            createdAt: { $lt: minutesAgo(GATEWAY_PENDING_MINUTES), $gt: minutesAgo(48 * 60) }
        }).select('payment.razorpay.orderId').limit(100).lean();
        for (const o of unpaid) {
            try {
                const list = await instance.orders.fetchPayments(o.payment.razorpay.orderId);
                const captured = (list?.items || []).find((p) => p.status === 'captured');
                if (captured) issues.push(issue('gateway_paid_database_pending', 'critical', o._id, `Razorpay captured ${captured.id} but the order is unpaid here`));
            } catch (err) {
                issues.push(issue('gateway_check_failed', 'warning', o._id, err?.error?.description || err?.message || 'Gateway lookup failed'));
            }
        }
    }

    const counts = issues.reduce((acc, i) => ({ ...acc, [i.type]: (acc[i.type] || 0) + 1 }), {});
    return { checkedAt: new Date().toISOString(), total: issues.length, counts, issues };
}

const setRecordStatus = (orderId, status, adminId) =>
    updateTransactionStatus(orderId, 'reconciliation', {
        status, note: 'Reconciliation: matched to the order', recordedByRole: 'ADMIN', recordedById: adminId
    });

const needsPerson = (message) => Object.assign(new Error(message), { statusCode: 409 });

/** Refuse a refund when Razorpay shows money already went back (e.g. refunded in the dashboard). */
async function assertNotRefundedAtGateway(order) {
    if (order.payment?.method !== 'razorpay') return;
    const paymentId = order.payment?.razorpay?.paymentId;
    if (!paymentId || !isRazorpayConfigured()) throw needsPerson('Cannot confirm this payment with Razorpay. Check it by hand.');
    const payment = await fetchRazorpayPayment(paymentId);
    if (Number(payment?.amount_refunded) > 0 || payment?.status !== 'captured') {
        throw needsPerson(`Razorpay shows this payment as '${payment?.status}' with money already returned or not captured. Check it by hand.`);
    }
}

/** Safely repair ONE order. Running it twice does nothing the second time. */
export async function repairOrder(orderId, adminId) {
    const actions = [];
    const order = await FoodOrder.findById(orderId);
    if (!order) return { orderId: String(orderId), actions: [{ action: 'skipped', reason: 'order_not_found' }] };

    // a. paid money on a cancelled order -> refund
    const refundState = order.payment?.refund?.status || 'none';
    if (CANCELLED.test(order.orderStatus) && order.payment?.status === 'paid'
        && ['wallet', 'razorpay'].includes(order.payment?.method) && !['processed', 'pending'].includes(refundState)) {
        const credited = (await walletEntries([order._id])).has(`${order._id}:refund`);
        if (!credited) {
            await assertNotRefundedAtGateway(order);
            const { settleRefundOnCancel } = await import('../../modules/food/orders/services/order.service.js');
            const result = await settleRefundOnCancel(order, { reason: 'Reconciliation: paid cancelled order' });
            if (result.status === 'failed') throw new Error(result.error || 'Refund failed');
            actions.push({ action: 'refund_to_wallet', status: result.status });
        }
    }

    // b. finance record out of step with the order
    const fresh = await FoodOrder.findById(orderId).select('orderStatus payment.status').lean();
    const tx = await FoodTransaction.findOne({ orderId: order._id }).select('status').lean();
    if (tx && fresh.payment?.status === 'paid' && !CANCELLED.test(fresh.orderStatus) && ['pending', 'authorized', 'failed'].includes(tx.status)) {
        await setRecordStatus(order._id, 'captured', adminId);
        actions.push({ action: 'record_marked_captured' });
    } else if (tx && fresh.payment?.status === 'refunded' && tx.status === 'captured') {
        await setRecordStatus(order._id, 'refunded', adminId);
        actions.push({ action: 'record_marked_refunded' });
    }

    return { orderId: String(orderId), actions };
}

let running = false;

/** One full check (including Razorpay and wallets), saved to the history. Changes nothing else. */
export async function runFullCheck() {
    if (running) return null;
    running = true;
    const startedAt = new Date();
    const report = { kind: 'manual', startedAt, ok: true };
    try {
        const wallets = await reconcileWallets();
        const found = await reconcileOrders({ limit: 1000, checkGateway: true });
        const walletIssues = wallets.mismatches.map((m) => ({ type: 'wallet_ledger_mismatch', severity: 'critical', ...m }));
        const critical = found.issues.filter((i) => i.severity === 'critical').length;
        Object.assign(report, {
            issueTotal: found.total,
            criticalTotal: critical,
            counts: found.counts,
            walletMismatches: wallets.mismatched,
            remaining: [...walletIssues, ...found.issues].slice(0, 100),
            remainingCritical: critical + wallets.mismatched
        });
    } catch (err) {
        report.ok = false;
        report.error = String(err?.message || err).slice(0, 500);
    } finally {
        running = false;
    }
    report.finishedAt = new Date();
    report.durationMs = report.finishedAt - startedAt;
    return (await PaymentReconciliationReport.create(report)).toObject();
}

export const getLatestReport = (kind) =>
    PaymentReconciliationReport.findOne(kind ? { kind } : {}).sort({ createdAt: -1 }).lean();

export const getReportHistory = (limit = 20) =>
    PaymentReconciliationReport.find({})
        .sort({ createdAt: -1 })
        .limit(Math.min(Math.max(Number(limit) || 20, 1), 100))
        .lean();
