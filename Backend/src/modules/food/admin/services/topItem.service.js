import mongoose from 'mongoose';
import { FoodItem } from '../models/food.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodRestaurantOutletTimings } from '../../restaurant/models/outletTimings.model.js';
import { applyOtherPriceToFoods } from './otherPrice.service.js';
import { buildMenuItemFromFood } from '../../restaurant/services/restaurantMenu.service.js';

/**
 * Public (user app): approved, available food items marked as `isTopItem: true`
 * by Admin, optionally scoped to a restaurantId (single-vendor) or zoneId.
 */
export async function getPublicTopItems({ restaurantId = '', zoneId = '' } = {}) {
    const foodFilter = {
        isTopItem: true,
        approvalStatus: 'approved',
        isAvailable: { $ne: false }
    };

    const rawRestaurantId = String(restaurantId || '').trim();
    if (rawRestaurantId && mongoose.Types.ObjectId.isValid(rawRestaurantId)) {
        foodFilter.restaurantId = rawRestaurantId;
    }

    const foods = await FoodItem.find(foodFilter)
        .select('-oldData -newData')
        .sort({ updatedAt: -1, createdAt: -1 })
        .limit(30)
        .lean();

    if (foods.length === 0) return [];

    const restaurantIds = Array.from(
        new Set(foods.map((f) => String(f.restaurantId)).filter((id) => mongoose.Types.ObjectId.isValid(id)))
    );
    if (restaurantIds.length === 0) return [];

    const restaurantFilter = {
        _id: { $in: restaurantIds },
        status: 'approved'
    };
    const rawZoneId = String(zoneId || '').trim();
    if (!foodFilter.restaurantId && rawZoneId && mongoose.Types.ObjectId.isValid(rawZoneId)) {
        restaurantFilter.zoneId = rawZoneId;
    }

    const restaurants = await FoodRestaurant.find(restaurantFilter)
        .select('restaurantName slug profileImage area city pureVegRestaurant isAcceptingOrders isActive openingTime closingTime openDays zoneId rating totalRatings estimatedDeliveryTime deliveryTime')
        .lean();

    if (restaurants.length === 0) return [];

    const timingDocs = await FoodRestaurantOutletTimings.find({
        restaurantId: { $in: restaurants.map((r) => r._id) }
    }).lean();
    const timingsMap = new Map(timingDocs.map((t) => [String(t.restaurantId), t.timings || []]));
    const restaurantMap = new Map(restaurants.map((r) => [String(r._id), r]));

    const pricedFoods = await applyOtherPriceToFoods(foods);

    return foods
        .map((food, i) => {
            const r = restaurantMap.get(String(food.restaurantId));
            if (!r) return null;
            const item = buildMenuItemFromFood(
                food,
                pricedFoods[i],
                food.categoryName || '',
                food.categoryId ? String(food.categoryId) : null
            );
            return {
                _id: food._id,
                item,
                restaurant: {
                    _id: r._id,
                    name: r.restaurantName,
                    slug: r.slug || '',
                    profileImage: r.profileImage || '',
                    area: r.area || '',
                    city: r.city || '',
                    pureVegRestaurant: r.pureVegRestaurant === true,
                    isAcceptingOrders: r.isAcceptingOrders,
                    isActive: r.isActive,
                    openingTime: r.openingTime,
                    closingTime: r.closingTime,
                    openDays: r.openDays || [],
                    zoneId: r.zoneId || null,
                    rating: Number(r.rating) || 0,
                    totalRatings: Number(r.totalRatings) || 0,
                    deliveryTime: r.deliveryTime || r.estimatedDeliveryTime || '',
                    outletTimings: { timings: timingsMap.get(String(r._id)) || [] }
                }
            };
        })
        .filter(Boolean);
}
