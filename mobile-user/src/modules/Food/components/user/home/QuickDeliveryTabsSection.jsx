import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  ArrowRight,
  Check,
  Clock,
  Heart,
  Loader2,
  RotateCcw,
  ShoppingBag,
  Star,
} from "lucide-react-native";
import { useNavigate } from "@/lib/router";
import { toast } from "@/lib/toast";
import { Text } from "@/native/ui";
import { Spin } from "@/shared/components/Loader";
import { alpha, colors, radius, shadow, sp, useTheme } from "@/theme";
import { useCart } from "@food/context/CartContext";
import { useProfile } from "@food/context/ProfileContext";
import { usePlatformMode } from "@food/hooks/usePlatformMode";
import { orderAPI, restaurantAPI } from "@food/api";
import OptimizedImage from "@food/components/OptimizedImage";
import dishFallbackImage from "@food/assets/placeholders/dish_fallback.webp";

export const parseTimeRange = (rawTime) => {
  if (rawTime === null || rawTime === undefined) return null;
  const str = String(rawTime).trim();
  if (!str) return null;

  const rangeMatch = str.match(/(\d+)\s*(?:-|–|—|to)\s*(\d+)/i);
  if (rangeMatch) {
    const min = parseInt(rangeMatch[1], 10);
    const max = parseInt(rangeMatch[2], 10);
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return { min: Math.min(min, max), max: Math.max(min, max), isRange: true };
    }
  }

  const singleMatch = str.match(/(\d+)/);
  if (singleMatch) {
    const val = parseInt(singleMatch[1], 10);
    if (Number.isFinite(val)) {
      return { min: val, max: val, isRange: false };
    }
  }

  return null;
};

export const isFoodIn15Minutes = (rawTime) => {
  const parsed = parseTimeRange(rawTime);
  if (!parsed) return false;
  return parsed.max <= 15;
};

const isUserAuthenticated = () => {
  try {
    const authCustomer = localStorage.getItem("auth_customer");
    if (authCustomer) return true;
    return Boolean(
      localStorage.getItem("user_accessToken") ||
        localStorage.getItem("accessToken") ||
        localStorage.getItem("user_authenticated") === "true"
    );
  } catch {
    return false;
  }
};

const EMPTY_LIST = [];

