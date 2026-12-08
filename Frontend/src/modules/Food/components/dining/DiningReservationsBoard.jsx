import { useCallback, useEffect, useMemo, useState } from "react";
import io from "socket.io-client";
import { toast } from "sonner";
import { adminAPI, diningAPI } from "@food/api";
import { API_BASE_URL } from "@food/api/config";
import { printDiningAdvanceBill } from "@food/utils/thermalBillPrinter";
import {
  Calendar,
  Clock,
  Plus,
  RefreshCw,
  Users,
  ArrowRightLeft,
  CheckCircle2,
  XCircle,
  UserCheck,
  UserX,
  Phone,
  Footprints,
  Globe,
  LayoutGrid,
  List,
  Printer,
} from "lucide-react";

const STATUS_BADGE = {
  confirmed: "bg-blue-100 text-blue-800 border-blue-200",
  accepted: "bg-blue-100 text-blue-800 border-blue-200",
  pending: "bg-amber-100 text-amber-800 border-amber-200",
  seated: "bg-emerald-100 text-emerald-800 border-emerald-200",
  "checked-in": "bg-emerald-100 text-emerald-800 border-emerald-200",
  completed: "bg-slate-200 text-slate-700 border-slate-300",
  cancelled: "bg-rose-100 text-rose-700 border-rose-200",
  rejected: "bg-rose-100 text-rose-700 border-rose-200",
  "no-show": "bg-orange-100 text-orange-800 border-orange-200",
};

const SOURCE_ICON = {
  online: Globe,
  phone: Phone,
  "walk-in": Footprints,
};

