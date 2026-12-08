import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Heart, Minus, Plus, Star } from "lucide-react"
import { toast } from "sonner"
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
  const cartItem = toCartItem(item, restaurant)
  const quantity = getCartItem(cartItem.id)?.quantity || 0

  const sourceFromEvent = (event) => {
    const rect = event?.currentTarget?.getBoundingClientRect?.()
    if (!rect) return null
    return {
      viewportX: rect.left + rect.width / 2,
      viewportY: rect.top + rect.height / 2,
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0,
      itemId: cartItem.id,
    }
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
    event.stopPropagation()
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
    event.stopPropagation()
    if (quantity <= 0) return
    updateQuantity(cartItem.id, quantity - 1, sourceFromEvent(event))
  }

  if (quantity > 0) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center justify-between h-8 min-w-[76px] rounded-lg text-white font-bold text-xs shadow-sm overflow-hidden"
        style={{ backgroundColor: "var(--user-accent, #10b981)" }}
      >
        <button
          type="button"
          onClick={handleDecrement}
          aria-label={`Remove one ${item.name}`}
          className="px-2 h-full flex items-center justify-center hover:bg-black/15 active:scale-95 transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="px-1 font-extrabold tabular-nums">{quantity}</span>
        <button
          type="button"
          onClick={handleAdd}
          aria-label={`Add one more ${item.name}`}
          className="px-2 h-full flex items-center justify-center hover:bg-black/15 active:scale-95 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={handleAdd}
      disabled={disabled}
      className="h-8 px-3 rounded-lg border text-xs font-extrabold uppercase tracking-wide transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
      style={{
        borderColor: "var(--user-accent, #10b981)",
        color: "var(--user-accent, #10b981)",
        backgroundColor: "var(--user-soft-bg, rgba(16, 185, 129, 0.08))",
      }}
    >
      ADD +
    </button>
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
  const { isSingleVendor, defaultRestaurantId } = usePlatformMode()
  const { addDishFavorite, removeDishFavorite, isDishFavorite } = useProfile()
  const [topItems, setTopItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [availabilityTick, setAvailabilityTick] = useState(Date.now())

  const scopedRestaurantId = useMemo(() => {
    if (!isSingleVendor) return ""
    return String(restaurant?.mongoId || restaurant?._id || defaultRestaurantId || "").trim()
  }, [isSingleVendor, restaurant, defaultRestaurantId])

  useEffect(() => {
    if (!isSingleVendor && zoneLoading) return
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
    <section className="content-auto pt-3 pb-1">
      <div className="flex items-center justify-center mb-3 px-4">
        <div
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border shadow-xs"
          style={{
            backgroundColor: "var(--user-soft-bg, rgba(16, 185, 129, 0.1))",
            borderColor: "var(--user-accent, #10b981)",
          }}
        >
          <Star
            className="w-3.5 h-3.5 fill-current"
            style={{ color: "var(--user-accent, #10b981)" }}
          />
          <span
            className="text-[11px] sm:text-xs font-black tracking-widest uppercase"
            style={{ color: "var(--user-accent, #10b981)" }}
          >
            Top Food Items
          </span>
        </div>
      </div>

      <div className="flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide px-4 pb-2 pt-1 scroll-smooth">
        {loading && visibleItems.length === 0 && Array.from({ length: 4 }).map((_, i) => (
          <div
            key={`top-food-skeleton-${i}`}
            aria-hidden="true"
            className="flex-shrink-0 w-[156px] sm:w-[176px] rounded-2xl overflow-hidden border border-gray-200/70 dark:border-zinc-800 bg-white dark:bg-[#1a1a1a] animate-pulse"
          >
            <div className="aspect-square w-full bg-gray-200 dark:bg-zinc-800" />
            <div className="p-2.5 space-y-2">
              <div className="h-3.5 w-4/5 rounded bg-gray-200 dark:bg-zinc-800" />
              <div className="h-3 w-3/5 rounded bg-gray-100 dark:bg-zinc-700" />
              <div className="flex items-center justify-between pt-1">
                <div className="h-4 w-12 rounded bg-gray-200 dark:bg-zinc-800" />
                <div className="h-8 w-16 rounded-lg bg-gray-200 dark:bg-zinc-800" />
              </div>
            </div>
          </div>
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
            e.stopPropagation()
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
            <div
              key={_id}
              onClick={() => {
                if (itemRestaurant?._id || itemRestaurant?.slug) {
                  navigate(`/food/user/restaurants/${itemRestaurant.slug || itemRestaurant._id}?dish=${item.id || item._id}`)
                }
              }}
              className={`flex-shrink-0 w-[156px] sm:w-[176px] flex flex-col rounded-2xl overflow-hidden border border-gray-200/70 dark:border-zinc-800 bg-white dark:bg-[#1a1a1a] shadow-sm cursor-pointer group ${unavailable ? "grayscale opacity-75" : ""}`}
            >
              <div className="relative aspect-square w-full overflow-hidden bg-gray-100 dark:bg-zinc-900">
                <img
                  src={item.image || dishFallbackImage}
                  alt={item.name}
                  loading="eager"
                  decoding="async"
                  onError={(e) => {
                    if (e.currentTarget.dataset.fallback) return
                    e.currentTarget.dataset.fallback = "1"
                    e.currentTarget.src = dishFallbackImage
                  }}
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                {/* Veg / Non-Veg Mark */}
                <div className="absolute top-2 left-2 w-4 h-4 rounded bg-white/95 dark:bg-zinc-900/95 flex items-center justify-center shadow-xs border border-gray-200 dark:border-zinc-700">
                  <span
                    className={`w-2 h-2 rounded-full ${isVeg ? "bg-emerald-600" : "bg-red-600"}`}
                  />
                </div>
                {/* Top-Right: Favorite Heart */}
                <button
                  type="button"
                  onClick={handleToggleFav}
                  className="absolute top-2 right-2 z-10 h-7 w-7 rounded-full bg-black/30 backdrop-blur-md flex items-center justify-center text-white hover:text-rose-500 active:scale-90 transition-all shadow-sm"
                  aria-label="Save dish"
                >
                  <Heart
                    className={`h-3.5 w-3.5 transition-colors ${isFav ? "fill-rose-500 text-rose-500" : "text-white"}`}
                  />
                </button>
                {/* Bottom-Left: Top Pick Pill */}
                <div
                  className="absolute bottom-2 left-2 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wide text-white shadow-xs"
                  style={{ backgroundColor: "var(--user-accent, #10b981)" }}
                >
                  <Star className="w-2.5 h-2.5 fill-white text-white" />
                  <span>Top</span>
                </div>
              </div>

              <div className="flex flex-1 flex-col p-2.5">
                <h3 className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-white line-clamp-1">
                  {item.name}
                </h3>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                  {item.categoryName || itemRestaurant?.name || "Popular Dish"}
                </p>
                {!availability.isOpen && (
                  <p className={`text-[10px] font-bold uppercase tracking-wider truncate mt-0.5 ${isOffline ? "text-red-500" : "text-gray-400"}`}>
                    {isOffline ? "Offline" : availability.openingTime ? `Opens ${availability.openingTime}` : "Closed"}
                  </p>
                )}

                <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-gray-900 dark:text-white">
                    ₹{displayPrice}
                  </span>
                  <TopItemAddButton
                    item={item}
                    restaurant={itemRestaurant}
                    isOutOfService={isOutOfService}
                    disabled={unavailable}
                  />
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
