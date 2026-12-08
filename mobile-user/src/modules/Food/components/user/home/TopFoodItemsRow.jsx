import React, { useEffect, useMemo, useState } from "react"
import { Pressable, ScrollView, View } from "react-native"
import { useNavigate } from "@/lib/router"
import { Heart, Minus, Plus, Star } from "lucide-react-native"
import { toast } from "@/lib/toast"
import { AppImage, Skeleton, Text } from "@/native/ui"
import { alpha, colors, makeStyles, shadow, useTheme } from "@/theme"
import { publicGetOnce } from "@food/api"
import { useCart } from "@food/context/CartContext"
import { useProfile } from "@food/context/ProfileContext"
import { usePlatformMode } from "@food/hooks/usePlatformMode"
import { isModuleAuthenticated } from "@food/utils/auth"
import { getRestaurantAvailabilityStatus } from "@food/utils/restaurantAvailability"
import { isVegMenuItem } from "@food/utils/vegMode"
import { buildCartLineId, getDefaultFoodVariant } from "@food/utils/foodVariants"
import dishFallbackImage from "@food/assets/placeholders/dish_fallback.webp"

const isManuallyOffline = (availability) =>
  availability?.reason === "inactive" || availability?.reason === "not-accepting-orders"

const availabilityRank = (availability) =>
  availability?.isOpen ? 0 : isManuallyOffline(availability) ? 2 : 1

const toCartItem = (item, restaurant) => {
  const variant = getDefaultFoodVariant(item)
  const lineItemId = buildCartLineId(item.id || item._id, variant?.id || "")
  return {
    id: lineItemId,
    lineItemId,
    itemId: item.id || item._id,
    name: item.name,
    price: variant?.price ?? item.price,
    basePrice: variant?.basePrice ?? item.basePrice ?? variant?.price ?? item.price,
    markupAmount: variant?.markupAmount ?? item.markupAmount ?? 0,
    variantId: variant?.id || "",
    variantName: variant?.name || "",
    variantPrice: variant?.price ?? item.price,
    image: item.image,
    restaurant: restaurant.name,
    restaurantId: restaurant._id,
    restaurantZoneId: restaurant.zoneId ? String(restaurant.zoneId) : "",
    description: item.description,
    isVeg: isVegMenuItem(item),
    foodType: item.foodType,
    preparationTime: item.preparationTime,
    pricingScope: variant?.pricingScope ?? item.pricingScope ?? null,
    appliedPricingType: variant?.appliedPricingType ?? item.appliedPricingType ?? null,
    appliedPricingValue: variant?.appliedPricingValue ?? item.appliedPricingValue ?? null,
  }
}

function TopItemAddButton({ item, restaurant, isOutOfService = false, disabled = false }) {
  const { addToCart, updateQuantity, getCartItem } = useCart()
  const s = useStyles()
  const t = useTheme()
  const accentColor = t.user?.accent || colors.emerald[500]
  const cartItem = toCartItem(item, restaurant)
  const quantity = getCartItem(cartItem.id)?.quantity || 0

  const sourceFromEvent = (event) => {
    const x = event?.nativeEvent?.pageX
    const y = event?.nativeEvent?.pageY
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    return { viewportX: x, viewportY: y, scrollX: 0, scrollY: 0, itemId: cartItem.id }
  }

  const canOrder = () => {
    if (!isModuleAuthenticated("user")) {
      window.dispatchEvent(new CustomEvent("show-login-required"))
      return false
    }
    if (isOutOfService) {
      toast.error("You are outside the service zone. Please select a location within the service area.")
      return false
    }
    const availability = getRestaurantAvailabilityStatus(restaurant)
    if (!availability.isOpen) {
      if (!isManuallyOffline(availability) && availability.openingTime) {
        toast.error(`${restaurant.name} is closed right now. Opens at ${availability.openingTime}.`)
      } else {
        toast.error(`${restaurant.name} is currently offline. Please try again later.`)
      }
      return false
    }
    return true
  }

  const handleAdd = (event) => {
    event?.stopPropagation?.()
    if (!canOrder()) return
    const source = sourceFromEvent(event)
    if (quantity > 0) {
      updateQuantity(cartItem.id, quantity + 1, source, { id: cartItem.id, name: item.name, imageUrl: item.image })
      return
    }
    const result = addToCart(cartItem, source)
    if (result?.ok === false && result?.error) {
      toast.error(result.error)
    }
  }

  const handleDecrement = (event) => {
    event?.stopPropagation?.()
    if (quantity <= 0) return
    updateQuantity(cartItem.id, quantity - 1, sourceFromEvent(event))
  }

  if (quantity > 0) {
    return (
      <View style={[s.qtyWrap, { backgroundColor: accentColor }]}>
        <Pressable onPress={handleDecrement} style={s.qtyBtn} accessibilityLabel={`Remove one ${item.name}`}>
          <Minus size={12} color={colors.white} />
        </Pressable>
        <Text style={s.qtyText}>{quantity}</Text>
        <Pressable onPress={handleAdd} style={s.qtyBtn} accessibilityLabel={`Add one more ${item.name}`}>
          <Plus size={12} color={colors.white} />
        </Pressable>
      </View>
    )
  }

  return (
    <Pressable
      onPress={handleAdd}
      disabled={disabled}
      style={[
        s.addBtn,
        {
          borderColor: accentColor,
          backgroundColor: t.user?.softBg || alpha(accentColor, 0.1),
        },
        disabled && s.disabledBtn,
      ]}
    >
      <Text style={[s.addBtnText, { color: accentColor }]}>ADD +</Text>
    </Pressable>
  )
}

