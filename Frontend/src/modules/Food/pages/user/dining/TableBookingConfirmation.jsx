import { Component, useEffect, useMemo, useState } from "react"
import { useLocation, useNavigate, useSearchParams } from "react-router-dom"
import { ArrowLeft, Calendar, Users, MapPin, Ticket, ChevronRight, Edit2, Info, X } from "lucide-react"
import { Button } from "@food/components/ui/button"
import AnimatedPage from "@food/components/user/AnimatedPage"
import { diningAPI, authAPI } from "@food/api"
import { initRazorpayPayment, preloadRazorpayScript } from "@food/utils/razorpay"
import useAppBackNavigation from "@food/hooks/useAppBackNavigation"
import { toast } from "sonner"
import Loader from "@food/components/Loader"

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
                <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 text-center space-y-4">
                    <p className="text-base font-bold text-rose-600">Unable to load booking confirmation</p>
                    <p className="text-xs text-slate-600 max-w-sm break-words">{this.state.error?.message || "Unexpected error"}</p>
                    <button
                        type="button"
                        onClick={() => window.history.back()}
                        className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold"
                    >
                        Go Back
                    </button>
                </div>
            )
        }
        return this.props.children
    }
}
const debugLog = (...args) => {}
const debugWarn = (...args) => {}
const debugError = (...args) => {}

const BOOKING_DRAFT_KEY = "food_dining_booking_draft_v1"

export default function TableBookingConfirmation() {
    return (
        <ConfirmationErrorBoundary>
            <TableBookingConfirmationInner />
        </ConfirmationErrorBoundary>
    )
}

