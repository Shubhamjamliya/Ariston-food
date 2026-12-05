import { FoodBusinessSettings } from '../models/businessSettings.model.js';
import { sendResponse } from '../../../../utils/response.js';
import { storeImageBuffer } from '../../../../services/storage.service.js';
import { releaseStoredAssets } from '../../../../services/assetCleanup.service.js';
import { getPlatformMode, isSingleVendor, getDefaultRestaurantId, setPlatformMode } from '../../../../config/platformMode.js';
import { normalizeAppThemes, validateAppThemePatch } from '../utils/appThemes.js';

export async function getBusinessSettings(req, res, next) {
    try {
        let settings = await FoodBusinessSettings.findOne().lean();
        if (!settings) {
            // Create default settings if none exist
            const created = await FoodBusinessSettings.create({
                companyName: 'Ariston Cafe',
                email: 'admin@appzeto.com'
            });
            settings = created.toObject();
        }
        const data = {
            ...settings,
            platformMode: getPlatformMode(),
            defaultRestaurantId: isSingleVendor() ? getDefaultRestaurantId() : null,
            appThemes: normalizeAppThemes(settings.appThemes),
        };
        return sendResponse(res, 200, 'Business settings fetched successfully', data);
    } catch (error) {
        next(error);
    }
}

export async function updateBusinessSettings(req, res, next) {
    try {
        // Safer data parsing that handles both JSON and multipart/form-data
        let data = {};
        try {
            if (req.body.data) {
                data = typeof req.body.data === 'string' ? JSON.parse(req.body.data) : req.body.data;
            } else {
                data = req.body;
            }
        } catch (err) {
            return res.status(400).json({ success: false, message: 'Invalid data format' });
        }

        const { companyName, email, phoneCountryCode, phoneNumber, address, state, pincode, region, removeLogo, removeFavicon, platformMode } = data;

        // Ensure string inputs for validation to prevent crashes from non-string values
        const s_companyName = String(companyName || "").trim();
        const s_email = String(email || "").trim();
        const s_phoneNumber = String(phoneNumber || "").trim();
        const s_address = String(address || "").trim();
        const s_state = String(state || "").trim();
        const s_pincode = String(pincode || "").trim();
        const shouldRemoveLogo = removeLogo === true || removeLogo === 'true' || removeLogo === 1 || removeLogo === '1';
        const shouldRemoveFavicon = removeFavicon === true || removeFavicon === 'true' || removeFavicon === 1 || removeFavicon === '1';

        // Validation
        if (!s_companyName || s_companyName.length < 2 || s_companyName.length > 50) {
            return res.status(400).json({ success: false, message: 'Company name must be between 2 and 50 characters' });
        }
        if (!s_email || s_email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s_email)) {
            return res.status(400).json({ success: false, message: 'Invalid email address (max 100 characters)' });
        }
        if (!s_phoneNumber || !/^\d{7,15}$/.test(s_phoneNumber)) {
            return res.status(400).json({ success: false, message: 'Invalid phone number (7-15 digits required)' });
        }
        if (s_address && s_address.length > 250) {
            return res.status(400).json({ success: false, message: 'Address is too long (max 250 characters)' });
        }
        if (s_state && s_state.length > 50) {
            return res.status(400).json({ success: false, message: 'State name is too long (max 50 characters)' });
        }
        if (s_pincode && !/^\d{4,10}$/.test(s_pincode)) {
            return res.status(400).json({ success: false, message: 'Invalid pincode (4-10 digits required)' });
        }

        let settings = await FoodBusinessSettings.findOne();
        if (!settings) {
            settings = new FoodBusinessSettings();
        }

        if (s_companyName) settings.companyName = s_companyName;
        if (s_email) settings.email = s_email;
        if (phoneCountryCode || s_phoneNumber) {
            settings.phone = {
                countryCode: String(phoneCountryCode || settings.phone?.countryCode || '+91').trim(),
                number: s_phoneNumber || settings.phone?.number || ''
            };
        }
        // Always persist optional text fields (including empty = cleared)
        if (address !== undefined) settings.address = s_address;
        if (state !== undefined) settings.state = s_state;
        if (pincode !== undefined) settings.pincode = s_pincode;
        if (region !== undefined) settings.region = String(region || 'India').trim() || 'India';
        if (platformMode && ['marketplace', 'single_vendor'].includes(platformMode)) {
            settings.platformMode = platformMode;
            setPlatformMode(platformMode);
        }

        const previousLogo = settings.logo?.url;
        const previousFavicon = settings.favicon?.url;

        // Handle file uploads
        if (req.files) {
            if (req.files.logo) {
                const logoResult = await storeImageBuffer(req.files.logo[0].buffer, 'business/logos');
                settings.logo = {
                    url: logoResult.secure_url,
                    publicId: logoResult.public_id
                };
            }
            if (req.files.favicon) {
                const faviconResult = await storeImageBuffer(req.files.favicon[0].buffer, 'business/favicons');
                settings.favicon = {
                    url: faviconResult.secure_url,
                    publicId: faviconResult.public_id
                };
            }
        }

        // Explicit removals (only when no replacement file was uploaded)
        if (shouldRemoveLogo && !(req.files && req.files.logo)) {
            settings.logo = { url: '', publicId: '' };
            settings.markModified('logo');
        }
        if (shouldRemoveFavicon && !(req.files && req.files.favicon)) {
            settings.favicon = { url: '', publicId: '' };
            settings.markModified('favicon');
        }

        await settings.save();
        void releaseStoredAssets(previousLogo, settings.logo?.url);
        void releaseStoredAssets(previousFavicon, settings.favicon?.url);
        const responseData = {
            ...settings.toObject(),
            platformMode: getPlatformMode(),
            defaultRestaurantId: isSingleVendor() ? getDefaultRestaurantId() : null,
            appThemes: normalizeAppThemes(settings.appThemes),
        };
        return sendResponse(res, 200, 'Business settings updated successfully', responseData);
    } catch (error) {
        next(error);
    }
}

