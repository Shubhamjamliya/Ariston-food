import mongoose from 'mongoose';
import { DEFAULT_RIDER_THEME, DEFAULT_USER_THEME } from '../utils/appThemes.js';

const userThemeSchema = new mongoose.Schema(
    {
        presetId: { type: String, default: DEFAULT_USER_THEME.presetId },
        primary: { type: String, default: DEFAULT_USER_THEME.primary },
        primaryDark: { type: String, default: DEFAULT_USER_THEME.primaryDark },
        accent: { type: String, default: DEFAULT_USER_THEME.accent },
        accentLight: { type: String, default: DEFAULT_USER_THEME.accentLight },
        softBg: { type: String, default: DEFAULT_USER_THEME.softBg },
        defaultMode: {
            type: String,
            enum: ['system', 'light', 'dark'],
            default: DEFAULT_USER_THEME.defaultMode
        },
        allowModeSwitch: { type: Boolean, default: DEFAULT_USER_THEME.allowModeSwitch }
    },
    { _id: false }
);

const riderThemeSchema = new mongoose.Schema(
    {
        presetId: { type: String, default: DEFAULT_RIDER_THEME.presetId },
        primary: { type: String, default: DEFAULT_RIDER_THEME.primary },
        primaryStrong: { type: String, default: DEFAULT_RIDER_THEME.primaryStrong },
        primarySoft: { type: String, default: DEFAULT_RIDER_THEME.primarySoft },
        bg: { type: String, default: DEFAULT_RIDER_THEME.bg },
        pageFrom: { type: String, default: DEFAULT_RIDER_THEME.pageFrom },
        pageTo: { type: String, default: DEFAULT_RIDER_THEME.pageTo }
    },
    { _id: false }
);

const businessSettingsSchema = new mongoose.Schema(
    {
        companyName: { type: String, required: true, default: 'Ariston Cafe' },
        email: { type: String, required: true, default: 'admin@appzeto.com' },
        phone: {
            countryCode: { type: String, default: '+91' },
            number: { type: String, default: '' }
        },
        address: { type: String, default: '' },
        state: { type: String, default: '' },
        pincode: { type: String, default: '' },
        region: { type: String, default: 'India' },
        logo: {
            url: { type: String, default: '' },
            publicId: { type: String, default: '' }
        },
        favicon: {
            url: { type: String, default: '' },
            publicId: { type: String, default: '' }
        },
        platformMode: {
            type: String,
            enum: ['marketplace', 'single_vendor'],
            default: 'marketplace'
        },
        appThemes: {
            user: { type: userThemeSchema, default: () => ({ ...DEFAULT_USER_THEME }) },
            rider: { type: riderThemeSchema, default: () => ({ ...DEFAULT_RIDER_THEME }) }
        }
    },
    { timestamps: true }
);

export const FoodBusinessSettings = mongoose.model('FoodBusinessSettings', businessSettingsSchema);