function TableBookingConfirmationInner() {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const goBack = useAppBackNavigation()
    const fallbackDraft = useMemo(() => {
        try {
            const raw = sessionStorage.getItem(BOOKING_DRAFT_KEY)
            return raw ? JSON.parse(raw) : null
        } catch {
            return null
        }
    }, [])
    const resolvedState = location.state || fallbackDraft || {}
    const restaurant = resolvedState.restaurant || (searchParams.get("restaurantId") ? { _id: searchParams.get("restaurantId"), id: searchParams.get("restaurantId"), name: "Restaurant" } : null)
    const guests = resolvedState.guests || Number(searchParams.get("guests")) || 2
    const date = resolvedState.date || searchParams.get("date") || ""
    const timeSlot = resolvedState.timeSlot || searchParams.get("timeSlot") || ""
    const startAt = resolvedState.startAt
    const endAt = resolvedState.endAt
    const tableId = resolvedState.tableId || searchParams.get("tableId") || undefined
    const tableName = resolvedState.tableName || searchParams.get("tableName") || ""
    const bookingFee = resolvedState.bookingFee ?? (Number(searchParams.get("bookingFee")) || 0)
    const policy = resolvedState.policy || {}
    const discount = resolvedState.discount
    const [livePolicy, setLivePolicy] = useState({
        gstRate: Number(policy?.gstRate ?? 5),
        refundWindowMin: Number(policy?.refundWindowMin ?? 120),
        noShowGraceMin: Number(policy?.noShowGraceMin ?? 15)
    })

    useEffect(() => {
        if (Number(bookingFee) > 0) {
            preloadRazorpayScript()
        }
        if (typeof diningAPI?.getPublicDiningSettings === "function") {
            diningAPI.getPublicDiningSettings()
                .then((res) => {
                    const s = res?.data?.data
                    if (s) {
                        setLivePolicy({
                            gstRate: Number(s.gstRate ?? 5),
                            refundWindowMin: Number(s.refundWindowMin ?? 120),
                            noShowGraceMin: Number(s.noShowGraceMin ?? 15)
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
    const [policyType, setPolicyType] = useState("") // 'modification' or 'cancellation'
    const [tempRequest, setTempRequest] = useState("")
    const [tempUser, setTempUser] = useState({ name: "", phone: "" })
    const [user, setUser] = useState(null)
    const [loading, setLoading] = useState(true)
    const [bookingInProgress, setBookingInProgress] = useState(false)

    useEffect(() => {
        if (!restaurant) {
            navigate("/food/user/dining")
            return
        }

        const fetchUser = async () => {
            try {
                const response = await authAPI.getCurrentUser()
                if (response.data.success) {
                    const userData =
                        response?.data?.data?.user ||
                        response?.data?.data ||
                        response?.data?.user ||
                        null
                    setUser(userData)
                }
            } catch (error) {
                debugError("Error fetching user:", error)
                // If not logged in, navigate to sign-in but the ProtectedRoute should handle this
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
                restaurant?._id ||
                restaurant?.id ||
                restaurant?.restaurant?._id ||
                restaurant?.restaurant?.id ||
                restaurant?.restaurantId ||
                null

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
                specialRequest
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
                                    contact: user?.phone || ""
                                },
                                handler: (resp) => finish(resolve, resp),
                                onError: (err) => finish(reject, err || new Error("Payment failed")),
                                onClose: () => finish(reject, new Error("Payment cancelled")),
                            }).catch((err) => finish(reject, err))
                        })
                        const verifyRes = await diningAPI.verifyBookingPayment(created._id, {
                            razorpayOrderId: rzResp.razorpay_order_id || rz.orderId,
                            razorpayPaymentId: rzResp.razorpay_payment_id,
                            razorpaySignature: rzResp.razorpay_signature
                        })
                        const vData = verifyRes?.data?.data || {}
                        if (vData.refunded) {
                            toast.error(vData.message || "Hold expired and payment was refunded.")
                            goBack()
                            return
                        }
                        toast.success("Payment confirmed! Your table is reserved.")
                        try { sessionStorage.removeItem(BOOKING_DRAFT_KEY) } catch {}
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
                } catch {}
                // Navigate to success page with booking details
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
    const formattedDate = Number.isNaN(bookingDate.getTime())
        ? "Today"
        : bookingDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })

    return (
        <AnimatedPage className="bg-slate-50 dark:bg-slate-950 min-h-screen pb-24 transition-colors">
            {/* Header */}
            <div
                style={{ backgroundColor: "var(--user-accent, #DC2626)" }}
                className="text-white px-4 py-4 sticky top-0 z-50 shadow-md"
            >
                <div className="flex items-center gap-3">
                    <button onClick={goBack} className="p-1 hover:bg-white/10 rounded-full transition-colors">
                        <ArrowLeft className="w-6 h-6" />
                    </button>
                    <p className="font-semibold text-sm">Reach the restaurant 15 minutes before your booking time for a hassle-free experience</p>
                </div>
            </div>

            <div className="p-4 space-y-4">
                {/* Booking Summary Card */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 overflow-hidden">
                    <div className="p-4 space-y-4">
                        <div className="flex items-start gap-3">
                            <div className="bg-[#F9F9FB] dark:bg-slate-800 p-2 rounded-xl">
                                <Calendar className="w-5 h-5 text-[var(--user-accent,#DC2626)]" />
                            </div>
                             <div>
                                <p className="font-bold text-gray-900 dark:text-slate-100">{formattedDate} at {timeSlot}</p>
                                <div className="flex flex-wrap items-center gap-2 text-gray-500 dark:text-slate-400 text-sm mt-0.5">
                                    <Users className="w-4 h-4" />
                                    <span>{guests} guests</span>
                                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                                        Table: {tableName || "Auto-assign"}
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-start gap-3 pt-4 border-t border-dashed border-slate-100 dark:border-slate-800">
                            <div className="bg-red-50 dark:bg-red-950/30 p-2 rounded-xl">
                                <MapPin className="w-5 h-5 text-red-500" />
                            </div>
                             <div>
                                <p className="font-bold text-gray-900 dark:text-slate-100">{restaurant.name}</p>
                                 <p className="text-gray-500 dark:text-slate-400 text-xs mt-0.5 line-clamp-1">
                                     {typeof restaurant.location === 'string'
                                         ? restaurant.location
                                         : (restaurant.location?.addressLine1 || restaurant.location?.formattedAddress || restaurant.location?.address || `${restaurant.location?.city || ''}${restaurant.location?.area ? ', ' + restaurant.location.area : ''}`)}
                                 </p>
                            </div>
                        </div>

                    </div>
                </div>

                {/* Special Request */}
                <button 
                    onClick={() => {
                        setTempRequest(specialRequest)
                        setShowRequestModal(true)
                    }}
                    className="w-full bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-slate-100 dark:border-slate-800 flex items-center justify-between group transition-colors"
                >
                    <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-xl transition-colors ${specialRequest ? 'bg-purple-50 dark:bg-purple-950/30' : 'bg-slate-100 dark:bg-slate-800 group-hover:bg-slate-200 dark:group-hover:bg-slate-700'}`}>
                            <Info className={`w-5 h-5 ${specialRequest ? 'text-[#DC2626]' : 'text-slate-600 dark:text-slate-400'}`} />
                        </div>
                        <div className="text-left">
                            <span className="font-bold text-gray-700 dark:text-slate-200 block">
                                {specialRequest ? 'Special Request Added' : 'Add special request'}
                            </span>
                            {specialRequest && (
                                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5 line-clamp-1">{specialRequest}</p>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {specialRequest && (
                            <span className="text-[10px] font-black text-[#DC2626]/40 uppercase tracking-widest">Edit</span>
                        )}
                        <ChevronRight className="w-5 h-5 text-slate-400" />
                    </div>
                </button>

                {/* Preferences Section */}
                <div className="pt-4">
                    <div className="flex items-center gap-4 mb-3">
                        <div className="h-px bg-slate-200 dark:bg-slate-800 flex-1"></div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Guest Preferences</span>
                        <div className="h-px bg-slate-200 dark:bg-slate-800 flex-1"></div>
                    </div>

                    <div className="space-y-2">
                        <button 
                            type="button"
                            onClick={(e) => {
                                e.preventDefault();
                                // Dynamic path based on restaurant slug as requested
                                const targetSlug = restaurant?.slug || restaurant?._id || restaurant?.id || 'restaurant';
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
                                        backTo: "/food/user/dining/book-confirmation"
                                    } 
                                });
                            }}
                             className="w-full bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-slate-100 dark:border-slate-800 flex items-center justify-between active:scale-[0.98] transition-all"
                        >
                            <div className="flex items-start gap-3">
                                <div className="text-[#DC2626] dark:text-purple-400 mt-1">
                                    <Edit2 className="w-5 h-5" />
                                </div>
                                <div className="text-left">
                                    <p className="font-bold text-gray-800 dark:text-slate-100 text-sm">Modification available</p>
                                    <p className="text-xs text-slate-400 dark:text-slate-500">Valid till {timeSlot}, today</p>
                                </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300" />
                        </button>
                    </div>
                </div>

                {/* Details Section */}
                <div className="pt-4 space-y-3">
                    <p className="text-center text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] relative">
                        <span className="bg-[#f8f9fa] dark:bg-slate-950 px-4 z-10 relative">Your Details</span>
                        <div className="absolute top-1/2 left-0 w-full h-[1px] bg-slate-200 dark:bg-slate-800 -z-0"></div>
                    </p>
                     <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-sm border border-slate-100 dark:border-slate-800 flex items-center justify-between transition-colors">
                        <div className="text-left">
                            <p className="font-bold text-gray-900 dark:text-slate-100">{user?.name || "Shailu"}</p>
                            <p className="text-sm text-slate-400 dark:text-slate-500 mt-1">{user?.phone || user?.email || "8090512291"}</p>
                        </div>
                        <button 
                            type="button"
                            onClick={(e) => {
                                e.preventDefault();
                                navigate("/food/user/dining/edit-user", {
                                    state: { restaurant, guests, date, timeSlot, discount, specialRequest, user }
                                });
                            }}
                            className="text-red-500 text-sm font-bold hover:underline"
                        >
                            Edit
                        </button>
                    </div>
                </div>

                {/* Terms and Conditions */}
                <div className="pt-4">
                    <div className="flex items-center gap-4 mb-3">
                        <div className="h-px bg-slate-200 dark:bg-slate-800 flex-1"></div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Terms and Conditions</span>
                        <div className="h-px bg-slate-200 dark:bg-slate-800 flex-1"></div>
                    </div>

                     <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-sm border border-slate-100 dark:border-slate-800 transition-colors">
                        <ul className="space-y-4">
                            {[
                                "Please arrive 15 minutes prior to your reservation time.",
                                "Booking valid for the specified number of guests entered during reservation",
                                "Cover charges upon entry are subject to the discretion of the restaurant",
                                "House rules are to be observed at all times",
                                "Special requests will be accommodated at the restaurant's discretion",
                                "Additional service charges on the bill are at the restaurant's discretion"
                            ].map((term, i) => (
                                 <li key={i} className="flex gap-3">
                                    <div className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600 mt-2 flex-shrink-0"></div>
                                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-medium">{term}</p>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>

                {Number(bookingFee) > 0 && (() => {
                    const total = Math.round((Number(bookingFee) + Number.EPSILON) * 100) / 100
                    const rate = Number(livePolicy.gstRate ?? 5)
                    const base = Math.round(((total / (1 + rate / 100)) + Number.EPSILON) * 100) / 100
                    const gst = Math.round(((total - base) + Number.EPSILON) * 100) / 100
                    const cgst = Math.round(((gst / 2) + Number.EPSILON) * 100) / 100
                    const sgst = Math.round(((gst - cgst) + Number.EPSILON) * 100) / 100
                    const hrsLabel = livePolicy.refundWindowMin >= 60
                        ? `${(livePolicy.refundWindowMin / 60).toFixed(livePolicy.refundWindowMin % 60 === 0 ? 0 : 1)} hour(s)`
                        : `${livePolicy.refundWindowMin} minutes`
                    return (
                        <div className="pt-2 space-y-3">
                            <div className="bg-white dark:bg-[#1a1a1a] rounded-3xl p-5 shadow-sm border border-slate-100 dark:border-white/5 space-y-2 text-xs">
                                <div className="flex justify-between items-center font-bold text-sm text-gray-900 dark:text-white">
                                    <span>Table Booking Advance {tableName ? `(${tableName})` : ""}</span>
                                    <span>₹{total.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                                    <span>Taxable Value</span>
                                    <span>₹{base.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                                    <span>CGST ({(rate / 2).toFixed(2)}%) + SGST ({(rate / 2).toFixed(2)}%)</span>
                                    <span>₹{cgst.toFixed(2)} + ₹{sgst.toFixed(2)}</span>
                                </div>
                                <div className="pt-2 space-y-2">
                                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Payment Option
                                    </p>
                                    <div className="grid grid-cols-2 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setPaymentMethod("razorpay")}
                                            className={`p-2.5 rounded-xl border text-left transition-colors ${
                                                paymentMethod === "razorpay"
                                                    ? "border-[var(--user-accent,#DC2626)] bg-[var(--user-soft-bg,#fff5f5)] dark:bg-red-950/30 text-[var(--user-accent,#DC2626)]"
                                                    : "border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300"
                                            }`}
                                        >
                                            <div className="font-bold text-xs">Pay Online</div>
                                            <div className="text-[10px] opacity-80">Razorpay (UPI / Card)</div>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPaymentMethod("cash")}
                                            className={`p-2.5 rounded-xl border text-left transition-colors ${
                                                paymentMethod === "cash"
                                                    ? "border-[var(--user-accent,#DC2626)] bg-[var(--user-soft-bg,#fff5f5)] dark:bg-red-950/30 text-[var(--user-accent,#DC2626)]"
                                                    : "border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300"
                                            }`}
                                        >
                                            <div className="font-bold text-xs">Pay at Restaurant</div>
                                            <div className="text-[10px] opacity-80">Cash with final bill</div>
                                        </button>
                                    </div>
                                </div>
                                <div className="border-t border-dashed border-slate-200 dark:border-white/10 pt-2 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                                    <p>• Advance is deducted from your final food bill (if food bill is lower, difference is not refunded).</p>
                                    <p>• 100% refund if cancelled ≥ {hrsLabel} before slot or if restaurant/admin cancels.</p>
                                    <p>• No refund for late cancellations or no-shows.</p>
                                    {paymentMethod === "razorpay" && (
                                        <p>• Table held for 10 minutes during online checkout; exiting cancels the hold.</p>
                                    )}
                                </div>
                            </div>
                        </div>
                    )
                })()}
            </div>

             {/* Sticky Action Button */}
            <div className="fixed bottom-0 left-0 w-full bg-white dark:bg-[#0d0d0d] border-t border-slate-100 dark:border-white/5 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] z-50">
                <Button
                    onClick={handleBooking}
                    disabled={bookingInProgress}
                    style={{
                        backgroundImage:
                            "linear-gradient(to right, var(--user-accent, #DC2626), var(--user-primary-dark, #991b1b))"
                    }}
                    className="w-full h-14 text-white font-bold text-lg rounded-2xl transition-all active:scale-[0.98] disabled:opacity-60"
                >
                    {bookingInProgress
                        ? (Number(bookingFee) > 0 && paymentMethod === "razorpay" ? "Processing payment..." : "Confirming...")
                        : (Number(bookingFee) > 0
                            ? (paymentMethod === "cash"
                                ? `Confirm & Pay ₹${Number(bookingFee).toFixed(0)} at Restaurant`
                                : `Pay ₹${Number(bookingFee).toFixed(0)} & Confirm`)
                            : "Confirm your seat")}
                </Button>
            </div>
            {/* Special Request Modal Overlay */}
            {showRequestModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div
                        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
                        onClick={() => setShowRequestModal(false)}
                    />
                    <div className="relative w-full max-w-sm bg-white dark:bg-[#1a1a1a] rounded-3xl shadow-2xl p-6 overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="text-lg font-black text-gray-900 dark:text-white uppercase tracking-tight">Special Request</h3>
                            <button
                                onClick={() => setShowRequestModal(false)}
                                className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                            >
                                <ArrowLeft className="w-4 h-4 rotate-90" />
                            </button>
                        </div>

                        <div className="space-y-4">
                            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                                Let the restaurant know if you have any allergies or special requirements (e.g. Birthday, Anniversary).
                            </p>

                            <textarea
                                value={tempRequest}
                                onChange={(e) => setTempRequest(e.target.value)}
                                placeholder="E.g. I have a peanut allergy, or we are celebrating a birthday..."
                                className="w-full h-32 p-4 rounded-2xl bg-slate-50 dark:bg-[#242424] border border-slate-200 dark:border-white/10 text-sm font-medium text-gray-900 dark:text-gray-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-[#DC2626]/20 focus:border-[#DC2626] transition-all resize-none"
                                autoFocus
                            />

                            <div className="grid grid-cols-2 gap-3 pt-1">
                                <button
                                    onClick={() => setShowRequestModal(false)}
                                    className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-sm uppercase tracking-widest active:scale-95 transition-all"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={() => {
                                        setSpecialRequest(tempRequest)
                                        setShowRequestModal(false)
                                    }}
                                    className="h-12 rounded-xl bg-[#DC2626] text-white font-bold text-sm uppercase tracking-widest shadow-lg shadow-red-200 dark:shadow-none active:scale-95 transition-all"
                                >
                                    Save
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {/* Policy Modal Overlay */}
            {showPolicyModal && (
                <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowPolicyModal(false)} />
                    <div className="relative w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl p-6 overflow-hidden animate-in slide-in-from-bottom duration-300">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-lg font-black text-gray-900 uppercase tracking-tight">
                                {policyType === 'cancellation' ? 'Cancellation Policy' : 'Modification Policy'}
                            </h3>
                            <button onClick={() => setShowPolicyModal(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 text-slate-500">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="space-y-4 py-2">
                            <div className="flex gap-4 p-4 rounded-2xl bg-orange-50 border border-orange-100">
                                <Info className="w-5 h-5 text-orange-500 shrink-0 mt-0.5" />
                                <div className="text-sm font-medium text-orange-800">
                                    {policyType === 'cancellation' 
                                        ? `You can cancel your booking until ${timeSlot} today without any charges.` 
                                        : `You can modify your booking details until ${timeSlot} today for free.`}
                                </div>
                            </div>
                            <div className="space-y-3">
                                <p className="text-xs text-slate-500 font-bold uppercase tracking-widest leading-relaxed">Detailed Terms</p>
                                <ul className="space-y-2">
                                    {[
                                        "Refunds (if any) will be processed within 5-7 business days.",
                                        "Modifications are subject to table availability at the chosen restaurant.",
                                        "Frequent cancellations might lead to temporary booking restrictions.",
                                        "Partial refunds are not applicable for no-shows."
                                    ].map((term, i) => (
                                        <li key={i} className="flex gap-2 text-xs text-slate-600 font-medium">
                                            <div className="w-1 h-1 rounded-full bg-slate-300 mt-1.5 shrink-0" />
                                            {term}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                        <button 
                            onClick={() => setShowPolicyModal(false)}
                            className="w-full mt-6 h-12 rounded-xl bg-slate-900 text-white font-bold text-sm uppercase tracking-widest active:scale-95 transition-all"
                        >
                            Got it
                        </button>
                    </div>
                </div>
            )}

            {/* Edit User Modal Overlay */}
            {showUserModal && (
                <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowUserModal(false)} />
                    <div className="relative w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl p-6 overflow-hidden animate-in slide-in-from-bottom duration-300">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-lg font-black text-gray-900 uppercase tracking-tight">Edit Your Details</h3>
                            <button onClick={() => setShowUserModal(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 text-slate-500">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="space-y-5">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-1">Full Name</label>
                                <input 
                                    type="text"
                                    value={tempUser.name}
                                    onChange={(e) => setTempUser({ ...tempUser, name: e.target.value.replace(/[^a-zA-Z\s]/g, "") })}
                                    className="w-full h-12 px-4 rounded-xl bg-slate-50 border border-slate-100 font-bold text-sm focus:outline-none focus:ring-2 focus:ring-red-500/10 focus:border-red-500 transition-all"
                                    placeholder="Enter your name"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-1">Phone Number</label>
                                <input 
                                    type="tel"
                                    value={tempUser.phone}
                                    onChange={(e) => setTempUser({ ...tempUser, phone: e.target.value })}
                                    className="w-full h-12 px-4 rounded-xl bg-slate-50 border border-slate-100 font-bold text-sm focus:outline-none focus:ring-2 focus:ring-red-500/10 focus:border-red-500 transition-all"
                                    placeholder="Enter phone number"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3 pt-4">
                                <button onClick={() => setShowUserModal(false)} className="h-12 rounded-xl bg-slate-100 text-slate-600 font-bold text-sm uppercase tracking-widest active:scale-95 transition-all">Cancel</button>
                                <button 
                                    onClick={() => {
                                        setUser({ ...user, name: tempUser.name, phone: tempUser.phone })
                                        setShowUserModal(false)
                                    }}
                                    className="h-12 rounded-xl bg-red-500 text-white font-bold text-sm uppercase tracking-widest shadow-lg shadow-red-200 active:scale-95 transition-all"
                                >
                                    Update
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </AnimatedPage>
    )
}

