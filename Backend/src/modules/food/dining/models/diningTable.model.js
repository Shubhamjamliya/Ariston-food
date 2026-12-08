import mongoose from 'mongoose';

const diningTableSchema = new mongoose.Schema(
    {
        restaurantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodRestaurant',
            required: true,
            index: true
        },
        name: {
            type: String,
            required: true,
            trim: true
        },
        minSeats: {
            type: Number,
            required: true,
            min: 1,
            default: 1
        },
        maxSeats: {
            type: Number,
            required: true,
            min: 1,
            default: 4
        },
        area: {
            type: String,
            trim: true,
            default: 'Main Hall'
        },
        bookingFee: {
            type: Number,
            min: 0,
            default: 0
        },
        active: {
            type: Boolean,
            default: true,
            index: true
        }
    },
    {
        timestamps: true,
        collection: 'food_dining_tables'
    }
);

diningTableSchema.index({ restaurantId: 1, active: 1, maxSeats: 1 });
diningTableSchema.index({ restaurantId: 1, name: 1 }, { unique: true });

export const DiningTable =
    mongoose.models.FoodDiningTable || mongoose.model('FoodDiningTable', diningTableSchema);