/**
 * Dedicated endpoint to update platform mode (marketplace <-> single_vendor)
 * PATCH /api/v1/food/admin/business-settings/platform-mode
 */
export async function updatePlatformModeController(req, res, next) {
    try {
        const { platformMode } = req.body;
        if (!platformMode || !['marketplace', 'single_vendor'].includes(platformMode)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid platform mode. Allowed values: "marketplace", "single_vendor"'
            });
        }

        let settings = await FoodBusinessSettings.findOne();
        if (!settings) {
            settings = new FoodBusinessSettings({
                companyName: 'Ariston Cafe',
                email: 'admin@appzeto.com'
            });
        }
        settings.platformMode = platformMode;
        await settings.save();
        setPlatformMode(platformMode);

        return sendResponse(res, 200, `Platform mode switched to ${platformMode}`, {
            platformMode,
            defaultRestaurantId: isSingleVendor() ? getDefaultRestaurantId() : null
        });
    } catch (error) {
        next(error);
    }
}

/**
 * Get User & Rider app themes
 * GET /api/v1/food/admin/business-settings/themes
 */
export async function getAppThemesController(req, res, next) {
    try {
        let settings = await FoodBusinessSettings.findOne().select('appThemes').lean();
        if (!settings) {
            const created = await FoodBusinessSettings.create({
                companyName: 'Ariston Cafe',
                email: 'admin@appzeto.com'
            });
            settings = created.toObject();
        }
        return sendResponse(res, 200, 'App themes fetched successfully', {
            appThemes: normalizeAppThemes(settings.appThemes)
        });
    } catch (error) {
        next(error);
    }
}

/**
 * Update User and/or Rider app themes
 * PATCH /api/v1/food/admin/business-settings/themes
 */
export async function updateAppThemesController(req, res, next) {
    try {
        const body = req.body ?? {};
        const payload = body.appThemes && typeof body.appThemes === 'object' ? body.appThemes : body;

        if (!payload?.user && !payload?.rider) {
            return res.status(400).json({
                success: false,
                message: 'Provide at least one theme configuration (user or rider)'
            });
        }

        const validationError = validateAppThemePatch(payload);
        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        let settings = await FoodBusinessSettings.findOne();
        if (!settings) {
            settings = new FoodBusinessSettings({
                companyName: 'Ariston Cafe',
                email: 'admin@appzeto.com'
            });
        }

        const existing = normalizeAppThemes(settings.appThemes);
        const merged = normalizeAppThemes({
            user: payload.user ? { ...existing.user, ...payload.user } : existing.user,
            rider: payload.rider ? { ...existing.rider, ...payload.rider } : existing.rider,
        });

        settings.appThemes = merged;
        settings.markModified('appThemes');
        await settings.save();

        return sendResponse(res, 200, 'App themes updated successfully', {
            appThemes: normalizeAppThemes(settings.appThemes),
            settings: {
                ...settings.toObject(),
                platformMode: getPlatformMode(),
                defaultRestaurantId: isSingleVendor() ? getDefaultRestaurantId() : null,
                appThemes: normalizeAppThemes(settings.appThemes),
            }
        });
    } catch (error) {
        next(error);
    }
}
