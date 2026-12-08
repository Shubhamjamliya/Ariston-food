import { useEffect, useState } from "react";
import { adminAPI } from "@food/api";
import { toast } from "sonner";
import DiningReservationsBoard from "@food/components/dining/DiningReservationsBoard";

export default function DiningReservationsBoardPage() {
  const [restaurants, setRestaurants] = useState([]);
  const [selectedId, setSelectedId] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await adminAPI.getDiningRestaurants();
        const list = res?.data?.data?.restaurants || res?.data?.data || res?.data || [];
        const arr = Array.isArray(list) ? list : [];
        setRestaurants(arr);
        if (arr.length > 0) {
          setSelectedId(String(arr[0]._id || arr[0].id));
        }
      } catch (err) {
        toast.error(err?.response?.data?.message || "Failed to load dining restaurants");
      }
    })();
  }, []);

  return (
    <div className="p-4 lg:p-6 space-y-5 bg-slate-50 min-h-screen">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Reservations Board</h1>
          <p className="text-sm text-slate-500 mt-1">
            Live time-by-table grid, walk-in/phone bookings, table moves, and status updates.
          </p>
        </div>
        <select
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 min-w-[240px]"
        >
          {restaurants.map((r) => (
            <option key={r._id || r.id} value={r._id || r.id}>
              {r.restaurantName || r.name || "Restaurant"}
            </option>
          ))}
        </select>
      </div>

      {selectedId ? (
        <DiningReservationsBoard mode="admin" restaurantId={selectedId} />
      ) : (
        <div className="bg-white p-8 rounded-xl border border-slate-200 text-center text-sm text-slate-500">
          Select a dining restaurant to view its live reservations board.
        </div>
      )}
    </div>
  );
}
