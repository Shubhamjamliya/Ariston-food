import mongoose from 'mongoose';

const diningBookingSchema = new mongoose.Schema(
    {
        bookingId: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },
        restaurantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodRestaurant',
            required: true
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodUser',
            required: false,
            default: null
        },
        tableId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodDiningTable',
            default: null
        },
        tableName: {
            type: String,
            default: '',
            trim: true
        },
        guests: {
            type: Number,
            required: true,
            min: 1
        },
        date: {
            type: Date,
            required: true
        },
        timeSlot: {
            type: String,
            required: true,
            trim: true
        },
        startAt: {
            type: Date,
            default: null
        },
        endAt: {
            type: Date,
            default: null
        },
        source: {
            type: String,
            enum: ['online', 'phone', 'walk-in'],
            default: 'online'
        },
        guestName: {
            type: String,
            default: '',
            trim: true
        },
        guestPhone: {
            type: String,
            default: '',
            trim: true
        },
        specialRequest: {
            type: String,
            default: '',
            trim: true
        },
        status: {
            type: String,
            enum: [
                'pending_payment',
                'pending',
                'accepted',
                'confirmed',
                'checked-in',
                'seated',
                'completed',
                'cancelled',
                'rejected',
                'no-show',
                'expired'
            ],
            default: 'confirmed'
        },
        holdExpiresAt: { type: Date, default: null },
        pricing: {
            bookingFee: { type: Number, min: 0, default: 0 },
            gstRate: { type: Number, min: 0, max: 28, default: 5 },
            baseAmount: { type: Number, min: 0, default: 0 },
            gstAmount: { type: Number, min: 0, default: 0 },
            cgst: { type: Number, min: 0, default: 0 },
            sgst: { type: Number, min: 0, default: 0 },
            totalAmount: { type: Number, min: 0, default: 0 },
            currency: { type: String, default: 'INR' },
            gstin: { type: String, default: '', trim: true },
            deductedFromFoodBill: { type: Boolean, default: true }
        },
        payment: {
            method: { type: String, enum: ['free', 'razorpay', 'cash'], default: 'free' },
            status: {
                type: String,
                enum: ['not_required', 'pending', 'paid', 'failed', 'refunded'],
                default: 'not_required'
            },
            razorpayOrderId: { type: String, default: null, index: true },
            razorpayPaymentId: { type: String, default: null },
            razorpaySignature: { type: String, default: null },
            paidAt: { type: Date, default: null },
            refundId: { type: String, default: null },
            refundStatus: { type: String, default: null },
            refundedAt: { type: Date, default: null },
            failureReason: { type: String, default: '' }
        },
        bill: {
            billNumber: { type: String, default: null },
            fileName: { type: String, default: null },
            status: { type: String, enum: ['none', 'pending', 'printed', 'failed'], default: 'none' },
            generatedAt: { type: Date, default: null },
            printedAt: { type: Date, default: null },
            printAttempts: { type: Number, default: 0 },
            lastError: { type: String, default: '' }
        },
        advanceRedeemedOrderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodOrder',
            default: null
        },
        checkedInAt: { type: Date, default: null },
        completedAt: { type: Date, default: null },
        cancelledAt: { type: Date, default: null },
        noShowAt: { type: Date, default: null },
        review: {
            rating: { type: Number, min: 1, max: 5 },
            comment: { type: String, trim: true },
            createdAt: { type: Date }
        }
    },
    {
        collection: 'food_dining_bookings',
        timestamps: true
    }
);

// Optimize database lookups for queue list, seat checks, and history list
diningBookingSchema.index({ restaurantId: 1, date: 1 });
diningBookingSchema.index({ restaurantId: 1, startAt: 1, status: 1 });
diningBookingSchema.index({ userId: 1, date: -1 });
diningBookingSchema.index({ status: 1, holdExpiresAt: 1 });

export const FoodDiningBooking =
    mongoose.models.FoodDiningBooking || mongoose.model('FoodDiningBooking', diningBookingSchema);
