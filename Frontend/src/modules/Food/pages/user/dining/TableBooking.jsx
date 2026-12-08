import { useEffect, useMemo, useState } from "react"
import { useLocation, useNavigate, useParams } from "react-router-dom"
import { ArrowLeft, ChevronDown } from "lucide-react"
import { Button } from "@food/components/ui/button"
import AnimatedPage from "@food/components/user/AnimatedPage"
import { diningAPI, restaurantAPI } from "@food/api"
import useAppBackNavigation from "@food/hooks/useAppBackNavigation"
import Loader from "@food/components/Loader"
import { toast } from "sonner"

const BOOKING_DRAFT_KEY = "food_dining_booking_draft_v1"

const buildDates = (count = 7) =>
  Array.from({ length: count }, (_, index) => {
    const date = new Date()
    date.setDate(date.getDate() + index)
    return date
  })

const formatTimeValue = (value) => {
  if (!value) return null
  if (/[ap]m/i.test(value)) return value.toUpperCase()
  const date = new Date(`2000-01-01T${String(value).padStart(5, "0")}`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })
}

const parseTimeToMinutes = (value) => {
  if (!value) return null
  const raw = String(value).trim()

  const hhmmMatch = raw.match(/^(\d{1,2}):(\d{2})$/)
  if (hhmmMatch) {
    return Number(hhmmMatch[1]) * 60 + Number(hhmmMatch[2])
  }

  const meridiemMatch = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i)
  if (!meridiemMatch) return null

  let hour = Number(meridiemMatch[1])
  const minute = Number(meridiemMatch[2] || 0)
  const meridiem = meridiemMatch[3].toUpperCase()

  if (meridiem === "PM" && hour !== 12) hour += 12
  if (meridiem === "AM" && hour === 12) hour = 0

  return hour * 60 + minute
}

const getDayName = (date) => date.toLocaleDateString("en-US", { weekday: "long" })

const buildSlots = (timing) => {
  if (!timing || timing.isOpen === false) return []
  const opening = parseTimeToMinutes(timing.openingTime)
  let closing = parseTimeToMinutes(timing.closingTime)
  if (opening === null || closing === null) return []

  // Handle case where closing time is earlier than opening time (e.g., 2:00 AM next day)
  if (closing <= opening) {
    closing += 24 * 60
  }

  const slots = []
  let cursor = opening

  while (cursor <= closing) {
    const hours = Math.floor((cursor % (24 * 60)) / 60)
    const minutes = cursor % 60
    slots.push(formatTimeValue(`${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`))
    cursor += 30
  }

  return slots
}

const buildFallbackTiming = (restaurant) => {
  const openingTime = String(
    restaurant?.openingTime ||
      restaurant?.diningSettings?.openingTime ||
      "12:00",
  ).trim()
  const closingTime = String(
    restaurant?.closingTime ||
      restaurant?.diningSettings?.closingTime ||
      "23:00",
  ).trim()

  return {
    isOpen: true,
    openingTime,
    closingTime,
  }
}

const getMealPeriod = (slot) => {
  if (!slot) return "all"
  const normalized = String(slot).toUpperCase()
  const match = normalized.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/)
  if (!match) return "all"

  let hour = Number(match[1])
  const minute = Number(match[2])
  const meridiem = match[3]

  if (meridiem === "PM" && hour !== 12) hour += 12
  if (meridiem === "AM" && hour === 12) hour = 0

  const totalMinutes = hour * 60 + minute
  if (totalMinutes < 17 * 60) return "lunch"
  return "dinner"
}

const ACTIVE_BOOKING_STATUSES = ["pending", "accepted", "confirmed", "checked-in"]