export default function TopFoodItemsRow({
  restaurant = null,
  zoneId = "",
  zoneLoading = false,
  isOutOfService = false,
  vegMode = false,
}) {
  const navigate = useNavigate()
  const s = useStyles()
  const t = useTheme()
  const { isSingleVendor, defaultRestaurantId } = usePlatformMode()
  const { addDishFavorite, removeDishFavorite, isDishFavorite } = useProfile()
  const [topItems, setTopItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [availabilityTick, setAvailabilityTick] = useState(Date.now())

  const accentColor = t.user?.accent || colors.emerald[500]

  const scopedRestaurantId = useMemo(() => {
    if (!isSingleVendor) return ""
    return String(restaurant?.mongoId || restaurant?._id || defaultRestaurantId || "").trim()
  }, [isSingleVendor, restaurant, defaultRestaurantId])

  useEffect(() => {
    if (!isSingleVendor && zoneLoading) return undefined
    let cancelled = false
    const params = {}
    if (scopedRestaurantId) {
      params.restaurantId = scopedRestaurantId
    } else if (zoneId) {
      params.zoneId = zoneId
    }

    setLoading(true)
    publicGetOnce("/food/top-items/public", Object.keys(params).length ? { params } : {})
      .then((res) => {
        if (!cancelled) {
          setTopItems(res?.data?.data?.topItems || [])
        }
      })
      .catch(() => {
        if (!cancelled) setTopItems([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [scopedRestaurantId, zoneId, zoneLoading, isSingleVendor])

  useEffect(() => {
    const timer = setInterval(() => setAvailabilityTick(Date.now()), 60 * 1000)
    return () => clearInterval(timer)
  }, [])

  const visibleItems = useMemo(() => {
    const now = new Date(availabilityTick)
    return (topItems || [])
      .filter(({ item }) => item && (!vegMode || isVegMenuItem(item)))
      .map((entry, order) => ({
        ...entry,
        order,
        availability: getRestaurantAvailabilityStatus(entry.restaurant, now),
      }))
      .sort((a, b) => (availabilityRank(a.availability) - availabilityRank(b.availability)) || (a.order - b.order))
  }, [topItems, vegMode, availabilityTick])

  if (!loading && visibleItems.length === 0) return null

  return (
    <View style={s.section}>
      <View style={s.headingWrap}>
        <View
          style={[
            s.headingPill,
            {
              backgroundColor: t.user?.softBg || alpha(accentColor, 0.12),
              borderColor: accentColor,
            },
          ]}
        >
          <Star size={12} color={accentColor} fill={accentColor} />
          <Text style={[s.headingText, { color: accentColor }]}>TOP FOOD ITEMS</Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.listContent}
      >
        {loading && visibleItems.length === 0 && [0, 1, 2].map((idx) => (
          <View key={`top-skeleton-${idx}`} style={s.card}>
            <Skeleton style={s.imageBox} />
            <View style={s.cardBody}>
              <Skeleton style={s.skelTitle} />
              <Skeleton style={s.skelSub} />
              <View style={s.bottomRow}>
                <Skeleton style={s.skelPrice} />
                <Skeleton style={s.skelBtn} />
              </View>
            </View>
          </View>
        ))}

        {visibleItems.map(({ _id, item, restaurant: itemRestaurant, availability }) => {
          const isVeg = isVegMenuItem(item)
          const unavailable = isOutOfService || !availability.isOpen
          const isOffline = isManuallyOffline(availability)
          const displayPrice = Math.round(Number(item.price) || 0)
          const dishId = String(item.id || item._id || "")
          const restId = String(itemRestaurant?._id || defaultRestaurantId || "")
          const isFav = isDishFavorite(dishId, restId)

          const handleToggleFav = (e) => {
            e?.stopPropagation?.()
            if (!dishId) return
            if (isFav) {
              removeDishFavorite(dishId, restId)
              toast.success("Dish removed from favorites")
            } else {
              addDishFavorite({
                id: dishId,
                name: item.name,
                description: item.description || "",
                price: Number(item.price) || 0,
                image: item.image || "",
                restaurantId: restId,
                restaurantName: itemRestaurant?.name || "",
                restaurantSlug: itemRestaurant?.slug || "",
                foodType: item.foodType || (isVeg ? "Veg" : "Non-Veg"),
              })
              toast.success("Dish added to favorites")
            }
          }

          return (
            <Pressable
              key={String(_id)}
              onPress={() => {
                if (itemRestaurant?._id || itemRestaurant?.slug) {
                  navigate(`/food/user/restaurants/${itemRestaurant.slug || itemRestaurant._id}?dish=${item.id || item._id}`)
                }
              }}
              style={[s.card, unavailable && s.unavailableCard]}
            >
              <View style={s.imageBox}>
                <AppImage
                  source={item.image ? { uri: item.image } : dishFallbackImage}
                  fallback={dishFallbackImage}
                  style={s.image}
                  resizeMode="cover"
                />
                <View style={s.vegBadge}>
                  <View style={[s.vegDot, { backgroundColor: isVeg ? colors.emerald[600] : colors.red[600] }]} />
                </View>
                <Pressable
                  onPress={handleToggleFav}
                  hitSlop={6}
                  style={({ pressed }) => [s.heartBtn, pressed && { transform: [{ scale: 0.9 }] }]}
                  accessibilityLabel="Save dish"
                >
                  <Heart
                    size={14}
                    color={isFav ? colors.rose[500] : colors.white}
                    fill={isFav ? colors.rose[500] : "none"}
                  />
                </Pressable>
                <View style={[s.topBadge, { backgroundColor: accentColor }]}>
                  <Star size={9} color={colors.white} fill={colors.white} />
                  <Text style={s.topBadgeText}>TOP</Text>
                </View>
              </View>

              <View style={s.cardBody}>
                <Text numberOfLines={1} style={s.itemTitle}>{item.name}</Text>
                <Text numberOfLines={1} style={s.itemSub}>
                  {item.categoryName || itemRestaurant?.name || "Popular Dish"}
                </Text>
                {!availability.isOpen && (
                  <Text numberOfLines={1} style={[s.statusText, isOffline && s.offlineText]}>
                    {isOffline ? "Offline" : availability.openingTime ? `Opens ${availability.openingTime}` : "Closed"}
                  </Text>
                )}

                <View style={s.bottomRow}>
                  <Text style={s.priceText}>₹{displayPrice}</Text>
                  <TopItemAddButton
                    item={item}
                    restaurant={itemRestaurant}
                    isOutOfService={isOutOfService}
                    disabled={unavailable}
                  />
                </View>
              </View>
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}

const useStyles = makeStyles((t) => ({
  section: { paddingTop: 12, paddingBottom: 4 },
  headingWrap: { alignItems: "center", justifyContent: "center", marginBottom: 10, paddingHorizontal: 16 },
  headingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  headingText: { fontSize: 11, fontWeight: "900", letterSpacing: 1.2 },
  listContent: { paddingHorizontal: 16, gap: 12, paddingBottom: 8 },
  card: {
    width: 156,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: t.card,
    borderWidth: 1,
    borderColor: t.border,
    ...shadow(2),
  },
  unavailableCard: { opacity: 0.65 },
  imageBox: { width: "100%", height: 140, backgroundColor: t.dark ? colors.zinc[900] : colors.gray[100], position: "relative" },
  image: { width: "100%", height: "100%" },
  vegBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    width: 16,
    height: 16,
    borderRadius: 4,
    backgroundColor: t.dark ? colors.zinc[900] : colors.white,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: t.border,
  },
  vegDot: { width: 8, height: 8, borderRadius: 4 },
  heartBtn: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: alpha(colors.black, 0.32),
    alignItems: "center",
    justifyContent: "center",
  },
  topBadge: {
    position: "absolute",
    bottom: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  topBadgeText: { color: colors.white, fontSize: 9, fontWeight: "900" },
  cardBody: { padding: 10, flex: 1, justifyContent: "space-between" },
  itemTitle: { fontSize: 13, fontWeight: "800", color: t.text },
  itemSub: { fontSize: 11, color: t.textMuted, marginTop: 2 },
  statusText: { fontSize: 10, fontWeight: "700", color: t.textMuted, marginTop: 2, textTransform: "uppercase" },
  offlineText: { color: colors.red[500] },
  bottomRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10, gap: 6 },
  priceText: { fontSize: 14, fontWeight: "900", color: t.text },
  addBtn: { paddingHorizontal: 10, height: 30, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  addBtnText: { fontSize: 11, fontWeight: "900" },
  disabledBtn: { opacity: 0.5 },
  qtyWrap: { flexDirection: "row", alignItems: "center", height: 30, borderRadius: 8, overflow: "hidden" },
  qtyBtn: { paddingHorizontal: 8, height: "100%", alignItems: "center", justifyContent: "center" },
  qtyText: { color: colors.white, fontSize: 12, fontWeight: "900", paddingHorizontal: 4 },
  skelTitle: { height: 14, width: "80%", borderRadius: 4 },
  skelSub: { height: 10, width: "60%", borderRadius: 4, marginTop: 6 },
  skelPrice: { height: 16, width: 42, borderRadius: 4 },
  skelBtn: { height: 30, width: 64, borderRadius: 8 },
}))