export default function QuickDeliveryTabsSection({
  restaurant = null,
  restaurants = EMPTY_LIST,
  onItemClick = null,
  style = null,
}) {
  const t = useTheme();
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { addDishFavorite, removeDishFavorite, isDishFavorite } = useProfile();
  const { isSingleVendor, defaultRestaurantId } = usePlatformMode();

  const [activeTab, setActiveTab] = useState("reorder");
  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [fetchedMenuItems, setFetchedMenuItems] = useState([]);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [addedItems, setAddedItems] = useState({});
  const scrollRef = useRef(null);

  useEffect(() => {
    if (isSingleVendor && activeTab !== "reorder") {
      setActiveTab("reorder");
    }
  }, [isSingleVendor, activeTab]);

  const isAuth = isUserAuthenticated();

  // 1. Fetch real orders from orderAPI
  useEffect(() => {
    let isMounted = true;
    if (!isAuth) {
      setOrders((prev) => (prev.length === 0 ? prev : []));
      setLoadingOrders(false);
      return undefined;
    }

    const FETCH_LIMIT = 100;

    const fetchAllOrders = async () => {
      try {
        setLoadingOrders(true);
        const firstResponse = await orderAPI.getOrders({ limit: FETCH_LIMIT, page: 1 });

        let firstPageOrders = [];
        let totalPages = 1;

        if (firstResponse?.data?.success && firstResponse?.data?.data?.orders) {
          firstPageOrders = firstResponse.data.data.orders || [];
          totalPages = firstResponse.data.data?.pagination?.pages || 1;
        } else if (firstResponse?.data?.orders) {
          firstPageOrders = firstResponse.data.orders || [];
          totalPages = firstResponse.data?.pagination?.pages || 1;
        } else if (firstResponse?.data?.data && Array.isArray(firstResponse.data.data)) {
          firstPageOrders = firstResponse.data.data || [];
        }

        const allOrders = [...firstPageOrders];

        if (totalPages > 1) {
          const pagePromises = [];
          for (let p = 2; p <= Math.min(totalPages, 3); p += 1) {
            pagePromises.push(orderAPI.getOrders({ limit: FETCH_LIMIT, page: p }));
          }
          const pageResponses = await Promise.all(pagePromises);
          pageResponses.forEach((resp) => {
            const list =
              resp?.data?.data?.orders ||
              resp?.data?.orders ||
              (Array.isArray(resp?.data?.data) ? resp.data.data : []);
            if (Array.isArray(list)) allOrders.push(...list);
          });
        }

        if (!isMounted) return;

        const transformedOrders = allOrders.map((order) => {
          const createdAt = order.createdAt ? new Date(order.createdAt) : new Date();
          const backendStatus = order.orderStatus || order.status;
          const isCancelled =
            backendStatus === "cancelled" ||
            backendStatus === "cancelled_by_user" ||
            backendStatus === "cancelled_by_restaurant" ||
            backendStatus === "cancelled_by_admin";
          const restaurantRating = order.ratings?.restaurant?.rating || null;

          return {
            id: order._id?.toString() || order.orderId || `ORD-${order._id}`,
            mongoId: order._id,
            orderId: order.orderId || order._id?.toString(),
            status: backendStatus,
            isCancelled,
            createdAt: createdAt.toISOString(),
            items: (order.items || []).map((item) => ({
              itemId: item.itemId || item._id || item.id,
              name: item.name || item.foodName || "Item",
              variantName: item.variantName || "",
              quantity: item.quantity || 1,
              price: Number(item.price) || 0,
              image: item.image || null,
              description: item.description || null,
              isVeg:
                item.isVeg === true ||
                item.foodType === "Veg" ||
                item.category === "veg" ||
                item.type === "veg",
              _id: item._id || item.id,
              id: item.id || item._id,
              isBogoFree: item.isBogoFree || false,
            })),
            pricing: order.pricing || {},
            restaurant:
              order.restaurantId?.restaurantName ||
              order.restaurantId?.name ||
              order.restaurantName ||
              (isSingleVendor ? "Ariston Cafe" : "Restaurant"),
            restaurantId:
              order.restaurantId?._id ||
              order.restaurantId ||
              (isSingleVendor ? defaultRestaurantId : null),
            restaurantSlug: order.restaurantId?.slug || null,
            restaurantImage:
              order.restaurantId?.profileImage?.url ||
              order.restaurantId?.profileImage ||
              null,
            restaurantRating,
            rating: restaurantRating || null,
            estimatedDeliveryTime: order.estimatedDeliveryTime || 30,
          };
        });

        transformedOrders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        setOrders(transformedOrders);
      } catch {
        if (isMounted) setOrders([]);
      } finally {
        if (isMounted) setLoadingOrders(false);
      }
    };

    fetchAllOrders();
    return () => {
      isMounted = false;
    };
  }, [isAuth, isSingleVendor, defaultRestaurantId]);

  const hasPropMenuSections =
    Array.isArray(restaurant?.menuSections) && restaurant.menuSections.length > 0;
  const fallbackRestaurantId =
    restaurant?._id ||
    restaurant?.id ||
    (isSingleVendor ? defaultRestaurantId : restaurants[0]?._id || restaurants[0]?.id) ||
    "";
  const fallbackRestaurantName = restaurant?.name || "Ariston Cafe";

  // 2. Fetch real menu items when not passed in props (for FOOD IN 15 MINS in marketplace mode)
  useEffect(() => {
    let isMounted = true;
    if (isSingleVendor) {
      setFetchedMenuItems((prev) => (prev.length === 0 ? prev : []));
      setLoadingMenu(false);
      return undefined;
    }
    if (hasPropMenuSections || !fallbackRestaurantId) return undefined;

    const fetchMenu = async () => {
      try {
        setLoadingMenu(true);
        const res = await restaurantAPI.getMenuByRestaurantId(fallbackRestaurantId);
        const menuData = res?.data?.data?.menu || res?.data?.menu || res?.data?.data;
        const sections = menuData?.sections || menuData?.menuSections || [];

        if (Array.isArray(sections) && sections.length > 0 && isMounted) {
          const extracted = [];
          sections.forEach((sec) => {
            const secName = sec.name || sec.title || "Menu";
            (sec.items || []).forEach((item) => {
              extracted.push({
                ...item,
                category: secName,
                restaurantId: fallbackRestaurantId,
                restaurant: fallbackRestaurantName,
              });
            });
            (sec.subsections || []).forEach((sub) => {
              const subName = sub.name || secName;
              (sub.items || []).forEach((item) => {
                extracted.push({
                  ...item,
                  category: subName,
                  restaurantId: fallbackRestaurantId,
                  restaurant: fallbackRestaurantName,
                });
              });
            });
          });
          setFetchedMenuItems(extracted);
        }
      } catch {
        if (isMounted) setFetchedMenuItems([]);
      } finally {
        if (isMounted) setLoadingMenu(false);
      }
    };

    fetchMenu();
    return () => {
      isMounted = false;
    };
  }, [hasPropMenuSections, fallbackRestaurantId, fallbackRestaurantName, isSingleVendor]);

  const propMenuItems = useMemo(() => {
    if (!restaurant?.menuSections || !Array.isArray(restaurant.menuSections)) return [];
    const list = [];
    restaurant.menuSections.forEach((section) => {
      const secName = section.title || section.name || "Special";
      (section.items || []).forEach((item) => {
        list.push({
          ...item,
          category: secName,
          restaurantId: restaurant._id || restaurant.id,
          restaurant: restaurant.name || "Ariston Cafe",
        });
      });
      (section.subsections || []).forEach((sub) => {
        const subName = sub.name || secName;
        (sub.items || []).forEach((item) => {
          list.push({
            ...item,
            category: subName,
            restaurantId: restaurant._id || restaurant.id,
            restaurant: restaurant.name || "Ariston Cafe",
          });
        });
      });
    });
    return list;
  }, [restaurant]);

  const allAvailableMenuItems = useMemo(
    () => (propMenuItems.length > 0 ? propMenuItems : fetchedMenuItems),
    [propMenuItems, fetchedMenuItems]
  );

  const reorderItemsList = useMemo(() => {
    if (!orders || orders.length === 0) return [];
    const menuImageByKey = new Map();
    (allAvailableMenuItems || []).forEach((m) => {
      const mImg = m?.image || m?.imageUrl || (Array.isArray(m?.images) ? m.images[0] : "") || "";
      if (!mImg) return;
      const mId = String(m?.id || m?._id || "").trim();
      const mName = String(m?.name || "").trim().toLowerCase();
      if (mId && !menuImageByKey.has(mId)) menuImageByKey.set(mId, mImg);
      if (mName && !menuImageByKey.has(mName)) menuImageByKey.set(mName, mImg);
    });

    const itemsList = [];
    const seenNames = new Set();

    orders.forEach((order) => {
      if (order.isCancelled) return;
      (order.items || []).forEach((item, index) => {
        const itemId = item.itemId || item._id || item.id;
        if (!itemId || item.isBogoFree) return;

        const nameKey = String(item.name || "").trim().toLowerCase();
        if (!nameKey || seenNames.has(nameKey)) return;
        seenNames.add(nameKey);

        const discountPercentage = order.pricing?.discountPercentage || null;
        const discountAmount = order.pricing?.discount || 0;
        const offerBadge =
          discountPercentage && discountPercentage > 0
            ? `${discountPercentage}% OFF`
            : discountAmount > 0
              ? `₹${Math.round(discountAmount)} OFF`
              : null;

        const liveMenuImg = menuImageByKey.get(String(itemId)) || menuImageByKey.get(nameKey) || "";

        itemsList.push({
          id: itemId,
          itemId,
          name: item.name || "Item",
          variantName: item.variantName || "",
          price: Number(item.price) || 0,
          image: liveMenuImg || item.image || order.restaurantImage || dishFallbackImage,
          isVeg: item.isVeg !== false,
          description: item.description || "",
          restaurant: order.restaurant || (isSingleVendor ? "Ariston Cafe" : "Restaurant"),
          restaurantId: order.restaurantId || (isSingleVendor ? defaultRestaurantId : null),
          restaurantSlug: order.restaurantSlug,
          category: item.variantName || order.restaurant || "Past Order",
          rating: order.restaurantRating || order.rating || null,
          deliveryTime: order.estimatedDeliveryTime ? `${order.estimatedDeliveryTime} mins` : "15-20 mins",
          offer: offerBadge,
          orderRef: order,
          reorderIndex: index,
        });
      });
    });

    return itemsList;
  }, [orders, allAvailableMenuItems, isSingleVendor, defaultRestaurantId]);

  const foodIn15ItemsList = useMemo(() => {
    if (!allAvailableMenuItems || allAvailableMenuItems.length === 0) return [];
    const qualifyingItems = [];

    allAvailableMenuItems.forEach((item) => {
      if (item.isAvailable === false) return;
      const rawTime = item.preparationTime || item.prepTime || item.deliveryTime;
      const timeRange = parseTimeRange(rawTime);
      if (!timeRange || timeRange.max > 15) return;

      const itemId = String(item.id || item._id);
      const prepText = item.preparationTime
        ? `${item.preparationTime}${typeof item.preparationTime === "number" ? " mins" : ""}`
        : timeRange.isRange
          ? `${timeRange.min}-${timeRange.max} mins`
          : `${timeRange.max} mins`;

      const discountPercentage = item.discountPercentage || item.discount || 0;
      const offerBadge = discountPercentage > 0 ? `${discountPercentage}% OFF` : null;

      qualifyingItems.push({
        id: itemId,
        itemId,
        name: item.name,
        category: item.categoryName || item.category || "Quick Bites",
        price: Number(item.price || item.basePrice || 0),
        rating: item.rating ? Number(item.rating).toFixed(1) : null,
        deliveryTime: prepText,
        preparationTime: timeRange.max,
        timeRange,
        offer: offerBadge,
        image: item.image || item.imageUrl || dishFallbackImage,
        isVeg: item.foodType === "Veg" || item.isVeg === true,
        restaurantId: item.restaurantId || (isSingleVendor ? defaultRestaurantId : restaurant?._id),
        restaurant: item.restaurant || (isSingleVendor ? "Ariston Cafe" : "Restaurant"),
      });
    });

    return qualifyingItems;
  }, [allAvailableMenuItems, isSingleVendor, defaultRestaurantId, restaurant]);

  const handleAddToCart = async (item) => {
    const itemIdStr = String(item.itemId || item.id || "");
    const nameKey = String(item.name || "").trim().toLowerCase();
    if (!loadingMenu && Array.isArray(allAvailableMenuItems) && allAvailableMenuItems.length > 0) {
      const liveMatch = allAvailableMenuItems.find(
        (m) =>
          String(m?.id || m?._id || "") === itemIdStr ||
          (nameKey && String(m?.name || "").trim().toLowerCase() === nameKey),
      );
      if (!liveMatch || liveMatch.isAvailable === false) {
        toast.error(`${item.name || "This item"} has been removed or is unavailable from the restaurant.`);
        return;
      }
    }

    const targetItem = {
      id: item.itemId || item.id,
      name: item.name,
      price: Number(item.price) || 0,
      image: item.image || "",
      restaurant: item.restaurant || (isSingleVendor ? "Ariston Cafe" : "Restaurant"),
      restaurantId: item.restaurantId || (isSingleVendor ? defaultRestaurantId : undefined),
      description: item.description || "",
      isVeg: item.isVeg !== false,
      quantity: 1,
    };
    const result = await addToCart(targetItem);
    if (result?.ok === false) {
      if (result.code !== "ORDER_TYPE_MISMATCH") {
        toast.error(result.error || `${item.name || "This item"} has been removed or is unavailable from the restaurant.`);
      }
      return;
    }
    setAddedItems((prev) => ({ ...prev, [item.id]: true }));
    toast.success(`Added ${item.name} to cart!`);
    setTimeout(() => {
      setAddedItems((prev) => ({ ...prev, [item.id]: false }));
    }, 1800);
  };

  const handleToggleFavorite = (item) => {
    const dishId = String(item.itemId || item.id || item.name || "");
    const restId = String(item.restaurantId || defaultRestaurantId || "");
    if (!dishId) return;
    if (isDishFavorite(dishId, restId)) {
      removeDishFavorite(dishId, restId);
      toast.success("Dish removed from favorites");
    } else {
      addDishFavorite({
        id: dishId,
        name: item.name,
        description: item.description || "",
        price: Number(item.price) || 0,
        image: item.image || "",
        restaurantId: restId,
        restaurantName: item.restaurant || "",
        restaurantSlug: item.restaurantSlug || "",
        foodType: item.isVeg !== false ? "Veg" : "Non-Veg",
      });
      toast.success("Dish added to favorites");
    }
  };

  const effectiveTab = isSingleVendor ? "reorder" : activeTab;
  const displayItems = effectiveTab === "reorder" ? reorderItemsList : foodIn15ItemsList;
  const isLoading = effectiveTab === "reorder" ? loadingOrders : loadingMenu;

  const pillContainerBg = t.dark ? colors.zinc[800] : colors.gray[100];
  const pillContainerBorder = t.dark ? colors.zinc[700] : colors.gray[200];
  const pillActiveBg = t.dark ? colors.zinc[900] : colors.white;
  const emptyBg = t.dark ? alpha(colors.zinc[900], 0.6) : colors.gray[50];
  const emptyBorder = t.dark ? colors.zinc[800] : colors.gray[200];
  const titleColor = t.dark ? colors.white : colors.gray[900];
  const subColor = t.dark ? colors.gray[400] : colors.gray[500];

  return (
    <View style={[styles.section, style]}>
      {/* Capsule Header */}
      <View style={styles.pillWrap}>
        <View style={[styles.pillTrack, { backgroundColor: pillContainerBg, borderColor: pillContainerBorder }]}>
          <Pressable
            onPress={() => setActiveTab("reorder")}
            style={[
              styles.pillBtn,
              effectiveTab === "reorder" && { backgroundColor: pillActiveBg, ...shadow.sm },
            ]}
          >
            <Text
              style={[
                styles.pillText,
                {
                  color:
                    effectiveTab === "reorder"
                      ? t.dark
                        ? colors.emerald[400]
                        : colors.emerald[600]
                      : subColor,
                },
              ]}
            >
              REORDER
            </Text>
          </Pressable>
          {!isSingleVendor && (
            <Pressable
              onPress={() => setActiveTab("food15")}
              style={[
                styles.pillBtn,
                effectiveTab === "food15" && { backgroundColor: pillActiveBg, ...shadow.sm },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  {
                    color: effectiveTab === "food15" ? titleColor : subColor,
                  },
                ]}
              >
                FOOD IN 15 MINS
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {isLoading ? (
        <View style={styles.loadingRow}>
          <Spin>
            <Loader2 size={18} color={colors.emerald[600]} />
          </Spin>
          <Text style={[styles.loadingText, { color: subColor }]}>
            {`Loading ${effectiveTab === "reorder" ? "past orders" : "quick food items"}...`}
          </Text>
        </View>
      ) : effectiveTab === "reorder" && !isAuth ? (
        <View style={[styles.emptyCard, { backgroundColor: emptyBg, borderColor: emptyBorder }]}>
          <View style={[styles.emptyIcon, { backgroundColor: t.dark ? alpha(colors.emerald[900], 0.4) : colors.emerald[50] }]}>
            <ShoppingBag size={20} color={colors.emerald[600]} />
          </View>
          <Text style={[styles.emptyTitle, { color: t.dark ? colors.gray[200] : colors.gray[800] }]}>
            Sign in to view past orders
          </Text>
          <Text style={[styles.emptySub, { color: subColor }]}>
            Log in to see your recently ordered dishes and reorder your favorites in a single tap.
          </Text>
          <Pressable
            onPress={() => navigate("/user/auth/login")}
            style={({ pressed }) => [styles.emptyBtn, pressed && { opacity: 0.9 }]}
          >
            <Text style={styles.emptyBtnText}>Sign In</Text>
          </Pressable>
        </View>
      ) : effectiveTab === "reorder" && displayItems.length === 0 ? (
        <View style={[styles.emptyCard, { backgroundColor: emptyBg, borderColor: emptyBorder }]}>
          <View style={[styles.emptyIcon, { backgroundColor: t.dark ? alpha(colors.emerald[900], 0.4) : colors.emerald[50] }]}>
            <RotateCcw size={20} color={colors.emerald[600]} />
          </View>
          <Text style={[styles.emptyTitle, { color: t.dark ? colors.gray[200] : colors.gray[800] }]}>
            No past orders yet
          </Text>
          <Text style={[styles.emptySub, { color: subColor }]}>
            Once you order your favorite dishes, they will appear here so you can reorder them with one tap!
          </Text>
          {!isSingleVendor && (
            <Pressable
              onPress={() => setActiveTab("food15")}
              style={({ pressed }) => [styles.emptyBtn, pressed && { opacity: 0.9 }]}
            >
              <Text style={styles.emptyBtnText}>Explore Food in 15 Mins</Text>
              <ArrowRight size={14} color={colors.white} />
            </Pressable>
          )}
        </View>
      ) : !isSingleVendor && effectiveTab === "food15" && displayItems.length === 0 ? (
        <View style={[styles.emptyCard, { backgroundColor: emptyBg, borderColor: emptyBorder }]}>
          <Clock size={28} color={colors.gray[400]} style={{ marginBottom: 8 }} />
          <Text style={[styles.emptyTitle, { color: t.dark ? colors.gray[200] : colors.gray[800] }]}>
            No dishes under 15 minutes currently available
          </Text>
          <Text style={[styles.emptySub, { color: subColor }]}>
            All our current dishes are freshly prepared to order. Please browse the full menu below!
          </Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={styles.carousel}
        >
          {displayItems.map((item, idx) => {
            const dishId = String(item.itemId || item.id || item.name || "");
            const restId = String(item.restaurantId || defaultRestaurantId || "");
            const isFav = isDishFavorite(dishId, restId);
            const isAdded = Boolean(addedItems[item.id]);

            return (
              <Pressable
                key={`${effectiveTab}-${item.id || idx}`}
                onPress={() => {
                  if (onItemClick) {
                    onItemClick(item);
                  } else if (item.orderRef) {
                    navigate(`/food/user/orders/${item.orderRef.id}/details`);
                  } else if (item.restaurantId) {
                    navigate(`/food/user/restaurants/${item.restaurantSlug || item.restaurantId}`);
                  }
                }}
                style={({ pressed }) => [styles.card, pressed && { opacity: 0.94 }]}
              >
                <View
                  style={[
                    styles.imageFrame,
                    {
                      backgroundColor: t.dark ? colors.zinc[900] : colors.gray[50],
                      borderColor: t.dark ? colors.zinc[800] : colors.gray[100],
                    },
                  ]}
                >
                  <OptimizedImage
                    src={item.image || dishFallbackImage}
                    fallback={dishFallbackImage}
                    style={styles.dishImage}
                    contentFit="cover"
                  />

                  <View
                    style={[
                      styles.vegBox,
                      {
                        backgroundColor: t.dark ? alpha(colors.zinc[900], 0.95) : alpha(colors.white, 0.95),
                        borderColor: item.isVeg ? colors.green[600] : colors.red[600],
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.vegDot,
                        { backgroundColor: item.isVeg ? colors.green[600] : colors.red[600] },
                      ]}
                    />
                  </View>

                  <Pressable
                    onPress={(e) => {
                      e?.stopPropagation?.();
                      handleToggleFavorite(item);
                    }}
                    hitSlop={6}
                    style={({ pressed }) => [styles.heartBtn, pressed && { transform: [{ scale: 0.9 }] }]}
                    accessibilityLabel="Save dish"
                  >
                    <Heart
                      size={14}
                      color={isFav ? colors.rose[500] : colors.white}
                      fill={isFav ? colors.rose[500] : "none"}
                    />
                  </Pressable>

                  {item.offer ? (
                    <LinearGradient
                      colors={["transparent", alpha(colors.black, 0.85)]}
                      style={styles.offerGrad}
                      pointerEvents="none"
                    >
                      <Text style={styles.offerText} numberOfLines={1}>
                        {item.offer}
                      </Text>
                    </LinearGradient>
                  ) : null}
                </View>

                <View style={styles.infoWrap}>
                  <Text style={[styles.dishTitle, { color: titleColor }]} numberOfLines={1}>
                    {item.name}
                  </Text>

                  <View style={styles.metaRow}>
                    {item.rating ? (
                      <View style={styles.ratingPill}>
                        <Star size={10} color={colors.white} fill={colors.white} />
                        <Text style={styles.ratingText}>{item.rating}</Text>
                      </View>
                    ) : null}
                    {item.rating && item.deliveryTime ? (
                      <Text style={{ color: subColor, fontSize: 11 }}>•</Text>
                    ) : null}
                    {item.deliveryTime ? (
                      <Text style={[styles.timeText, { color: subColor }]} numberOfLines={1}>
                        {item.deliveryTime}
                      </Text>
                    ) : null}
                  </View>

                  <Text style={[styles.catText, { marginTop: 4 }]} numberOfLines={1}>
                    {item.category || (isSingleVendor ? "Ariston Cafe" : "Delicious Dish")}
                  </Text>

                  <View style={[styles.bottomRow, { alignItems: "center", marginTop: 6 }]}>
                    <Text style={[styles.priceText, { color: titleColor, marginTop: 0 }]}>
                      {`₹${item.price}`}
                    </Text>

                    <Pressable
                      onPress={(e) => {
                        e?.stopPropagation?.();
                        handleAddToCart(item);
                      }}
                      style={({ pressed }) => [
                        styles.addBtn,
                        isAdded
                          ? styles.addBtnAdded
                          : {
                              borderColor: t.dark ? colors.emerald[500] : colors.emerald[600],
                              backgroundColor: t.dark
                                ? alpha(colors.emerald[900], 0.3)
                                : alpha(colors.emerald[50], 0.7),
                            },
                        pressed && { transform: [{ scale: 0.94 }] },
                      ]}
                    >
                      {isAdded ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                          <Check size={12} color={colors.white} />
                          <Text style={[styles.addBtnText, { color: colors.white }]}>ADDED</Text>
                        </View>
                      ) : (
                        <Text
                          style={[
                            styles.addBtnText,
                            { color: t.dark ? colors.emerald[400] : colors.emerald[600] },
                          ]}
                        >
                          {effectiveTab === "reorder" ? "REORDER" : "ADD"}
                        </Text>
                      )}
                    </Pressable>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { width: "100%", marginVertical: sp(3) },
  pillWrap: { alignItems: "center", justifyContent: "center", marginBottom: sp(3.5), paddingHorizontal: sp(2) },
  pillTrack: { flexDirection: "row", alignItems: "center", padding: 4, borderRadius: radius.full, borderWidth: 1, ...shadow.sm },
  pillBtn: { paddingHorizontal: sp(5), paddingVertical: sp(2), borderRadius: radius.full },
  pillText: { fontSize: 11, fontWeight: "900", letterSpacing: 0.8, textTransform: "uppercase" },
  loadingRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: sp(10), gap: sp(2) },
  loadingText: { fontSize: 12, fontWeight: "500" },
  emptyCard: { marginHorizontal: sp(4), padding: sp(5), borderRadius: radius["2xl"], borderWidth: 1, alignItems: "center", justifyContent: "center" },
  emptyIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", marginBottom: sp(2) },
  emptyTitle: { fontSize: 14, fontWeight: "700", textAlign: "center" },
  emptySub: { fontSize: 12, marginTop: 4, textAlign: "center", maxWidth: 280 },
  emptyBtn: { marginTop: sp(3), paddingHorizontal: sp(5), paddingVertical: 8, borderRadius: radius.full, backgroundColor: colors.emerald[600], flexDirection: "row", alignItems: "center", gap: 6, ...shadow.sm },
  emptyBtnText: { color: colors.white, fontSize: 12, fontWeight: "700" },
  carousel: { paddingHorizontal: sp(4), paddingTop: 4, paddingBottom: 8, gap: sp(3) },
  card: { width: 148 },
  imageFrame: { width: "100%", aspectRatio: 1, borderRadius: radius["2xl"], overflow: "hidden", borderWidth: 1, ...shadow.sm },
  dishImage: { width: "100%", height: "100%" },
  vegBox: { position: "absolute", top: 8, left: 8, width: 16, height: 16, borderRadius: 4, borderWidth: 1, alignItems: "center", justifyContent: "center", padding: 2 },
  vegDot: { width: "100%", height: "100%", borderRadius: 9999 },
  heartBtn: { position: "absolute", top: 8, right: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: alpha(colors.black, 0.35), alignItems: "center", justifyContent: "center" },
  offerGrad: { position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 22, paddingBottom: 8, paddingHorizontal: 8 },
  offerText: { color: colors.white, fontSize: 11, fontWeight: "900", textTransform: "uppercase" },
  infoWrap: { paddingTop: 8, paddingHorizontal: 2 },
  dishTitle: { fontSize: 13, fontWeight: "700" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  ratingPill: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: colors.emerald[600] },
  ratingText: { color: colors.white, fontSize: 10, fontWeight: "900", lineHeight: 12, includeFontPadding: false, textAlignVertical: "center" },
  timeText: { fontSize: 11, fontWeight: "500", flexShrink: 1 },
  bottomRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
  catText: { fontSize: 10, color: colors.gray[400] },
  priceText: { fontSize: 12, fontWeight: "900", marginTop: 2 },
  addBtn: { height: 28, paddingHorizontal: 10, borderRadius: radius.lg, borderWidth: 1, alignItems: "center", justifyContent: "center", ...shadow.xs },
  addBtnAdded: { backgroundColor: colors.emerald[600], borderColor: colors.emerald[600] },
  addBtnText: { fontSize: 10, fontWeight: "900", letterSpacing: 0.6 },
});
