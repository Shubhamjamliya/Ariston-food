import mongoose from 'mongoose';

const diningTableLockSchema = new mongoose.Schema(
    {
        restaurantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodRestaurant',
            required: true,
            index: true
        },
        tableId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodDiningTable',
            required: true
        },
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodDiningBooking',
            required: true,
            index: true
        },
        bucketStart: {
            type: Date,
            required: true
        }
    },
    {
        timestamps: true,
        collection: 'food_dining_table_locks'
    }
);

// Unique lock per table per 15-minute bucket to prevent double booking across concurrent transactions
diningTableLockSchema.index({ tableId: 1, bucketStart: 1 }, { unique: true });

export const DiningTableLock =
    mongoose.models.FoodDiningTableLock || mongoose.model('FoodDiningTableLock', diningTableLockSchema);
