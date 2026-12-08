import { useEffect, useState } from "react";
import { adminAPI } from "@food/api";
import { toast } from "sonner";
import {
  Plus,
  Trash2,
  Save,
  Clock,
  CalendarOff,
  AlertTriangle,
  CheckCircle2,
  Power,
  RefreshCw,
} from "lucide-react";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const DEFAULT_WEEKLY_HOURS = DAY_NAMES.map((_, day) => ({
  day,
  isOpen: true,
  openTime: "11:00",
  closeTime: "23:00",
}));

export default function DiningTablesSchedule() {
  const [restaurants, setRestaurants] = useState([]);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingSchedule, setSavingSchedule] = useState(false);

  const [tables, setTables] = useState([]);
  const [newTable, setNewTable] = useState({
    name: "",
    minSeats: 1,
    maxSeats: 4,
    area: "Main Hall",
    bookingFee: 0,
  });
  const [creatingTable, setCreatingTable] = useState(false);

  const [globalSettings, setGlobalSettings] = useState({
    gstRate: 5,
    refundWindowMin: 120,
    noShowGraceMin: 15,
  });
  const [auditLogs, setAuditLogs] = useState([]);
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [editingFeeId, setEditingFeeId] = useState(null);
  const [editingFeeVal, setEditingFeeVal] = useState(0);

  const [schedule, setSchedule] = useState({
    weeklyHours: DEFAULT_WEEKLY_HOURS,
    slotIntervalMin: 30,
    diningDurationMin: 90,
    bufferMin: 15,
    cutoffMin: 30,
    advanceDays: 14,
    maxActiveBookingsPerUser: 3,
    holidays: [],
  });
  const [newHoliday, setNewHoliday] = useState({ date: "", reason: "" });

  // Disable table conflict modal state
  const [reassignPrompt, setReassignPrompt] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const res = await adminAPI.getDiningRestaurants();
        const list = res?.data?.data?.restaurants || res?.data?.data || res?.data || [];
        const arr = Array.isArray(list) ? list : [];
        setRestaurants(arr);
        if (arr.length > 0) {
          setSelectedRestaurantId(String(arr[0]._id || arr[0].id));
        }
        try {
          const gRes = await adminAPI.getDiningSettings();
          const gData = gRes?.data?.data || {};
          if (gData.settings) {
            setGlobalSettings({
              gstRate: gData.settings.gstRate ?? 5,
              refundWindowMin: gData.settings.refundWindowMin ?? 120,
              noShowGraceMin: gData.settings.noShowGraceMin ?? 15,
            });
          }
          if (Array.isArray(gData.auditLogs)) setAuditLogs(gData.auditLogs);
        } catch {}
      } catch (err) {
        toast.error(err?.response?.data?.message || "Failed to load dining restaurants");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const fetchRestaurantConfig = async (restId) => {
    if (!restId) return;
    try {
      setLoading(true);
      const [tablesRes, schedRes] = await Promise.all([
        adminAPI.getDiningTables(restId),
        adminAPI.getDiningSchedule(restId),
      ]);
      const tList = tablesRes?.data?.data || [];
      setTables(Array.isArray(tList) ? tList : []);

      const s = schedRes?.data?.data || {};
      setSchedule({
        weeklyHours:
          Array.isArray(s.weeklyHours) && s.weeklyHours.length === 7
            ? s.weeklyHours
            : DEFAULT_WEEKLY_HOURS,
        slotIntervalMin: s.slotIntervalMin ?? 30,
        diningDurationMin: s.diningDurationMin ?? 90,
        bufferMin: s.bufferMin ?? 15,
        cutoffMin: s.cutoffMin ?? 30,
        advanceDays: s.advanceDays ?? 14,
        maxActiveBookingsPerUser: s.maxActiveBookingsPerUser ?? 3,
        holidays: Array.isArray(s.holidays) ? s.holidays : [],
      });
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load restaurant table configuration");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRestaurantId) {
      fetchRestaurantConfig(selectedRestaurantId);
    }
  }, [selectedRestaurantId]);

  const handleAddTable = async (e) => {
    e.preventDefault();
    if (!selectedRestaurantId || !newTable.name.trim()) {
      toast.error("Table name is required");
      return;
    }
    try {
      setCreatingTable(true);
      await adminAPI.createDiningTable(selectedRestaurantId, {
        name: newTable.name.trim(),
        minSeats: Number(newTable.minSeats) || 1,
        maxSeats: Number(newTable.maxSeats) || 4,
        area: newTable.area.trim() || "Main Hall",
        bookingFee: Math.max(0, Number(newTable.bookingFee) || 0),
        active: true,
      });
      toast.success(`Table "${newTable.name.trim()}" added`);
      setNewTable({ name: "", minSeats: 1, maxSeats: 4, area: newTable.area, bookingFee: 0 });
      await fetchRestaurantConfig(selectedRestaurantId);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to create table");
    } finally {
      setCreatingTable(false);
    }
  };

  const handleToggleTable = async (table, extra = {}) => {
    const nextActive = !table.active;
    try {
      await adminAPI.updateDiningTable(selectedRestaurantId, table._id, {
        active: nextActive,
        ...extra,
      });
      toast.success(`Table "${table.name}" ${nextActive ? "enabled" : "disabled"}`);
      setReassignPrompt(null);
      await fetchRestaurantConfig(selectedRestaurantId);
    } catch (err) {
      const data = err?.response?.data;
      if (err?.response?.status === 409 && data?.code === "TABLE_HAS_FUTURE_BOOKINGS") {
        setReassignPrompt({
          table,
          futureBookingsCount: data.futureBookingsCount,
          message: data.message,
        });
      } else {
        toast.error(data?.message || "Failed to update table");
      }
    }
  };

  const handleDeleteTable = async (table) => {
    try {
      await adminAPI.deleteDiningTable(selectedRestaurantId, table._id);
      toast.success(`Table "${table.name}" deleted`);
      await fetchRestaurantConfig(selectedRestaurantId);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Cannot delete table");
    }
  };

  const handleSaveSchedule = async () => {
    if (!selectedRestaurantId) return;
    try {
      setSavingSchedule(true);
      await adminAPI.saveDiningSchedule(selectedRestaurantId, schedule);
      toast.success("Dining schedule saved");
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save schedule");
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleAddHoliday = () => {
    if (!newHoliday.date) {
      toast.error("Select a holiday date");
      return;
    }
    if (schedule.holidays.some((h) => h.date === newHoliday.date)) {
      toast.error("Holiday date already added");
      return;
    }
    setSchedule((prev) => ({
      ...prev,
      holidays: [...prev.holidays, { date: newHoliday.date, reason: newHoliday.reason.trim() }],
    }));
    setNewHoliday({ date: "", reason: "" });
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 bg-slate-50 min-h-screen">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dining Tables & Schedule</h1>
          <p className="text-sm text-slate-500 mt-1">
            Configure physical tables, weekly IST hours, slot intervals, buffers, and holidays.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedRestaurantId}
            onChange={(e) => setSelectedRestaurantId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 min-w-[240px]"
          >
            {restaurants.map((r) => (
              <option key={r._id || r.id} value={r._id || r.id}>
                {r.restaurantName || r.name || "Restaurant"}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => fetchRestaurantConfig(selectedRestaurantId)}
            className="p-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Tables Section */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Tables ({tables.length})</h2>
            <p className="text-xs text-slate-500">
              Bookings auto-assign the smallest active table that fits the party size. No table merging.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddTable} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end bg-slate-50 p-4 rounded-xl border border-slate-200">
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Table Name</span>
            <input
              type="text"
              placeholder="e.g. T1, Patio-2"
              value={newTable.name}
              onChange={(e) => setNewTable((p) => ({ ...p, name: e.target.value }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              required
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Min Seats</span>
            <input
              type="number"
              min={1}
              max={30}
              placeholder="Min Seats"
              value={newTable.minSeats}
              onChange={(e) => setNewTable((p) => ({ ...p, minSeats: e.target.value }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              required
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Max Seats</span>
            <input
              type="number"
              min={1}
              max={30}
              placeholder="Max Seats"
              value={newTable.maxSeats}
              onChange={(e) => setNewTable((p) => ({ ...p, maxSeats: e.target.value }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              required
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Area / Section</span>
            <input
              type="text"
              placeholder="e.g. Main Hall, Rooftop"
              value={newTable.area}
              onChange={(e) => setNewTable((p) => ({ ...p, area: e.target.value }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Booking Fee (₹, 0=Free)</span>
            <input
              type="number"
              min={0}
              step="1"
              placeholder="0"
              value={newTable.bookingFee}
              onChange={(e) => setNewTable((p) => ({ ...p, bookingFee: e.target.value }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={creatingTable || !selectedRestaurantId}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 h-[38px] rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Add Table
          </button>
        </form>

        {tables.length === 0 ? (
          <div className="text-center py-8 text-sm text-slate-500 border border-dashed border-slate-300 rounded-xl">
            No tables configured yet. Add tables above to enable live online availability.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-xs uppercase">
                  <th className="py-2.5 px-3">Table</th>
                  <th className="py-2.5 px-3">Area</th>
                  <th className="py-2.5 px-3">Capacity</th>
                  <th className="py-2.5 px-3">Booking Fee (GST incl.)</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tables.map((t) => (
                  <tr key={t._id} className="hover:bg-slate-50">
                    <td className="py-3 px-3 font-semibold text-slate-900">{t.name}</td>
                    <td className="py-3 px-3 text-slate-600">{t.area || "Main Hall"}</td>
                    <td className="py-3 px-3 text-slate-700">
                      {t.minSeats} – {t.maxSeats} guests
                    </td>
                    <td className="py-3 px-3">
                      {editingFeeId === t._id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            value={editingFeeVal}
                            onChange={(e) => setEditingFeeVal(e.target.value)}
                            className="w-20 px-2 py-1 rounded border border-slate-300 text-xs"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await adminAPI.updateDiningTable(selectedRestaurantId, t._id, {
                                  bookingFee: Math.max(0, Number(editingFeeVal) || 0),
                                });
                                toast.success(`Updated booking fee for ${t.name}`);
                                setEditingFeeId(null);
                                await fetchRestaurantConfig(selectedRestaurantId);
                              } catch (err) {
                                toast.error(err?.response?.data?.message || "Failed to update fee");
                              }
                            }}
                            className="px-2 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingFeeId(null)}
                            className="px-2 py-1 rounded border border-slate-300 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFeeId(t._id);
                            setEditingFeeVal(Number(t.bookingFee || 0));
                          }}
                          className="text-xs font-semibold text-slate-800 hover:underline"
                          title="Click to edit booking fee"
                        >
                          {Number(t.bookingFee || 0) > 0 ? `₹${Number(t.bookingFee)}` : "Free (₹0)"}
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          t.active
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {t.active ? <CheckCircle2 className="w-3 h-3" /> : <Power className="w-3 h-3" />}
                        {t.active ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => handleToggleTable(t)}
                        className="px-2.5 py-1 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {t.active ? "Disable" : "Enable"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTable(t)}
                        className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 inline-flex items-center"
                        title="Delete Table"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Schedule & Rules Section */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Clock className="w-5 h-5 text-slate-700" />
              Schedule & Booking Rules (IST)
            </h2>
            <p className="text-xs text-slate-500">
              Past-midnight hours supported automatically (e.g. Open 18:00, Close 02:00).
            </p>
          </div>
          <button
            type="button"
            onClick={handleSaveSchedule}
            disabled={savingSchedule || !selectedRestaurantId}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {savingSchedule ? "Saving..." : "Save Schedule"}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Slot Interval (min)</span>
            <input
              type="number"
              min={15}
              max={120}
              step={15}
              value={schedule.slotIntervalMin}
              onChange={(e) => setSchedule((p) => ({ ...p, slotIntervalMin: Number(e.target.value) }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Dining Duration (min)</span>
            <input
              type="number"
              min={30}
              max={360}
              step={15}
              value={schedule.diningDurationMin}
              onChange={(e) => setSchedule((p) => ({ ...p, diningDurationMin: Number(e.target.value) }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Turnover Buffer (min)</span>
            <input
              type="number"
              min={0}
              max={120}
              step={5}
              value={schedule.bufferMin}
              onChange={(e) => setSchedule((p) => ({ ...p, bufferMin: Number(e.target.value) }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Booking Cutoff (min)</span>
            <input
              type="number"
              min={0}
              max={1440}
              value={schedule.cutoffMin}
              onChange={(e) => setSchedule((p) => ({ ...p, cutoffMin: Number(e.target.value) }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Advance Limit (days)</span>
            <input
              type="number"
              min={1}
              max={90}
              value={schedule.advanceDays}
              onChange={(e) => setSchedule((p) => ({ ...p, advanceDays: Number(e.target.value) }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Max Active / User</span>
            <input
              type="number"
              min={1}
              max={20}
              value={schedule.maxActiveBookingsPerUser}
              onChange={(e) =>
                setSchedule((p) => ({ ...p, maxActiveBookingsPerUser: Number(e.target.value) }))
              }
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        </div>

        {/* Weekly Hours */}
        <div className="space-y-2">
          <h3 className="text-sm font-bold text-slate-800">Weekly Operating Hours</h3>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {schedule.weeklyHours.map((wh, idx) => (
              <div key={wh.day} className="grid grid-cols-1 sm:grid-cols-4 items-center gap-3 px-4 py-2.5 bg-white">
                <div className="font-medium text-slate-800">{DAY_NAMES[wh.day]}</div>
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wh.isOpen}
                    onChange={(e) => {
                      const next = [...schedule.weeklyHours];
                      next[idx] = { ...wh, isOpen: e.target.checked };
                      setSchedule((p) => ({ ...p, weeklyHours: next }));
                    }}
                    className="rounded border-slate-300"
                  />
                  {wh.isOpen ? "Open" : "Closed"}
                </label>
                <input
                  type="time"
                  disabled={!wh.isOpen}
                  value={wh.openTime}
                  onChange={(e) => {
                    const next = [...schedule.weeklyHours];
                    next[idx] = { ...wh, openTime: e.target.value };
                    setSchedule((p) => ({ ...p, weeklyHours: next }));
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm disabled:opacity-40"
                />
                <input
                  type="time"
                  disabled={!wh.isOpen}
                  value={wh.closeTime}
                  onChange={(e) => {
                    const next = [...schedule.weeklyHours];
                    next[idx] = { ...wh, closeTime: e.target.value };
                    setSchedule((p) => ({ ...p, weeklyHours: next }));
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm disabled:opacity-40"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Holidays */}
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <CalendarOff className="w-4 h-4 text-rose-500" />
            Holidays / Blackout Dates
          </h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="date"
              value={newHoliday.date}
              onChange={(e) => setNewHoliday((p) => ({ ...p, date: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              type="text"
              placeholder="Reason (optional)"
              value={newHoliday.reason}
              onChange={(e) => setNewHoliday((p) => ({ ...p, reason: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm min-w-[220px]"
            />
            <button
              type="button"
              onClick={handleAddHoliday}
              className="px-3 py-2 rounded-lg bg-slate-800 text-white text-sm font-medium hover:bg-slate-700"
            >
              Add Holiday
            </button>
          </div>
          {schedule.holidays.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {schedule.holidays.map((h) => (
                <span
                  key={h.date}
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium"
                >
                  {h.date}
                  {h.reason ? ` — ${h.reason}` : ""}
                  <button
                    type="button"
                    onClick={() =>
                      setSchedule((p) => ({
                        ...p,
                        holidays: p.holidays.filter((x) => x.date !== h.date),
                      }))
                    }
                    className="hover:text-rose-950 font-bold"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Global Paid Booking GST, Refund & No-Show Policy (Admin Only) */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Paid Table Booking GST & Refund Rules</h2>
            <p className="text-xs text-slate-500">
              Separate from food GST. Booking fee is GST-inclusive (split equally into CGST & SGST) and deducted from the final food bill.
            </p>
          </div>
          <button
            type="button"
            disabled={savingGlobal}
            onClick={async () => {
              try {
                setSavingGlobal(true);
                const res = await adminAPI.saveDiningSettings(globalSettings);
                const d = res?.data?.data || {};
                if (d.settings) setGlobalSettings(d.settings);
                if (Array.isArray(d.auditLogs)) setAuditLogs(d.auditLogs);
                toast.success("Paid booking settings saved");
              } catch (err) {
                toast.error(err?.response?.data?.message || "Failed to save settings");
              } finally {
                setSavingGlobal(false);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {savingGlobal ? "Saving..." : "Save Policy & GST"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Table Booking GST Rate (%, 0–28)</span>
            <input
              type="number"
              min={0}
              max={28}
              step="0.5"
              value={globalSettings.gstRate}
              onChange={(e) => setGlobalSettings((p) => ({ ...p, gstRate: Number(e.target.value) }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Customer Refund Window (min before slot)</span>
            <input
              type="number"
              min={0}
              max={10080}
              value={globalSettings.refundWindowMin}
              onChange={(e) => setGlobalSettings((p) => ({ ...p, refundWindowMin: Number(e.target.value) }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">No-Show Grace Period (min after start)</span>
            <input
              type="number"
              min={0}
              max={180}
              value={globalSettings.noShowGraceMin}
              onChange={(e) => setGlobalSettings((p) => ({ ...p, noShowGraceMin: Number(e.target.value) }))}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
        </div>

        {auditLogs.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase text-slate-500">Settings Change Audit Log</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="py-2 px-3">When</th>
                    <th className="py-2 px-3">Admin</th>
                    <th className="py-2 px-3">Setting</th>
                    <th className="py-2 px-3">Old</th>
                    <th className="py-2 px-3">New</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.slice(0, 10).map((log) => (
                    <tr key={log._id}>
                      <td className="py-2 px-3 text-slate-500">
                        {new Date(log.changedAt).toLocaleString("en-IN")}
                      </td>
                      <td className="py-2 px-3 text-slate-700">{log.changedByEmail || log.changedByAdminId}</td>
                      <td className="py-2 px-3 font-semibold">{log.settingKey}</td>
                      <td className="py-2 px-3 text-slate-600">{String(log.oldValue)}</td>
                      <td className="py-2 px-3 font-bold text-emerald-700">{String(log.newValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Reassign Future Bookings Modal when disabling table */}
      {reassignPrompt && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-lg font-bold text-slate-900">Upcoming Bookings on {reassignPrompt.table.name}</h3>
                <p className="text-sm text-slate-600 mt-1">{reassignPrompt.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReassignPrompt(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Keep Active
              </button>
              <button
                type="button"
                onClick={() => handleToggleTable(reassignPrompt.table, { autoReassign: true })}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold"
              >
                Auto-Reassign & Disable
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
