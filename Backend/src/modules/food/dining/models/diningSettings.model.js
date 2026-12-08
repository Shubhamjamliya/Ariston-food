import mongoose from 'mongoose';

const diningSettingsSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            default: 'global',
            unique: true
        },
        gstRate: {
            type: Number,
            default: 5,
            min: 0,
            max: 28
        },
        refundWindowMin: {
            type: Number,
            default: 120, // 2 hours before slot startAt
            min: 0,
            max: 10080
        },
        noShowGraceMin: {
            type: Number,
            default: 15, // 15 minutes after slot startAt
            min: 0,
            max: 180
        }
    },
    {
        timestamps: true,
        collection: 'food_dining_settings'
    }
);

export const DiningSettings =
    mongoose.models.FoodDiningSettings || mongoose.model('FoodDiningSettings', diningSettingsSchema);

const diningSettingsAuditSchema = new mongoose.Schema(
    {
        settingKey: {
            type: String,
            required: true,
            default: 'gstRate'
        },
        oldValue: {
            type: mongoose.Schema.Types.Mixed,
            required: true
        },
        newValue: {
            type: mongoose.Schema.Types.Mixed,
            required: true
        },
        changedByAdminId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true
        },
        changedByEmail: {
            type: String,
            default: '',
            trim: true
        },
        changedAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: false,
        collection: 'food_dining_settings_audit_logs'
    }
);

diningSettingsAuditSchema.index({ changedAt: -1 });

export const DiningSettingsAuditLog =
    mongoose.models.FoodDiningSettingsAuditLog || mongoose.model('FoodDiningSettingsAuditLog', diningSettingsAuditSchema);
