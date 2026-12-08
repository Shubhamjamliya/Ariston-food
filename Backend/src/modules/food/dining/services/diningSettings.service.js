import { ValidationError, ForbiddenError } from '../../../../core/auth/errors.js';
import { DiningSettings, DiningSettingsAuditLog } from '../models/diningSettings.model.js';

export const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

export function computeBookingGstBreakdown(bookingFee, gstRate = 5, gstin = '') {
    const totalAmount = round2(Math.max(0, Number(bookingFee) || 0));
    const rate = Math.min(28, Math.max(0, Number(gstRate) || 0));
    if (totalAmount <= 0) {
        return {
            bookingFee: 0,
            gstRate: rate,
            baseAmount: 0,
            gstAmount: 0,
            cgst: 0,
            sgst: 0,
            totalAmount: 0,
            currency: 'INR',
            gstin: String(gstin || '').trim(),
            deductedFromFoodBill: true
        };
    }

    const baseAmount = round2(totalAmount / (1 + rate / 100));
    const gstAmount = round2(totalAmount - baseAmount);
    const cgst = round2(gstAmount / 2);
    const sgst = round2(gstAmount - cgst);

    return {
        bookingFee: totalAmount,
        gstRate: rate,
        baseAmount,
        gstAmount,
        cgst,
        sgst,
        totalAmount,
        currency: 'INR',
        gstin: String(gstin || '').trim(),
        deductedFromFoodBill: true
    };
}

export async function getDiningGlobalSettings(session = null) {
    let q = DiningSettings.findOne({ key: 'global' });
    if (session) q = q.session(session);
    const doc = await q.lean();
    if (!doc) {
        return {
            key: 'global',
            gstRate: 5,
            refundWindowMin: 120,
            noShowGraceMin: 15
        };
    }
    return {
        key: 'global',
        gstRate: Number(doc.gstRate ?? 5),
        refundWindowMin: Number(doc.refundWindowMin ?? 120),
        noShowGraceMin: Number(doc.noShowGraceMin ?? 15),
        updatedAt: doc.updatedAt
    };
}

export async function updateDiningGlobalSettings(payload = {}, adminActor = {}) {
    if (adminActor.role !== 'ADMIN' || !adminActor.userId) {
        throw new ForbiddenError('Only authorized admins can change dining booking settings');
    }

    const current = await getDiningGlobalSettings();
    const update = {};
    const auditEntries = [];

    if (payload.gstRate !== undefined) {
        const rate = Number(payload.gstRate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 28) {
            throw new ValidationError('Table booking GST rate must be between 0 and 28');
        }
        const normalizedRate = round2(rate);
        update.gstRate = normalizedRate;
        if (normalizedRate !== current.gstRate) {
            auditEntries.push({
                settingKey: 'gstRate',
                oldValue: current.gstRate,
                newValue: normalizedRate,
                changedByAdminId: adminActor.userId,
                changedByEmail: String(adminActor.email || ''),
                changedAt: new Date()
            });
        }
    }

    if (payload.refundWindowMin !== undefined) {
        const rw = Number(payload.refundWindowMin);
        if (!Number.isFinite(rw) || rw < 0 || rw > 10080) {
            throw new ValidationError('Refund window must be between 0 and 10080 minutes');
        }
        const normalizedRw = Math.round(rw);
        update.refundWindowMin = normalizedRw;
        if (normalizedRw !== current.refundWindowMin) {
            auditEntries.push({
                settingKey: 'refundWindowMin',
                oldValue: current.refundWindowMin,
                newValue: normalizedRw,
                changedByAdminId: adminActor.userId,
                changedByEmail: String(adminActor.email || ''),
                changedAt: new Date()
            });
        }
    }

    if (payload.noShowGraceMin !== undefined) {
        const grace = Number(payload.noShowGraceMin);
        if (!Number.isFinite(grace) || grace < 0 || grace > 180) {
            throw new ValidationError('No-show grace period must be between 0 and 180 minutes');
        }
        const normalizedGrace = Math.round(grace);
        update.noShowGraceMin = normalizedGrace;
        if (normalizedGrace !== current.noShowGraceMin) {
            auditEntries.push({
                settingKey: 'noShowGraceMin',
                oldValue: current.noShowGraceMin,
                newValue: normalizedGrace,
                changedByAdminId: adminActor.userId,
                changedByEmail: String(adminActor.email || ''),
                changedAt: new Date()
            });
        }
    }

    const doc = await DiningSettings.findOneAndUpdate(
        { key: 'global' },
        { $set: { key: 'global', ...update } },
        { new: true, upsert: true, runValidators: true }
    ).lean();

    if (auditEntries.length > 0) {
        await DiningSettingsAuditLog.insertMany(auditEntries);
    }

    return doc;
}

export async function listDiningSettingsAuditLogs(limit = 50) {
    return DiningSettingsAuditLog.find({})
        .sort({ changedAt: -1 })
        .limit(Math.min(200, Math.max(1, Number(limit) || 50)))
        .lean();
}
