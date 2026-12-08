// Web: modules/Food/pages/user/dining/TableBookingConfirmation.jsx — review a table booking (date/time/guests,
// special request, contact, terms) and confirm it (POST dining booking). Route state, or the session draft as a fallback.
import React, { Component, useEffect, useMemo, useState } from "react"
import { Pressable, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { ArrowLeft, Calendar, Users, MapPin, ChevronRight, Edit2, Info, X } from "lucide-react-native"
import { useLocation, useNavigate } from "@/lib/router"
import { Dialog, Screen, Sheet, StatusBarSpacer, Text, TextInput } from "@/native/ui"
import { alpha, colors, makeStyles, shadow, useTheme } from "@/theme"
import AnimatedPage from "@food/components/user/AnimatedPage"
import { diningAPI, authAPI } from "@food/api"
import { initRazorpayPayment, preloadRazorpayScript } from "@food/utils/razorpay"
import useAppBackNavigation from "@food/hooks/useAppBackNavigation"
import { toast } from "@/lib/toast"
import Loader from "@food/components/Loader"

const debugError = (..._args) => {}

const BOOKING_DRAFT_KEY = "food_dining_booking_draft_v1"

const TERMS = [
  "Please arrive 15 minutes prior to your reservation time.",
  "Booking valid for the specified number of guests entered during reservation",
  "Cover charges upon entry are subject to the discretion of the restaurant",
  "House rules are to be observed at all times",
  "Special requests will be accommodated at the restaurant's discretion",
  "Additional service charges on the bill are at the restaurant's discretion",
]

const POLICY_TERMS = [
  "Refunds (if any) will be processed within 5-7 business days.",
  "Modifications are subject to table availability at the chosen restaurant.",
  "Frequent cancellations might lead to temporary booking restrictions.",
  "Partial refunds are not applicable for no-shows.",
]

class ConfirmationErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 16, backgroundColor: colors.slate[50] }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: colors.rose[600], textAlign: "center" }}>Unable to load booking confirmation</Text>
          <Text style={{ fontSize: 12, color: colors.slate[600], textAlign: "center" }}>{this.state.error?.message || "Unexpected error"}</Text>
          <Pressable onPress={this.props.onBack} style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.slate[900] }}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: colors.white }}>Go Back</Text>
          </Pressable>
        </View>
      )
    }
    return this.props.children
  }
}

export default function TableBookingConfirmation() {
  const goBack = useAppBackNavigation()
  return (
    <ConfirmationErrorBoundary onBack={goBack}>
      <TableBookingConfirmationInner />
    </ConfirmationErrorBoundary>
  )
}