function getTodayISTString() {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseMinutes24(val) {
  const m = String(val || "").match(/^(\d{1,2}):(\d{2})(?:\s*([ap]m))?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = (m[3] || "").toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  return h * 60 + min;
}

function formatMinLabel(totalMin) {
  const norm = ((totalMin % 1440) + 1440) % 1440;
  const h24 = Math.floor(norm / 60);
  const m = String(norm % 60).padStart(2, "0");
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m} ${period}`;
}

export default function DiningReservationsBoard({ mode = "restaurant", restaurantId = null }) {
  const [date, setDate] = useState(getTodayISTString);
  const [viewMode, setViewMode] = useState("grid"); // 'grid' | 'list'
  const [loading, setLoading] = useState(true);
  const [board, setBoard] = useState({
    restaurantId: null,
    schedule: null,
    dayWindow: null,
    tables: [],
    bookings: [],
  });

  // Walk-in / Phone modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    source: "walk-in",
    guestName: "",
    guestPhone: "",
    guests: 2,
    timeSlot: "19:00",
    tableId: "",
    specialRequest: "",
  });
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Move Table modal
  const [moveTarget, setMoveTarget] = useState(null);
  const [selectedMoveTableId, setSelectedMoveTableId] = useState("");
  const [moving, setMoving] = useState(false);

  const loadBoard = useCallback(async ({ silent = false } = {}) => {
    if (mode === "admin" && !restaurantId) return;
    try {
      if (!silent) setLoading(true);
      const res =
        mode === "admin"
          ? await adminAPI.getDiningBoard(restaurantId, date)
          : await diningAPI.getBoard(date);
      const data = res?.data?.data || {};
      setBoard({
        restaurantId: data.restaurantId || restaurantId,
        schedule: data.schedule || null,
        dayWindow: data.dayWindow || null,
        tables: Array.isArray(data.tables) ? data.tables : [],
        bookings: Array.isArray(data.bookings) ? data.bookings : [],
      });
    } catch (err) {
      if (!silent) toast.error(err?.response?.data?.message || "Failed to load reservations board");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [mode, restaurantId, date]);

  useEffect(() => {
    loadBoard();
  }, [loadBoard]);

  // Live Socket.IO updates (authenticated socket + window event from useRestaurantNotifications + silent fallback poll)
  useEffect(() => {
    const activeRestId = board.restaurantId || restaurantId;
    if (!activeRestId) return;

    const handleRefresh = () => {
      loadBoard({ silent: true });
    };

    window.addEventListener("diningBoardUpdated", handleRefresh);

    const token =
      mode === "admin"
        ? localStorage.getItem("admin_accessToken") || localStorage.getItem("accessToken")
        : localStorage.getItem("restaurant_accessToken") || localStorage.getItem("accessToken");

    const socketUrl = API_BASE_URL.replace(/\/api\/v1\/?$/, "").replace(/\/v1\/?$/, "");
    const socket = io(socketUrl, {
      auth: token ? { token } : undefined,
      transports: ["websocket", "polling"],
      withCredentials: true,
    });

    socket.on("connect", () => {
      socket.emit("join-restaurant", String(activeRestId));
    });

    socket.on("dining_board_updated", handleRefresh);
    socket.on("new_dining_booking", handleRefresh);
    socket.on("diningBookingStatusUpdate", handleRefresh);

    const pollTimer = setInterval(() => {
      loadBoard({ silent: true });
    }, 15000);

    return () => {
      clearInterval(pollTimer);
      window.removeEventListener("diningBoardUpdated", handleRefresh);
      socket.off("dining_board_updated", handleRefresh);
      socket.off("new_dining_booking", handleRefresh);
      socket.off("diningBookingStatusUpdate", handleRefresh);
      socket.disconnect();
    };
  }, [board.restaurantId, restaurantId, mode, loadBoard]);

  const timeColumns = useMemo(() => {
    const dw = board.dayWindow;
    const interval = board.schedule?.slotIntervalMin || 30;
    const openMin = dw?.isOpen && typeof dw.openMin === "number" ? dw.openMin : 11 * 60;
    const closeMin = dw?.isOpen && typeof dw.closeMin === "number" ? dw.closeMin : 23 * 60;
    const cols = [];
    for (let m = openMin; m < closeMin; m += interval) {
      cols.push({ minutes: m, label: formatMinLabel(m) });
    }
    return cols;
  }, [board.dayWindow, board.schedule]);

  const handleStatusChange = async (booking, nextStatus) => {
    try {
      if (mode === "admin") {
        await adminAPI.updateAdminDiningBookingStatus(booking._id, nextStatus);
      } else {
        await diningAPI.updateBookingStatusRestaurant(booking._id, nextStatus);
      }
      toast.success(`Booking ${booking.bookingId} marked as ${nextStatus}`);
      await loadBoard();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update status");
    }
  };

  const handlePrintBill = async (booking) => {
    try {
      await printDiningAdvanceBill(booking);
      if (mode === "admin") {
        await adminAPI.updateAdminDiningBillStatus(booking._id, "printed");
      } else {
        await diningAPI.updateBookingBillStatus(booking._id, "printed");
      }
      toast.success(`Printed ${booking?.bill?.fileName || booking.bookingId}`);
      await loadBoard();
    } catch (err) {
      try {
        if (mode === "admin") {
          await adminAPI.updateAdminDiningBillStatus(booking._id, "failed", err?.message || "Print failed");
        } else {
          await diningAPI.updateBookingBillStatus(booking._id, "failed", err?.message || "Print failed");
        }
      } catch {}
      toast.error(err?.message || "Failed to print receipt");
    }
  };

  const handleCreateStaffBooking = async (e) => {
    e.preventDefault();
    try {
      setSubmittingAdd(true);
      const payload = {
        ...(mode === "admin" ? { restaurantId } : {}),
        source: addForm.source,
        guestName: addForm.guestName.trim(),
        guestPhone: addForm.guestPhone.trim(),
        guests: Number(addForm.guests) || 2,
        date,
        timeSlot: addForm.timeSlot,
        tableId: addForm.tableId || undefined,
        specialRequest: addForm.specialRequest.trim(),
        status: addForm.source === "walk-in" ? "seated" : "confirmed",
      };
      if (mode === "admin") {
        await adminAPI.createAdminDiningBooking(payload);
      } else {
        await diningAPI.createStaffBooking(payload);
      }
      toast.success("Reservation added");
      setShowAddModal(false);
      setAddForm({
        source: "walk-in",
        guestName: "",
        guestPhone: "",
        guests: 2,
        timeSlot: "19:00",
        tableId: "",
        specialRequest: "",
      });
      await loadBoard();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not add reservation");
    } finally {
      setSubmittingAdd(false);
    }
  };

  const handleMoveTable = async () => {
    if (!moveTarget || !selectedMoveTableId) return;
    try {
      setMoving(true);
      if (mode === "admin") {
        await adminAPI.moveAdminDiningBookingTable(moveTarget._id, selectedMoveTableId);
      } else {
        await diningAPI.moveBookingTable(moveTarget._id, selectedMoveTableId);
      }
      toast.success(`Moved ${moveTarget.bookingId} to new table`);
      setMoveTarget(null);
      setSelectedMoveTableId("");
      await loadBoard();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not move table");
    } finally {
      setMoving(false);
    }
  };

  const activeBookings = board.bookings.filter(
    (b) => !["cancelled", "rejected"].includes(b.status)
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 border border-slate-300 rounded-lg px-3 py-1.5 bg-white">
            <Calendar className="w-4 h-4 text-slate-500" />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="text-sm font-medium text-slate-800 outline-none"
            />
          </div>
          <div className="flex rounded-lg border border-slate-300 overflow-hidden text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`px-3 py-1.5 flex items-center gap-1.5 ${
                viewMode === "grid" ? "bg-slate-900 text-white" : "bg-white text-slate-700"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Table Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`px-3 py-1.5 flex items-center gap-1.5 ${
                viewMode === "list" ? "bg-slate-900 text-white" : "bg-white text-slate-700"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List ({board.bookings.length})
            </button>
          </div>
          <button
            type="button"
            onClick={loadBoard}
            className="p-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700"
            title="Refresh Board"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          Walk-in / Phone Booking
        </button>
      </div>

      {/* Time-by-Table Grid */}
      {viewMode === "grid" ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
          {board.tables.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No dining tables configured yet. Configure tables first to use the grid view.
            </div>
          ) : (
            <table className="min-w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2.5 text-left font-bold text-slate-700 border-r border-slate-200 min-w-[140px]">
                    Table
                  </th>
                  {timeColumns.map((col) => (
                    <th
                      key={col.minutes}
                      className="px-2 py-2.5 text-center font-semibold text-slate-600 border-r border-slate-100 min-w-[100px]"
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {board.tables.map((table) => {
                  const tableBookings = activeBookings.filter(
                    (b) => String(b.tableId) === String(table._id)
                  );
                  return (
                    <tr key={table._id} className={!table.active ? "opacity-50 bg-slate-50" : ""}>
                      <td className="sticky left-0 z-10 bg-white px-3 py-3 border-r border-slate-200 font-semibold text-slate-900">
                        <div>{table.name}</div>
                        <div className="text-[11px] font-normal text-slate-500">
                          {table.minSeats}-{table.maxSeats} seats · {table.area || "Main"}
                        </div>
                      </td>
                      {timeColumns.map((col) => {
                        const match = tableBookings.find((b) => {
                          const bMin = parseMinutes24(b.timeSlot);
                          return bMin !== null && Math.abs(bMin - col.minutes) < (board.schedule?.slotIntervalMin || 30);
                        });
                        return (
                          <td
                            key={col.minutes}
                            className="p-1 border-r border-slate-100 align-top h-16"
                          >
                            {match && (
                              <div
                                className={`p-1.5 rounded-lg border text-[11px] leading-tight cursor-pointer ${
                                  STATUS_BADGE[match.status] || STATUS_BADGE.confirmed
                                }`}
                                onClick={() => {
                                  setMoveTarget(match);
                                  setSelectedMoveTableId(String(match.tableId || ""));
                                }}
                                title="Click to move table or update"
                              >
                                <div className="font-bold truncate">
                                  {match.user?.name || match.guestName || "Guest"}
                                </div>
                                <div className="flex items-center justify-between mt-0.5">
                                  <span>{match.guests}p · {match.source}</span>
                                  <span className="uppercase font-semibold">{match.status}</span>
                                </div>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      {/* Reservations List / Action Cards */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
        {board.bookings.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No reservations on {date}.
          </div>
        ) : (
          board.bookings.map((b) => {
            const SrcIcon = SOURCE_ICON[b.source] || Globe;
            const isTerminal = ["completed", "cancelled", "rejected", "no-show"].includes(b.status);
            return (
              <div
                key={b._id}
                className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3 hover:bg-slate-50"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900">
                      {b.user?.name || b.guestName || "Guest"}
                    </span>
                    <span className="text-xs text-slate-500 font-mono">#{b.bookingId}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                        STATUS_BADGE[b.status] || STATUS_BADGE.confirmed
                      }`}
                    >
                      {b.status}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700">
                      <SrcIcon className="w-3 h-3" />
                      {b.source || "online"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {b.timeSlot}
                    </span>
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      {b.guests} guests
                    </span>
                    <span className="font-semibold text-slate-800">
                      Table: {b.tableName || b.table?.name || "Unassigned"}
                    </span>
                    {(b.user?.phone || b.guestPhone) && (
                      <span>{b.user?.phone || b.guestPhone}</span>
                    )}
                    {b.pricing?.totalAmount > 0 && b.payment?.method === "cash" && (
                      <span className="font-semibold text-amber-700">
                        Pay at Restaurant ₹{b.pricing.totalAmount} (Bill: {b.bill?.status || "pending"})
                      </span>
                    )}
                    {b.payment?.status === "paid" && b.pricing?.totalAmount > 0 && (
                      <span className="font-semibold text-emerald-700">
                        Paid ₹{b.pricing.totalAmount} (Bill: {b.bill?.status || "pending"})
                      </span>
                    )}
                    {b.payment?.status === "refunded" && (
                      <span className="font-semibold text-amber-700">Refunded ₹{b.pricing?.totalAmount || 0}</span>
                    )}
                  </div>
                  {b.specialRequest && (
                    <p className="text-xs text-amber-700 bg-amber-50 px-2.5 py-1 rounded inline-block">
                      Note: {b.specialRequest}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {b.pricing?.totalAmount > 0 && (b.payment?.status === "paid" || b.payment?.method === "cash") && (
                    <button
                      type="button"
                      onClick={() => handlePrintBill(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      {b.bill?.status === "printed" ? "Reprint Bill" : "Print Bill"}
                    </button>
                  )}
                  {!isTerminal && (
                    <>
                    {b.status !== "seated" && b.status !== "checked-in" && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(b, "seated")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Seat
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStatusChange(b, "completed")}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Complete
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoveTarget(b);
                        setSelectedMoveTableId(String(b.tableId || ""));
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      Move
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange(b, "no-show")}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-semibold"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      No-Show
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange(b, "cancelled")}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Walk-in / Phone Booking Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateStaffBooking}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">New Walk-in / Phone Reservation</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Source</span>
                <select
                  value={addForm.source}
                  onChange={(e) => setAddForm((p) => ({ ...p, source: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="walk-in">Walk-in</option>
                  <option value="phone">Phone</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Guests</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={addForm.guests}
                  onChange={(e) => setAddForm((p) => ({ ...p, guests: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  required
                />
              </label>
            </div>
            <input
              type="text"
              placeholder="Guest Name"
              value={addForm.guestName}
              onChange={(e) => setAddForm((p) => ({ ...p, guestName: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              required
            />
            <input
              type="tel"
              placeholder="Phone Number (optional)"
              value={addForm.guestPhone}
              onChange={(e) => setAddForm((p) => ({ ...p, guestPhone: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Time (IST)</span>
                <input
                  type="time"
                  value={addForm.timeSlot}
                  onChange={(e) => setAddForm((p) => ({ ...p, timeSlot: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  required
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Table (Auto if empty)</span>
                <select
                  value={addForm.tableId}
                  onChange={(e) => setAddForm((p) => ({ ...p, tableId: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="">Auto-assign smallest</option>
                  {board.tables
                    .filter((t) => t.active)
                    .map((t) => (
                      <option key={t._id} value={t._id}>
                        {t.name} ({t.minSeats}-{t.maxSeats}p)
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <input
              type="text"
              placeholder="Special request (optional)"
              value={addForm.specialRequest}
              onChange={(e) => setAddForm((p) => ({ ...p, specialRequest: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingAdd}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {submittingAdd ? "Saving..." : "Create Booking"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Table Modal */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Move Table for #{moveTarget.bookingId}</h3>
            <p className="text-xs text-slate-600">
              {moveTarget.user?.name || moveTarget.guestName} · {moveTarget.guests} guests · {moveTarget.timeSlot}
            </p>
            <select
              value={selectedMoveTableId}
              onChange={(e) => setSelectedMoveTableId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="">Select destination table</option>
              {board.tables
                .filter((t) => t.active && String(t._id) !== String(moveTarget.tableId))
                .map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.minSeats}-{t.maxSeats}p · {t.area || "Main"})
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleMoveTable}
                disabled={moving || !selectedMoveTableId}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
              >
                {moving ? "Moving..." : "Confirm Move"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