export default function TableBooking() {
  const { slug } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const goBack = useAppBackNavigation()

  const [restaurant, setRestaurant] = useState(location.state?.restaurant || null)
  const [loading, setLoading] = useState(!location.state?.restaurant)
  const [outletTimings, setOutletTimings] = useState({})
  const [selectedGuests, setSelectedGuests] = useState(location.state?.guestCount || 2)
  const [selectedDate, setSelectedDate] = useState(() => {
    const initial = location.state?.selectedDate ? new Date(location.state.selectedDate) : new Date()
    return Number.isNaN(initial.getTime()) ? new Date() : initial
  })
  const [selectedSlot, setSelectedSlot] = useState(location.state?.selectedTime || null)
const formatDateIST = (d) => {
  const ist = new Date(d.getTime() + 330 * 60 * 1000)
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`
}

  const [selectedMealPeriod, setSelectedMealPeriod] = useState("lunch")
  const [availability, setAvailability] = useState(null)
  const [loadingAvailability, setLoadingAvailability] = useState(false)
  const [selectedTableId, setSelectedTableId] = useState(null)

  const fetchRestaurant = async () => {
    try {
      setLoading(true)
      const response = await diningAPI.getRestaurantBySlug(slug)
      if (response?.data?.success) {
        const apiRestaurant = response?.data?.data?.restaurant || response?.data?.data
        setRestaurant(apiRestaurant || null)
      }
    } catch {
      setRestaurant(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (location.state?.restaurant) {
      setLoading(false)
      return
    }
    fetchRestaurant()
  }, [location.state?.restaurant, slug])

  // Fetch live server-calculated availability whenever restaurant, date, or party size changes
  useEffect(() => {
    const restRef = restaurant?._id || restaurant?.id || restaurant?.slug || slug
    if (!restRef) return
    let alive = true
    ;(async () => {
      try {
        setLoadingAvailability(true)
        const res = await diningAPI.getAvailability(restRef, {
          date: formatDateIST(selectedDate),
          guests: selectedGuests,
        })
        if (alive && res?.data?.success) {
          setAvailability(res.data.data || null)
        }
      } catch (err) {
        if (alive) {
          setAvailability({ isOpen: false, reason: err?.response?.data?.message || "Could not load availability", slots: [] })
        }
      } finally {
        if (alive) setLoadingAvailability(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [restaurant, slug, selectedDate, selectedGuests])

  const advanceDays = availability?.schedule?.advanceDays || 14
  const dates = useMemo(() => buildDates(advanceDays), [advanceDays])

  const allSlotObjects = useMemo(
    () => (Array.isArray(availability?.slots) ? availability.slots : []),
    [availability]
  )

  const availableSlotObjects = useMemo(
    () => allSlotObjects.filter((s) => !s.cutoffPassed),
    [allSlotObjects]
  )

  const filteredSlots = useMemo(
    () => availableSlotObjects.filter((s) => getMealPeriod(s.timeLabel) === selectedMealPeriod),
    [availableSlotObjects, selectedMealPeriod]
  )

  useEffect(() => {
    if (filteredSlots.length === 0) {
      setSelectedSlot(null)
      return
    }
    if (!selectedSlot || !filteredSlots.some((s) => s.timeLabel === selectedSlot?.timeLabel)) {
      const openOnes = filteredSlots.filter((s) => s.available)
      setSelectedSlot(openOnes[0] || filteredSlots[0])
    }
  }, [filteredSlots, selectedSlot])

  useEffect(() => {
    if (availableSlotObjects.length === 0) return
    const hasLunch = availableSlotObjects.some((s) => getMealPeriod(s.timeLabel) === "lunch" && s.available)
    const hasDinner = availableSlotObjects.some((s) => getMealPeriod(s.timeLabel) === "dinner" && s.available)

    if (selectedMealPeriod === "lunch" && !hasLunch && hasDinner) {
      setSelectedMealPeriod("dinner")
    }
    if (selectedMealPeriod === "dinner" && !hasDinner && hasLunch) {
      setSelectedMealPeriod("lunch")
    }
  }, [availableSlotObjects, selectedMealPeriod])

  if (loading) return <Loader />
  if (!restaurant) return <div className="p-6 text-center">Restaurant not found</div>

  const isDiningEnabled = restaurant?.diningSettings?.isEnabled !== false
  const canProceed = Boolean(
    isDiningEnabled && restaurant && selectedSlot?.available && selectedDate && selectedGuests
  )

  const handleProceed = () => {
    if (!isDiningEnabled) {
      toast.error("Dining bookings are currently paused for this restaurant.")
      return
    }
    if (!canProceed) {
      toast.error("Please select an available time slot to continue.")
      return
    }

    const slotTables = Array.isArray(selectedSlot?.tables) ? selectedSlot.tables : []
    const chosenTable = selectedTableId
      ? slotTables.find((t) => String(t._id) === String(selectedTableId) && t.available)
      : null

    const bookingDraft = {
      restaurant: {
        _id: restaurant?._id || restaurant?.id || restaurant?.restaurant?._id || restaurant?.restaurant?.id || null,
        id: restaurant?.id || restaurant?._id || restaurant?.restaurant?.id || restaurant?.restaurant?._id || null,
        name: restaurant?.name || restaurant?.restaurantName || "Restaurant",
        restaurantName: restaurant?.restaurantName || restaurant?.name || "Restaurant",
        profileImage: restaurant?.profileImage || restaurant?.restaurant?.profileImage || null,
        image: restaurant?.image || restaurant?.restaurant?.image || restaurant?.profileImage?.url || "",
        location: restaurant?.location || restaurant?.restaurant?.location || null,
        slug: restaurant?.slug || slug || "",
        diningSettings: restaurant?.diningSettings || restaurant?.restaurant?.diningSettings || null,
      },
      guests: selectedGuests,
      date: formatDateIST(selectedDate),
      timeSlot: selectedSlot.timeLabel,
      startAt: selectedSlot.startAt,
      endAt: selectedSlot.endAt,
      tableId: chosenTable ? chosenTable._id : undefined,
      tableName: chosenTable ? chosenTable.name : undefined,
      bookingFee: chosenTable
        ? Number(chosenTable.bookingFee || 0)
        : Number(slotTables.find((t) => t.available)?.bookingFee || 0),
      policy: availability?.policy || { gstRate: 5, refundWindowMin: 120, noShowGraceMin: 15 },
      discount: selectedSlot.timeLabel,
    }

    try {
      sessionStorage.setItem(BOOKING_DRAFT_KEY, JSON.stringify(bookingDraft))
    } catch {}

    const params = new URLSearchParams({
      restaurantId: String(bookingDraft.restaurant._id || bookingDraft.restaurant.id || slug || ""),
      date: String(bookingDraft.date || ""),
      timeSlot: String(bookingDraft.timeSlot || ""),
      guests: String(bookingDraft.guests || 2),
    })
    if (bookingDraft.tableId) params.set("tableId", String(bookingDraft.tableId))
    if (bookingDraft.tableName) params.set("tableName", String(bookingDraft.tableName))
    if (bookingDraft.bookingFee > 0) params.set("bookingFee", String(bookingDraft.bookingFee))

    navigate(`/food/user/dining/book-confirmation?${params.toString()}`, { state: bookingDraft })
  }

  return (
    <AnimatedPage className="min-h-screen bg-[#f5f6fb] dark:bg-[#0d0d0d] pb-40">
      <div className="relative overflow-hidden bg-gradient-to-b from-[#ffe7c6] via-[#fff1d7] to-[#f5f6fb] dark:from-[#1a1008] dark:via-[#120f08] dark:to-[#0d0d0d] px-4 pb-10 pt-5">
        <div className="absolute inset-x-0 top-0 h-24 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.65),transparent_65%)] dark:bg-[radial-gradient(circle_at_top,rgba(255,200,100,0.08),transparent_65%)]" />

        <div className="relative z-10">
          <button
            onClick={goBack}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white dark:bg-[#1e1e1e] text-[#383838] dark:text-gray-200 shadow-sm"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="mt-6 text-center">
            <h1 className="text-[30px] font-black tracking-tight text-[#25314a] dark:text-white">Book a table</h1>
            <p className="mt-1 text-sm font-medium text-[#636363] dark:text-gray-400">{restaurant.name || restaurant.restaurantName}</p>
          </div>
        </div>
      </div>

      <div className="mx-auto -mt-4 max-w-md space-y-4 px-4">
        {!isDiningEnabled && (
          <section className="rounded-[22px] border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-4 shadow-[0_8px_24px_rgba(15,23,42,0.04)]">
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-400">Dining bookings are paused by this restaurant.</p>
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-500">You can still view details, but new table bookings are disabled right now.</p>
          </section>
        )}

        <section className="rounded-[22px] bg-white dark:bg-[#1a1a1a] p-4 shadow-[0_8px_24px_rgba(15,23,42,0.06)] dark:shadow-none dark:border dark:border-white/5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <span className="text-sm font-medium text-[#2f3545] dark:text-gray-200">Select number of guests</span>
            <span className="text-xs font-bold text-[var(--user-accent,#DC2626)] bg-[var(--user-soft-bg,#fdfafc)] dark:bg-[#2a1a1a] px-2 py-1 rounded-lg">
              {selectedSlot
                ? `${selectedSlot.availableTablesCount} table${selectedSlot.availableTablesCount === 1 ? "" : "s"} left`
                : availability?.maxTableCapacity
                  ? `Up to ${availability.maxTableCapacity} / table`
                  : "Live"}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: Math.min(15, Math.max(8, (availability?.maxTableCapacity || 8) + 2)) }, (_, index) => {
              const count = index + 1
              const isBooked = false
              const isTooLarge = false

              return (
                <button
                  key={count}
                  disabled={isBooked || isTooLarge}
                  onClick={() => setSelectedGuests(count)}
                  className={`flex h-11 items-center justify-center rounded-xl border text-sm font-bold transition-all ${
                    selectedGuests === count
                      ? "border-[var(--user-accent,#ef8f98)] bg-[var(--user-soft-bg,#fffaf9)] dark:bg-[#2a1519] text-[var(--user-accent,#d64f63)] shadow-sm"
                      : isBooked
                        ? "border-red-900/20 bg-red-900/10 text-red-700/30 dark:text-red-800 cursor-not-allowed"
                        : isTooLarge
                          ? "border-white/5 bg-white/5 text-gray-700/20 dark:text-gray-600 cursor-not-allowed"
                          : "border-[#ececf2] dark:border-white/10 bg-white dark:bg-[#242424] text-[#444b5f] dark:text-gray-300 hover:border-[#ef8f98]/30"
                  }`}
                >
                  {isBooked ? "X" : count}
                </button>
              )
            })}
          </div>
        </section>

        <section className="rounded-[22px] bg-white dark:bg-[#1a1a1a] p-4 shadow-[0_8px_24px_rgba(15,23,42,0.06)] dark:shadow-none dark:border dark:border-white/5">
          <h3 className="text-sm font-medium text-[#2f3545] dark:text-gray-200">Select date</h3>

          <div className="mt-4 grid grid-cols-3 gap-3">
            {dates.slice(0, 3).map((date, index) => {
              const active = selectedDate.toDateString() === date.toDateString()
              return (
                <button
                  key={date.toISOString()}
                  onClick={() => setSelectedDate(date)}
                  className={`rounded-[18px] border px-3 py-4 text-center transition-colors ${
                    active
                      ? "border-[var(--user-accent,#ef8f98)] bg-[var(--user-soft-bg,#fffaf9)] dark:bg-[#2a1519]"
                      : "border-[#ececf2] dark:border-white/10 bg-white dark:bg-[#242424]"
                  }`}
                >
                  <span className="block text-sm font-medium text-[#444b5f] dark:text-gray-200">
                    {index === 0 ? "Today" : index === 1 ? "Tomorrow" : date.toLocaleDateString("en-IN", { weekday: "long" })}
                  </span>
                  <span className="mt-1 block text-sm text-[#7b8191] dark:text-gray-500">
                    {date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="rounded-[22px] bg-white dark:bg-[#1a1a1a] p-4 shadow-[0_8px_24px_rgba(15,23,42,0.06)] dark:shadow-none dark:border dark:border-white/5">
          <h3 className="text-sm font-medium text-[#2f3545] dark:text-gray-200">Select time of day</h3>

          <div className="mt-4 flex gap-2">
            {[
              { id: "lunch", label: "Lunch" },
              { id: "dinner", label: "Dinner" },
            ].map((period) => {
              const active = selectedMealPeriod === period.id
              return (
                <button
                  key={period.id}
                  onClick={() => setSelectedMealPeriod(period.id)}
                  className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "border-[var(--user-accent,#ef8f98)] bg-white dark:bg-[#2a1519] text-[var(--user-accent,#d64f63)]"
                      : "border-[#ececf2] dark:border-white/10 bg-[#fafafc] dark:bg-[#242424] text-[#666f82] dark:text-gray-400"
                  }`}
                >
                  {period.label}
                </button>
              )
            })}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            {loadingAvailability ? (
              <div className="col-span-3 rounded-[18px] border border-dashed border-[#e5e7ef] dark:border-white/10 px-4 py-8 text-center text-sm text-[#7c8394]">
                Checking live table availability...
              </div>
            ) : availability?.largeParty ? (
              <div className="col-span-3 rounded-[18px] border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-6 text-center text-sm text-amber-800 dark:text-amber-300">
                {availability.reason}
              </div>
            ) : !availability?.isOpen ? (
              <div className="col-span-3 rounded-[18px] border border-dashed border-[#e5e7ef] dark:border-white/10 px-4 py-8 text-center text-sm text-[#7c8394] dark:text-gray-400">
                {availability?.reason || "Restaurant is closed on this date."}
              </div>
            ) : availability?.allSoldOut ? (
              <div className="col-span-3 rounded-[18px] border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 px-4 py-6 text-center text-sm text-rose-700 dark:text-rose-300">
                All tables for {selectedGuests} guests are sold out on this date. Try another date or party size.
              </div>
            ) : filteredSlots.length === 0 ? (
              <div className="col-span-3 rounded-[18px] border border-dashed border-[#e5e7ef] dark:border-white/10 px-4 py-8 text-center text-sm text-[#7c8394] dark:text-gray-500">
                No {selectedMealPeriod} slots available for the selected date.
              </div>
            ) : (
              filteredSlots.map((slot) => {
                const active = selectedSlot?.timeLabel === slot.timeLabel
                const full = !slot.available
                return (
                  <button
                    key={slot.startAt || slot.timeLabel}
                    onClick={() => setSelectedSlot(slot)}
                    className={`rounded-[16px] border px-3 py-4 text-center transition-colors ${
                      full
                        ? active
                          ? "border-rose-400 bg-rose-50/70 dark:bg-rose-950/30"
                          : "border-[#ececf2] dark:border-white/10 bg-[#f3f4f6] dark:bg-[#1f1f1f] opacity-75"
                        : active
                          ? "border-[var(--user-accent,#ef8f98)] bg-[var(--user-soft-bg,#fffaf9)] dark:bg-[#2a1519]"
                          : "border-[#ececf2] dark:border-white/10 bg-white dark:bg-[#242424]"
                    }`}
                  >
                    <span className="block text-sm font-medium text-[#334155] dark:text-gray-200">
                      {slot.timeLabel}
                    </span>
                    {slot.isPastMidnight && (
                      <span className="block text-[10px] text-amber-600 font-semibold">Next day</span>
                    )}
                    <span className={`mt-1 block text-xs font-medium ${full ? "text-[#DC2626]" : "text-[#2d5ea8] dark:text-blue-400"}`}>
                      {full ? "Sold out" : `${slot.availableTablesCount} table${slot.availableTablesCount === 1 ? "" : "s"} left`}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </section>

        {selectedSlot && Array.isArray(selectedSlot.tables) && selectedSlot.tables.length > 0 ? (
          <section className="rounded-[22px] bg-white dark:bg-[#1a1a1a] p-4 shadow-[0_8px_24px_rgba(15,23,42,0.06)] dark:shadow-none dark:border dark:border-white/5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#2f3545] dark:text-gray-200">
                  Choose your table · {selectedSlot.timeLabel}
                </h3>
                <p className="text-xs text-[#7b8191] dark:text-gray-400">
                  See live availability or let us auto-assign the best fitting table
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTableId(null)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  !selectedTableId
                    ? "border-[var(--user-accent,#ef8f98)] bg-[var(--user-soft-bg,#fffaf9)] dark:bg-[#2a1519] text-[var(--user-accent,#d64f63)]"
                    : "border-[#ececf2] dark:border-white/10 text-[#666f82] dark:text-gray-400"
                }`}
              >
                Auto-assign
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {selectedSlot.tables.map((tbl) => {
                const isSelected = String(selectedTableId) === String(tbl._id) && tbl.available
                const statusText = tbl.reserved
                  ? "Reserved"
                  : !tbl.fitsParty
                    ? `Fits ${tbl.minSeats}-${tbl.maxSeats}`
                    : "Available"
                return (
                  <button
                    key={tbl._id}
                    type="button"
                    disabled={!tbl.available}
                    onClick={() => setSelectedTableId(isSelected ? null : tbl._id)}
                    className={`rounded-[16px] border p-3 text-left transition-colors ${
                      !tbl.available
                        ? "border-[#ececf2] dark:border-white/10 bg-[#f3f4f6] dark:bg-[#1f1f1f] opacity-65 cursor-not-allowed"
                        : isSelected
                          ? "border-[var(--user-accent,#ef8f98)] bg-[var(--user-soft-bg,#fffaf9)] dark:bg-[#2a1519] ring-1 ring-[var(--user-accent,#ef8f98)]"
                          : "border-[#ececf2] dark:border-white/10 bg-white dark:bg-[#242424] hover:border-[#ef8f98]/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-bold text-[#25314a] dark:text-white truncate">{tbl.name}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          tbl.reserved
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400"
                            : !tbl.fitsParty
                              ? "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-gray-400"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400"
                        }`}
                      >
                        {statusText}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#7b8191] dark:text-gray-400">
                      {tbl.minSeats}-{tbl.maxSeats} seats · {tbl.area || "Main Hall"} ·{" "}
                      <span className="font-semibold text-[#25314a] dark:text-gray-200">
                        {Number(tbl.bookingFee || 0) > 0 ? `₹${tbl.bookingFee} advance` : "Free"}
                      </span>
                    </p>
                  </button>
                )
              })}
            </div>
          </section>
        ) : (
          <section className="rounded-[18px] bg-white dark:bg-[#1a1a1a] px-4 py-5 text-center shadow-[0_8px_24px_rgba(15,23,42,0.05)] dark:shadow-none dark:border dark:border-white/5">
            <p className="text-sm text-[#6f7687] dark:text-gray-500">
              Select your preferred time slot to view available tables
            </p>
          </section>
        )}
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-[70] border-t border-[#e6e7ef] dark:border-white/10 bg-[#f5f6fb] dark:bg-[#0d0d0d] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-md">
          <button
            disabled={!canProceed}
            onClick={handleProceed}
            style={
              canProceed
                ? {
                    backgroundImage:
                      "linear-gradient(to bottom right, var(--user-accent, #DC2626), var(--user-primary-dark, #7f1010))",
                  }
                : undefined
            }
            className={`h-14 w-full rounded-2xl text-lg font-bold transition-all active:scale-[0.98] ${
              canProceed
                ? "text-white"
                : "bg-[#a4abba] dark:bg-[#2a2a2a] text-white/95 dark:text-white/40 cursor-not-allowed"
            }`}
          >
            {!isDiningEnabled
              ? "Dining paused"
              : canProceed
                ? "Proceed to confirmation"
                : "Select a time slot to proceed"}
          </button>
        </div>
      </div>
    </AnimatedPage>
  )
}
