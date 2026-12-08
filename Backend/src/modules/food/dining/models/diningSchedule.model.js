import mongoose from 'mongoose';

const weeklyHourSchema = new mongoose.Schema(
    {
        day: {
            type: Number,
            required: true,
            min: 0,
            max: 6 // 0 = Sunday ... 6 = Saturday
        },
        isOpen: {
            type: Boolean,
            default: true
        },
        openTime: {
            type: String,
            default: '11:00' // HH:mm in IST
        },
        closeTime: {
            type: String,
            default: '23:00' // HH:mm in IST; if <= openTime, treated as past-midnight (next day)
        }
    },
    { _id: false }
);

const holidaySchema = new mongoose.Schema(
    {
        date: {
            type: String,
            required: true,
            trim: true // YYYY-MM-DD in IST
        },
        reason: {
            type: String,
            trim: true,
            default: ''
        }
    },
    { _id: false }
);

export const DEFAULT_WEEKLY_HOURS = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    isOpen: true,
    openTime: '11:00',
    closeTime: '23:00'
}));

const diningScheduleSchema = new mongoose.Schema(
    {
        restaurantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodRestaurant',
            required: true,
            unique: true
        },
        weeklyHours: {
            type: [weeklyHourSchema],
            default: () => DEFAULT_WEEKLY_HOURS
        },
        slotIntervalMin: {
            type: Number,
            default: 30,
            min: 15,
            max: 120
        },
        diningDurationMin: {
            type: Number,
            default: 90,
            min: 30,
            max: 360
        },
        bufferMin: {
            type: Number,
            default: 15,
            min: 0,
            max: 120
        },
        holidays: {
            type: [holidaySchema],
            default: []
        },
        cutoffMin: {
            type: Number,
            default: 30,
            min: 0,
            max: 1440
        },
        advanceDays: {
            type: Number,
            default: 14,
            min: 1,
            max: 90
        },
        maxActiveBookingsPerUser: {
            type: Number,
            default: 3,
            min: 1,
            max: 20
        }
    },
    {
        timestamps: true,
        collection: 'food_dining_schedules'
    }
);

export const DiningSchedule =
    mongoose.models.FoodDiningSchedule || mongoose.model('FoodDiningSchedule', diningScheduleSchema);
