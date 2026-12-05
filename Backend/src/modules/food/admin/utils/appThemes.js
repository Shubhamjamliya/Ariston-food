const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const ALLOWED_MODES = new Set(['system', 'light', 'dark']);

export const DEFAULT_USER_THEME = Object.freeze({
    presetId: 'crimson_classic',
    primary: '#D91F3A',
    primaryDark: '#991B1B',
    accent: '#DC2626',
    accentLight: '#FF4D4D',
    softBg: '#FFF5F5',
    defaultMode: 'system',
    allowModeSwitch: true,
});

export const DEFAULT_RIDER_THEME = Object.freeze({
    presetId: 'ariston_navy',
    primary: '#15498B',
    primaryStrong: '#000000',
    primarySoft: '#E7EFFA',
    bg: '#EEF3FB',
    pageFrom: '#F7FAFF',
    pageTo: '#EDF2FB',
});

export function normalizeHexColor(value, fallback) {
    const raw = String(value || '').trim();
    if (!HEX_COLOR_REGEX.test(raw)) return fallback;
    if (raw.length === 4) {
        const [, r, g, b] = raw;
        return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
    }
    return raw.toUpperCase();
}

export function isValidHexColor(value) {
    return HEX_COLOR_REGEX.test(String(value || '').trim());
}

export function normalizeAppThemes(input = {}) {
    const rawUser = input?.user || {};
    const rawRider = input?.rider || {};

    const mode = String(rawUser.defaultMode || DEFAULT_USER_THEME.defaultMode).trim().toLowerCase();

    return {
        user: {
            presetId: String(rawUser.presetId || DEFAULT_USER_THEME.presetId).trim() || DEFAULT_USER_THEME.presetId,
            primary: normalizeHexColor(rawUser.primary, DEFAULT_USER_THEME.primary),
            primaryDark: normalizeHexColor(rawUser.primaryDark, DEFAULT_USER_THEME.primaryDark),
            accent: normalizeHexColor(rawUser.accent, DEFAULT_USER_THEME.accent),
            accentLight: normalizeHexColor(rawUser.accentLight, DEFAULT_USER_THEME.accentLight),
            softBg: normalizeHexColor(rawUser.softBg, DEFAULT_USER_THEME.softBg),
            defaultMode: ALLOWED_MODES.has(mode) ? mode : DEFAULT_USER_THEME.defaultMode,
            allowModeSwitch:
                typeof rawUser.allowModeSwitch === 'boolean'
                    ? rawUser.allowModeSwitch
                    : DEFAULT_USER_THEME.allowModeSwitch,
        },
        rider: {
            presetId: String(rawRider.presetId || DEFAULT_RIDER_THEME.presetId).trim() || DEFAULT_RIDER_THEME.presetId,
            primary: normalizeHexColor(rawRider.primary, DEFAULT_RIDER_THEME.primary),
            primaryStrong: normalizeHexColor(rawRider.primaryStrong, DEFAULT_RIDER_THEME.primaryStrong),
            primarySoft: normalizeHexColor(rawRider.primarySoft, DEFAULT_RIDER_THEME.primarySoft),
            bg: normalizeHexColor(rawRider.bg, DEFAULT_RIDER_THEME.bg),
            pageFrom: normalizeHexColor(rawRider.pageFrom, DEFAULT_RIDER_THEME.pageFrom),
            pageTo: normalizeHexColor(rawRider.pageTo, DEFAULT_RIDER_THEME.pageTo),
        },
    };
}

export function validateAppThemePatch(payload = {}) {
    const colorKeysByScope = {
        user: ['primary', 'primaryDark', 'accent', 'accentLight', 'softBg'],
        rider: ['primary', 'primaryStrong', 'primarySoft', 'bg', 'pageFrom', 'pageTo'],
    };

    for (const scope of ['user', 'rider']) {
        const branch = payload?.[scope];
        if (!branch) continue;
        if (typeof branch !== 'object' || Array.isArray(branch)) {
            return `${scope} theme payload must be an object`;
        }
        for (const key of colorKeysByScope[scope]) {
            if (branch[key] !== undefined && !isValidHexColor(branch[key])) {
                return `Invalid hex color for ${scope}.${key}. Expected #RRGGBB format.`;
            }
        }
        if (scope === 'user' && branch.defaultMode !== undefined) {
            const m = String(branch.defaultMode).trim().toLowerCase();
            if (!ALLOWED_MODES.has(m)) {
                return 'Invalid user.defaultMode. Allowed values: system, light, dark';
            }
        }
    }
    return null;
}
