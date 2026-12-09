/**
 * Data for the full-screen "new order" overlay of the restaurant and delivery apps.
 *
 * The apps show the overlay themselves (even when closed), so the push has to be a silent data message:
 * a push with a notification block is shown by Android itself and never reaches the app's code.
 *
 * OFF until ORDER_OVERLAY_PUSH=true is set in Backend/.env: switch it on only once the new restaurant and delivery apps are
 * installed, because an older app cannot show a silent push and would miss the order completely.
 */
export const overlayPushEnabled = () => String(process.env.ORDER_OVERLAY_PUSH ?? 'false').trim().toLowerCase() === 'true';

const text = (value) => String(value ?? '').trim();
const rupees = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? `₹${Number.isInteger(n) ? n : n.toFixed(2)}` : '';
};

const toRad = (deg) => (deg * Math.PI) / 180;
const distanceKm = (a, b) => {
    const lat1 = Number(a?.lat), lng1 = Number(a?.lng), lat2 = Number(b?.lat), lng2 = Number(b?.lng);
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
    const h = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(h));
};

/** `payload` is what buildDeliverySocketPayload() gives for the same order. */
export function riderAlertData(payload = {}, { timeoutSeconds = 60 } = {}) {
    const rest = payload.restaurantLocation || {};
    const coords = payload.deliveryAddress?.location?.coordinates;
    const drop = Array.isArray(coords) && coords.length >= 2 ? { lat: coords[1], lng: coords[0] } : null;
    const km = distanceKm({ lat: rest.latitude, lng: rest.longitude }, drop);
    const method = text(payload.paymentMethod).toLowerCase();
    return {
        alertRole: 'delivery',
        alertTitle: 'NEW FOOD DELIVERY',
        alertAmount: rupees(payload.earnings || payload.riderEarning),
        alertAmountLabel: 'Your earning',
        alertDistance: km == null ? '' : `${km.toFixed(1)} km drop`,
        alertBadge: method === 'cash' || method === 'cod' ? 'Collect cash' : '',
        alertPickupName: text(payload.restaurantName),
        alertPickupAddress: text(payload.restaurantAddress),
        alertDropAddress: text(payload.customerAddress),
        alertExpiresAt: String(Date.now() + timeoutSeconds * 1000),
        alertTimeoutSeconds: String(timeoutSeconds),
    };
}

/** `payload` is what toRestaurantFacingOrder() gives; timeoutSeconds 0 means the restaurant has no time limit. */
export function restaurantAlertData(payload = {}, { timeoutSeconds = 0 } = {}) {
    const items = Array.isArray(payload.items) ? payload.items : [];
    const lines = items.slice(0, 2).map((i) => `${Number(i?.quantity) || 1} x ${text(i?.name)}`);
    if (items.length > 2) lines.push(`+${items.length - 2} more`);
    const type = text(payload.orderType).toLowerCase();
    const created = new Date(payload.createdAt).getTime();
    const start = Number.isFinite(created) ? created : Date.now();
    return {
        alertRole: 'restaurant',
        alertTitle: type === 'takeaway' ? 'NEW TAKEAWAY ORDER' : type === 'dining' ? 'NEW DINING ORDER' : 'NEW FOOD ORDER',
        alertAmount: rupees(payload.total ?? payload.pricing?.total),
        alertSubtitle: [`#${text(payload.orderId || payload.order_id)}`, `${items.length} item${items.length === 1 ? '' : 's'}`, text(payload.customerName)]
            .filter((v) => v && v !== '#')
            .join('  ·  '),
        alertItems: lines.join(', '),
        alertExpiresAt: timeoutSeconds > 0 ? String(start + timeoutSeconds * 1000) : '0',
        alertTimeoutSeconds: String(timeoutSeconds),
    };
}