function TableBookingConfirmationInner() {
  const location = useLocation()
  const navigate = useNavigate()
  const goBack = useAppBackNavigation()
  const t = useTheme()
  const brandAccent = t.user?.accent || "#DC2626"
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const fallbackDraft = useMemo(() => {
    try {
      const raw = sessionStorage.getItem(BOOKING_DRAFT_KEY)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }, [])
  const resolvedState = location.state || fallbackDraft || {}
  const { restaurant, guests, date, timeSlot, startAt, endAt, tableId, tableName, bookingFee = 0, policy = {}, discount } = resolvedState
  const [livePolicy, setLivePolicy] = useState({
    gstRate: Number(policy?.gstRate ?? 5),
    refundWindowMin: Number(policy?.refundWindowMin ?? 120),
    noShowGraceMin: Number(policy?.noShowGraceMin ?? 15),
  })

  useEffect(() => {
    if (Number(bookingFee) > 0) {
      preloadRazorpayScript()
    }
    if (typeof diningAPI?.getPublicDiningSettings === "function") {
      diningAPI
        .getPublicDiningSettings()
        .then((res) => {
          const ps = res?.data?.data
          if (ps) {
            setLivePolicy({
              gstRate: Number(ps.gstRate ?? 5),
              refundWindowMin: Number(ps.refundWindowMin ?? 120),
              noShowGraceMin: Number(ps.noShowGraceMin ?? 15),
            })
          }
        })
        .catch(() => {})
    }
  }, [bookingFee])

  const [specialRequest, setSpecialRequest] = useState("")
  const [paymentMethod, setPaymentMethod] = useState("razorpay")
  const [showRequestModal, setShowRequestModal] = useState(false)
  const [showUserModal, setShowUserModal] = useState(false)
  const [showPolicyModal, setShowPolicyModal] = useState(false)
  const [policyType] = useState("") // 'modification' or 'cancellation'
  const [tempRequest, setTempRequest] = useState("")
  const [tempUser, setTempUser] = useState({ name: "", phone: "" })
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [bookingInProgress, setBookingInProgress] = useState(false)
  const [requestFocused, setRequestFocused] = useState(false)

  useEffect(() => {
    if (!restaurant) {
      navigate("/food/user/dining")
      return
    }

    const fetchUser = async () => {
      try {
        const response = await authAPI.getCurrentUser()
        if (response.data.success) {
          const userData = response?.data?.data?.user || response?.data?.data || response?.data?.user || null
          setUser(userData)
        }
      } catch (error) {
        debugError("Error fetching user:", error)
      } finally {
        setLoading(false)
      }
    }
    fetchUser()
  }, [restaurant, navigate])

  const handleBooking = async () => {
    try {
      setBookingInProgress(true)
      const restaurantId =
        restaurant?._id || restaurant?.id || restaurant?.restaurant?._id || restaurant?.restaurant?.id || restaurant?.restaurantId || null

      if (!restaurantId) {
        toast.error("Unable to proceed. Restaurant ID is missing.")
        return
      }

      const response = await diningAPI.createBooking({
        restaurant: restaurantId,
        restaurantRef: restaurant,
        userRef: user,
        guests,
        date,
        timeSlot,
        startAt,
        endAt,
        tableId,
        paymentMethod: Number(bookingFee) > 0 ? paymentMethod : undefined,
        specialRequest,
      })

      if (response.data.success) {
        const created = response.data.data
        if (created?.status === "pending_payment" && created?.razorpay?.orderId) {
          const rz = created.razorpay
          try {
            const rzResp = await new Promise((resolve, reject) => {
              let settled = false
              const finish = (fn, val) => {
                if (settled) return
                settled = true
                fn(val)
              }
              initRazorpayPayment({
                key: rz.key,
                amount: rz.amount,
                currency: rz.currency || "INR",
                order_id: rz.orderId,
                name: restaurant?.restaurantName || restaurant?.name || "Table Booking",
                description: `Table Booking Advance (${created.bookingId})`,
                prefill: {
                  name: user?.name || "",
                  email: user?.email || "",
                  contact: user?.phone || "",
                },
                handler: (resp) => finish(resolve, resp),
                onError: (err) => finish(reject, err || new Error("Payment failed")),
                onClose: () => finish(reject, new Error("Payment cancelled")),
              }).catch((err) => finish(reject, err))
            })
            const verifyRes = await diningAPI.verifyBookingPayment(created._id, {
              razorpayOrderId: rzResp.razorpay_order_id || rz.orderId,
              razorpayPaymentId: rzResp.razorpay_payment_id,
              razorpaySignature: rzResp.razorpay_signature,
            })
            const vData = verifyRes?.data?.data || {}
            if (vData.refunded) {
              toast.error(vData.message || "Hold expired and payment was refunded.")
              goBack()
              return
            }
            toast.success("Payment confirmed! Your table is reserved.")
            try {
              sessionStorage.removeItem(BOOKING_DRAFT_KEY)
            } catch {
              /* ignore */
            }
            navigate("/food/user/dining/book-success", { state: { booking: vData.booking || created } })
            return
          } catch (payErr) {
            const reason = payErr?.description || payErr?.message || "Payment cancelled"
            try {
              if (typeof diningAPI?.failBookingPayment === "function") {
                await diningAPI.failBookingPayment(created._id, reason)
              } else {
                await diningAPI.cancelBooking(created._id)
              }
            } catch {
              await diningAPI.cancelBooking(created._id).catch(() => {})
            }
            toast.error("Payment cancelled — your reservation hold has been released.")
            return
          }
        }

        toast.success("Table booked successfully!")
        try {
          sessionStorage.removeItem(BOOKING_DRAFT_KEY)
        } catch {
          /* ignore */
        }
        navigate("/food/user/dining/book-success", { state: { booking: created } })
      }
    } catch (error) {
      debugError("Booking error:", error)
      const msg = error.response?.data?.message || "Failed to confirm booking"
      if (error.response?.status === 409) {
        toast.error(msg || "This slot was just taken. Please pick another slot.")
        goBack()
      } else {
        toast.error(msg)
      }
    } finally {
      setBookingInProgress(false)
    }
  }

  if (loading || !restaurant) return <Loader />

  const bookingDate = new Date(date)
  const formattedDate = Number.isNaN(bookingDate.getTime()) ? "Today" : bookingDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })
  const loc = restaurant.location
  const locationText =
    typeof loc === "string" ? loc : loc?.addressLine1 || loc?.formattedAddress || loc?.address || `${loc?.city || ""}${loc?.area ? ", " + loc.area : ""}`

  const Divider = ({ label }) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 12 }}>
      <View style={s.hr} />
      <Text style={s.dividerLabel}>{label}</Text>
      <View style={s.hr} />
    </View>
  )

  return (
    <Screen edges={[]} bg={t.dark ? colors.slate[950] : colors.slate[50]} statusBarStyle="light">
      <AnimatedPage style={{ flex: 1 }}>
        {/* Header */}
        <View style={s.header}>
          <StatusBarSpacer color="#DC2626" />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 16 }}>
            <Pressable onPress={goBack} style={({ pressed }) => [{ padding: 4, borderRadius: 9999 }, pressed && { backgroundColor: alpha(colors.white, 0.1) }]}>
              <ArrowLeft size={24} color={colors.white} />
            </Pressable>
            <Text style={s.headerText}>Reach the restaurant 15 minutes before your booking time for a hassle-free experience</Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 96 + 24 }}>
          {/* Booking Summary Card */}
          <View style={s.card}>
            <View style={{ padding: 16, gap: 16 }}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                <View style={[s.iconBox, { backgroundColor: t.dark ? colors.slate[800] : "#F9F9FB" }]}>
                  <Calendar size={20} color="#DC2626" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.strong}>
                    {formattedDate} at {timeSlot}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 }}>
                    <Users size={16} color={t.dark ? colors.slate[400] : colors.gray[500]} />
                    <Text style={s.muted}>{guests} guests</Text>
                  </View>
                </View>
              </View>

              <View style={[{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingTop: 16 }, s.dashedTop]}>
                <View style={[s.iconBox, { backgroundColor: t.dark ? alpha(colors.red[950], 0.3) : colors.red[50] }]}>
                  <MapPin size={20} color={colors.red[500]} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.strong}>{restaurant.name}</Text>
                  <Text style={[s.muted, { fontSize: 12, lineHeight: 16, marginTop: 2 }]} numberOfLines={1}>
                    {locationText}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Special Request */}
          <Pressable
            onPress={() => {
              setTempRequest(specialRequest)
              setShowRequestModal(true)
            }}
            style={[s.card, s.rowCard]}
          >
            {({ pressed }) => (
              <>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
                  <View
                    style={[
                      s.iconBox,
                      {
                        backgroundColor: specialRequest
                          ? t.dark
                            ? alpha(colors.purple[950], 0.3)
                            : colors.purple[50]
                          : pressed
                            ? t.dark
                              ? colors.slate[700]
                              : colors.slate[200]
                            : t.dark
                              ? colors.slate[800]
                              : colors.slate[100],
                      },
                    ]}
                  >
                    <Info size={20} color={specialRequest ? "#DC2626" : t.dark ? colors.slate[400] : colors.slate[600]} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.strong, { color: t.dark ? colors.slate[200] : colors.gray[700] }]}>{specialRequest ? "Special Request Added" : "Add special request"}</Text>
                    {!!specialRequest && (
                      <Text style={s.requestPreview} numberOfLines={1}>
                        {specialRequest}
                      </Text>
                    )}
                  </View>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  {!!specialRequest && <Text style={s.editTag}>Edit</Text>}
                  <ChevronRight size={20} color={colors.slate[400]} />
                </View>
              </>
            )}
          </Pressable>

          {/* Preferences Section */}
          <View style={{ paddingTop: 16 }}>
            <Divider label="Guest Preferences" />
            <Pressable
              onPress={() => {
                const targetSlug = restaurant?.slug || restaurant?._id || restaurant?.id || "restaurant"
                navigate(`/food/user/dining/book/${targetSlug}`, {
                  state: {
                    restaurant,
                    guests,
                    date,
                    timeSlot,
                    discount,
                    guestCount: guests,
                    selectedDate: date,
                    selectedTime: timeSlot,
                    isModifying: true,
                    backTo: "/food/user/dining/book-confirmation",
                  },
                })
              }}
              style={({ pressed }) => [s.card, s.rowCard, pressed && { transform: [{ scale: 0.98 }] }]}
            >
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, flex: 1 }}>
                <View style={{ marginTop: 4 }}>
                  <Edit2 size={20} color={t.dark ? colors.purple[400] : "#DC2626"} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.strong, { fontSize: 14, lineHeight: 20, color: t.dark ? colors.slate[100] : colors.gray[800] }]}>Modification available</Text>
                  <Text style={{ fontSize: 12, lineHeight: 16, color: t.dark ? colors.slate[500] : colors.slate[400] }}>Valid till {timeSlot}, today</Text>
                </View>
              </View>
              <ChevronRight size={16} color={colors.slate[300]} />
            </Pressable>
          </View>

          {/* Details Section */}
          <View style={{ paddingTop: 16, gap: 12 }}>
            <View style={{ justifyContent: "center", alignItems: "center" }}>
              <View style={[s.hr, { position: "absolute", left: 0, right: 0, flex: 0 }]} />
              <Text style={[s.detailsLabel, { backgroundColor: t.dark ? colors.slate[950] : "#f8f9fa" }]}>Your Details</Text>
            </View>
            <View style={[s.card, { padding: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.strong}>{user?.name || "Shailu"}</Text>
                <Text style={[s.muted, { color: t.dark ? colors.slate[500] : colors.slate[400], marginTop: 4 }]}>{user?.phone || user?.email || "8090512291"}</Text>
              </View>
              <Pressable
                onPress={() => {
                  navigate("/food/user/dining/edit-user", {
                    state: { restaurant, guests, date, timeSlot, discount, specialRequest, user },
                  })
                }}
              >
                <Text style={s.editLink}>Edit</Text>
              </Pressable>
            </View>
          </View>

          {/* Terms and Conditions */}
          <View style={{ paddingTop: 16 }}>
            <Divider label="Terms and Conditions" />
            <View style={[s.card, { padding: 20, gap: 16 }]}>
              {TERMS.map((term, i) => (
                <View key={i} style={{ flexDirection: "row", gap: 12 }}>
                  <View style={s.bullet} />
                  <Text style={s.term}>{term}</Text>
                </View>
              ))}
            </View>
          </View>
          {Number(bookingFee) > 0 && (() => {
            const total = Math.round((Number(bookingFee) + Number.EPSILON) * 100) / 100
            const rate = Number(livePolicy.gstRate ?? 5)
            const base = Math.round(((total / (1 + rate / 100)) + Number.EPSILON) * 100) / 100
            const gst = Math.round(((total - base) + Number.EPSILON) * 100) / 100
            const cgst = Math.round(((gst / 2) + Number.EPSILON) * 100) / 100
            const sgst = Math.round(((gst - cgst) + Number.EPSILON) * 100) / 100
            const hrsLabel =
              livePolicy.refundWindowMin >= 60
                ? `${(livePolicy.refundWindowMin / 60).toFixed(livePolicy.refundWindowMin % 60 === 0 ? 0 : 1)} hour(s)`
                : `${livePolicy.refundWindowMin} minutes`
            return (
              <View style={{ paddingTop: 12 }}>
                <View style={[s.card, { padding: 16, gap: 6 }]}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: t.dark ? colors.white : colors.gray[900] }}>
                      {`Table Booking Advance${tableName ? ` (${tableName})` : ""}`}
                    </Text>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: t.dark ? colors.white : colors.gray[900] }}>
                      {`₹${total.toFixed(2)}`}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: 12, color: t.dark ? colors.slate[400] : colors.slate[500] }}>Taxable Value</Text>
                    <Text style={{ fontSize: 12, color: t.dark ? colors.slate[400] : colors.slate[500] }}>{`₹${base.toFixed(2)}`}</Text>
                  </View>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: 12, color: t.dark ? colors.slate[400] : colors.slate[500] }}>
                      {`CGST (${(rate / 2).toFixed(2)}%) + SGST (${(rate / 2).toFixed(2)}%)`}
                    </Text>
                    <Text style={{ fontSize: 12, color: t.dark ? colors.slate[400] : colors.slate[500] }}>
                      {`₹${cgst.toFixed(2)} + ₹${sgst.toFixed(2)}`}
                    </Text>
                  </View>
                  <Text style={{ marginTop: 8, fontSize: 11, fontWeight: "700", letterSpacing: 0.55, color: t.dark ? colors.slate[400] : colors.slate[500] }}>
                    PAYMENT OPTION
                  </Text>
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
                    <Pressable
                      onPress={() => setPaymentMethod("razorpay")}
                      style={{
                        flex: 1,
                        padding: 10,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: paymentMethod === "razorpay" ? brandAccent : (t.dark ? alpha(colors.white, 0.1) : colors.slate[200]),
                        backgroundColor: paymentMethod === "razorpay" ? (t.dark ? alpha(colors.red[900], 0.25) : colors.red[50]) : "transparent",
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "700", color: paymentMethod === "razorpay" ? brandAccent : (t.dark ? colors.white : colors.gray[800]) }}>
                        Pay Online
                      </Text>
                      <Text style={{ fontSize: 10, color: t.dark ? colors.slate[400] : colors.slate[500] }}>Razorpay (UPI / Card)</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setPaymentMethod("cash")}
                      style={{
                        flex: 1,
                        padding: 10,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: paymentMethod === "cash" ? brandAccent : (t.dark ? alpha(colors.white, 0.1) : colors.slate[200]),
                        backgroundColor: paymentMethod === "cash" ? (t.dark ? alpha(colors.red[900], 0.25) : colors.red[50]) : "transparent",
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "700", color: paymentMethod === "cash" ? brandAccent : (t.dark ? colors.white : colors.gray[800]) }}>
                        Pay at Restaurant
                      </Text>
                      <Text style={{ fontSize: 10, color: t.dark ? colors.slate[400] : colors.slate[500] }}>Cash with final bill</Text>
                    </Pressable>
                  </View>
                  <View style={{ borderTopWidth: 1, borderTopColor: t.dark ? alpha(colors.white, 0.1) : colors.slate[200], paddingTop: 8, marginTop: 4, gap: 3 }}>
                    <Text style={{ fontSize: 11, color: t.dark ? colors.slate[300] : colors.slate[600] }}>
                      • Advance is deducted from your final food bill (difference is not refunded if food bill is lower).
                    </Text>
                    <Text style={{ fontSize: 11, color: t.dark ? colors.slate[300] : colors.slate[600] }}>
                      {`• 100% refund if cancelled ≥ ${hrsLabel} before slot or if restaurant/admin cancels.`}
                    </Text>
                    <Text style={{ fontSize: 11, color: t.dark ? colors.slate[300] : colors.slate[600] }}>
                      • No refund for late cancellations or no-shows.
                    </Text>
                  </View>
                </View>
              </View>
            )
          })()}
        </ScrollView>

        {/* Sticky Action Button */}
        <View style={[s.bottomBar, { paddingBottom: Math.max(16, insets.bottom) }]}>
          <Pressable
            onPress={handleBooking}
            disabled={bookingInProgress}
            style={({ pressed }) => [
              s.confirm,
              { backgroundColor: brandAccent },
              pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
              bookingInProgress && { opacity: 0.6 },
            ]}
          >
            <Text style={s.confirmText}>
              {bookingInProgress
                ? Number(bookingFee) > 0 && paymentMethod === "razorpay"
                  ? "Processing payment..."
                  : "Confirming..."
                : Number(bookingFee) > 0
                  ? paymentMethod === "cash"
                    ? `Confirm & Pay ₹${Number(bookingFee).toFixed(0)} at Restaurant`
                    : `Pay ₹${Number(bookingFee).toFixed(0)} & Confirm`
                  : "Confirm your seat"}
            </Text>
          </Pressable>
        </View>
      </AnimatedPage>

      {/* Special Request Modal */}
      <Dialog open={showRequestModal} onClose={() => setShowRequestModal(false)} style={s.requestDialog}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <Text style={s.modalTitle}>Special Request</Text>
          <Pressable onPress={() => setShowRequestModal(false)} style={s.modalClose}>
            <ArrowLeft size={16} color={t.dark ? colors.slate[400] : colors.slate[500]} style={{ transform: [{ rotate: "90deg" }] }} />
          </Pressable>
        </View>
        <View style={{ gap: 16 }}>
          <Text style={{ fontSize: 14, lineHeight: 22, color: t.dark ? colors.slate[400] : colors.slate[500] }}>
            Let the restaurant know if you have any allergies or special requirements (e.g. Birthday, Anniversary).
          </Text>
          <TextInput
            value={tempRequest}
            onChangeText={setTempRequest}
            placeholder="E.g. I have a peanut allergy, or we are celebrating a birthday..."
            placeholderTextColor={t.dark ? colors.slate[600] : colors.slate[400]}
            multiline
            textAlignVertical="top"
            autoFocus
            onFocus={() => setRequestFocused(true)}
            onBlur={() => setRequestFocused(false)}
            cursorColor={t.dark ? "#ffffff" : "#0f172a"}
            style={[s.textarea, requestFocused && { borderColor: "#DC2626" }]}
          />
          <View style={{ flexDirection: "row", gap: 12, paddingTop: 4 }}>
            <Pressable onPress={() => setShowRequestModal(false)} style={({ pressed }) => [s.modalBtn, s.modalBtnGhost, pressed && { transform: [{ scale: 0.95 }] }]}>
              <Text style={[s.modalBtnText, { color: t.dark ? colors.slate[300] : colors.slate[600] }]}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setSpecialRequest(tempRequest)
                setShowRequestModal(false)
              }}
              style={({ pressed }) => [s.modalBtn, { backgroundColor: "#DC2626" }, !t.dark && shadow.lg, pressed && { transform: [{ scale: 0.95 }] }]}
            >
              <Text style={[s.modalBtnText, { color: colors.white }]}>Save</Text>
            </Pressable>
          </View>
        </View>
      </Dialog>

      {/* Policy sheet (the web keeps it, nothing opens it) */}
      <Sheet open={showPolicyModal} onClose={() => setShowPolicyModal(false)} backdropOpacity={0.4} style={s.lightSheet}>
        <View style={{ padding: 24 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
            <Text style={[s.modalTitle, { color: colors.gray[900] }]}>{policyType === "cancellation" ? "Cancellation Policy" : "Modification Policy"}</Text>
            <Pressable onPress={() => setShowPolicyModal(false)} style={[s.modalClose, { backgroundColor: colors.slate[100] }]}>
              <X size={16} color={colors.slate[500]} />
            </Pressable>
          </View>
          <View style={{ gap: 16, paddingVertical: 8 }}>
            <View style={s.policyNote}>
              <Info size={20} color={colors.orange[500]} style={{ marginTop: 2 }} />
              <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "500", color: colors.orange[800] }}>
                {policyType === "cancellation"
                  ? `You can cancel your booking until ${timeSlot} today without any charges.`
                  : `You can modify your booking details until ${timeSlot} today for free.`}
              </Text>
            </View>
            <View style={{ gap: 12 }}>
              <Text style={{ fontSize: 12, lineHeight: 19.5, color: colors.slate[500], fontWeight: "700", textTransform: "uppercase", letterSpacing: 1.2 }}>Detailed Terms</Text>
              <View style={{ gap: 8 }}>
                {POLICY_TERMS.map((term, i) => (
                  <View key={i} style={{ flexDirection: "row", gap: 8 }}>
                    <View style={{ width: 4, height: 4, borderRadius: 9999, backgroundColor: colors.slate[300], marginTop: 6 }} />
                    <Text style={{ flex: 1, fontSize: 12, lineHeight: 16, color: colors.slate[600], fontWeight: "500" }}>{term}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
          <Pressable onPress={() => setShowPolicyModal(false)} style={({ pressed }) => [s.modalBtn, { backgroundColor: colors.slate[900], marginTop: 24, flex: 0 }, pressed && { transform: [{ scale: 0.95 }] }]}>
            <Text style={[s.modalBtnText, { color: colors.white }]}>Got it</Text>
          </Pressable>
        </View>
      </Sheet>

      {/* Edit user sheet (the web keeps it, nothing opens it) */}
      <Sheet open={showUserModal} onClose={() => setShowUserModal(false)} backdropOpacity={0.4} style={s.lightSheet}>
        <View style={{ padding: 24 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
            <Text style={[s.modalTitle, { color: colors.gray[900] }]}>Edit Your Details</Text>
            <Pressable onPress={() => setShowUserModal(false)} style={[s.modalClose, { backgroundColor: colors.slate[100] }]}>
              <X size={16} color={colors.slate[500]} />
            </Pressable>
          </View>
          <View style={{ gap: 20 }}>
            <View style={{ gap: 8 }}>
              <Text style={s.sheetLabel}>Full Name</Text>
              <TextInput
                value={tempUser.name}
                onChangeText={(v) => setTempUser({ ...tempUser, name: v.replace(/[^a-zA-Z\s]/g, "") })}
                placeholder="Enter your name"
                placeholderTextColor={colors.gray[400]}
                style={s.sheetInput}
              />
            </View>
            <View style={{ gap: 8 }}>
              <Text style={s.sheetLabel}>Phone Number</Text>
              <TextInput
                value={tempUser.phone}
                onChangeText={(v) => setTempUser({ ...tempUser, phone: v })}
                placeholder="Enter phone number"
                placeholderTextColor={colors.gray[400]}
                keyboardType="phone-pad"
                style={s.sheetInput}
              />
            </View>
            <View style={{ flexDirection: "row", gap: 12, paddingTop: 16 }}>
              <Pressable onPress={() => setShowUserModal(false)} style={[s.modalBtn, { backgroundColor: colors.slate[100] }]}>
                <Text style={[s.modalBtnText, { color: colors.slate[600] }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setUser({ ...user, name: tempUser.name, phone: tempUser.phone })
                  setShowUserModal(false)
                }}
                style={[s.modalBtn, { backgroundColor: colors.red[500] }, shadow.lg]}
              >
                <Text style={[s.modalBtnText, { color: colors.white }]}>Update</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Sheet>
    </Screen>
  )
}


const useStyles = makeStyles((t) => ({
  header: { backgroundColor: "#DC2626", zIndex: 50, ...shadow.md },
  headerText: { flex: 1, fontWeight: "600", fontSize: 14, lineHeight: 20, color: colors.white },
  card: {
    backgroundColor: t.dark ? colors.slate[900] : colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: t.dark ? colors.slate[800] : colors.slate[100],
    overflow: "hidden",
    ...shadow.sm,
  },
  rowCard: { padding: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  iconBox: { padding: 8, borderRadius: 12 },
  strong: { fontWeight: "700", color: t.dark ? colors.slate[100] : colors.gray[900] },
  muted: { fontSize: 14, lineHeight: 20, color: t.dark ? colors.slate[400] : colors.gray[500] },
  dashedTop: { borderTopWidth: 1, borderStyle: "dashed", borderTopColor: t.dark ? colors.slate[800] : colors.slate[100] },
  requestPreview: { fontSize: 12, lineHeight: 16, color: t.dark ? colors.slate[400] : colors.slate[500], fontWeight: "500", marginTop: 2 },
  editTag: { fontSize: 10, lineHeight: 14, fontWeight: "900", color: alpha("#DC2626", 0.4), textTransform: "uppercase", letterSpacing: 1 },
  hr: { height: 1, backgroundColor: t.dark ? colors.slate[800] : colors.slate[200], flex: 1 },
  dividerLabel: { fontSize: 10, lineHeight: 14, fontWeight: "700", color: colors.slate[400], textTransform: "uppercase", letterSpacing: 1 },
  detailsLabel: { fontSize: 10, lineHeight: 14, fontWeight: "900", color: colors.slate[400], textTransform: "uppercase", letterSpacing: 2, paddingHorizontal: 16, textAlign: "center" },
  editLink: { color: colors.red[500], fontSize: 14, lineHeight: 20, fontWeight: "700" },
  bullet: { width: 6, height: 6, borderRadius: 9999, backgroundColor: t.dark ? colors.slate[600] : colors.slate[300], marginTop: 8 },
  term: { flex: 1, fontSize: 12, lineHeight: 19.5, color: t.dark ? colors.slate[400] : colors.slate[600], fontWeight: "500" },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: t.dark ? "#0d0d0d" : colors.white,
    borderTopWidth: 1,
    borderTopColor: t.dark ? alpha(colors.white, 0.05) : colors.slate[100],
    paddingHorizontal: 16,
    paddingTop: 16,
    zIndex: 50,
  },
  confirm: { width: "100%", height: 56, backgroundColor: "#DC2626", borderRadius: 16, alignItems: "center", justifyContent: "center" },
  confirmText: { color: colors.white, fontWeight: "700", fontSize: 18, lineHeight: 28 },
  requestDialog: { maxWidth: 384, backgroundColor: t.dark ? "#1a1a1a" : colors.white, borderRadius: 24, padding: 24, ...shadow["2xl"] },
  modalTitle: { fontSize: 18, lineHeight: 28, fontWeight: "900", color: t.dark ? colors.white : colors.gray[900], textTransform: "uppercase", letterSpacing: -0.4 },
  modalClose: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 9999, backgroundColor: t.dark ? colors.slate[800] : colors.slate[100] },
  textarea: {
    width: "100%",
    height: 128,
    padding: 16,
    borderRadius: 16,
    backgroundColor: t.dark ? "#242424" : colors.slate[50],
    borderWidth: 1,
    borderColor: t.dark ? alpha(colors.white, 0.1) : colors.slate[200],
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500",
    color: t.dark ? colors.gray[100] : colors.gray[900],
  },
  modalBtn: { flex: 1, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  modalBtnGhost: { backgroundColor: t.dark ? colors.slate[800] : colors.slate[100] },
  modalBtnText: { fontWeight: "700", fontSize: 14, lineHeight: 20, textTransform: "uppercase", letterSpacing: 1.4 },
  lightSheet: { backgroundColor: colors.white },
  policyNote: { flexDirection: "row", gap: 16, padding: 16, borderRadius: 16, backgroundColor: colors.orange[50], borderWidth: 1, borderColor: colors.orange[100] },
  sheetLabel: { fontSize: 10, lineHeight: 14, fontWeight: "900", color: colors.slate[400], textTransform: "uppercase", letterSpacing: 2, marginLeft: 4 },
  sheetInput: { width: "100%", height: 48, paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.slate[50], borderWidth: 1, borderColor: colors.slate[100], fontWeight: "700", fontSize: 14, color: colors.gray[900] },
}))
