// Web: components/dining/DiningReservationsBoard.jsx (restaurant mode; the admin mode is not part of this app).
// Same API calls, live updates, grid, list, actions, popups and texts.
// Native: <input type="date|time"> -> DateTimePicker, <select> -> the app's Select, <table> -> a fixed table column
// beside a horizontally scrolling time grid. Colours follow restaurantTheme.css.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import io from 'socket.io-client';
import {
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Footprints,
  Globe,
  LayoutGrid,
  List,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  UserCheck,
  Users,
  UserX,
  XCircle,
} from 'lucide-react-native';
import { toast } from '@/lib/toast';
import { Dialog, Text, TextInput } from '@/native/ui';
import { colors, restaurantTheme, shadow, sp } from '@/theme';
import { diningAPI } from '@food/api';
import { API_BASE_URL } from '@food/api/config';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@food/components/ui/select';
import { printDiningAdvanceBill } from '@food/utils/thermalBillPrinter';

const BLUE = { bg: colors.blue[100], fg: colors.blue[800], border: colors.blue[200] };
const GREEN = { bg: colors.emerald[100], fg: colors.emerald[800], border: colors.emerald[200] };
const RED = { bg: colors.rose[100], fg: colors.rose[700], border: colors.rose[200] };

const STATUS_BADGE = {
  confirmed: BLUE,
  accepted: BLUE,
  pending: { bg: colors.amber[100], fg: colors.amber[800], border: colors.amber[200] },
  seated: GREEN,
  'checked-in': GREEN,
  completed: { bg: colors.slate[200], fg: colors.slate[700], border: colors.slate[300] },
  cancelled: RED,
  rejected: RED,
  'no-show': { bg: colors.orange[100], fg: colors.orange[800], border: colors.orange[200] },
};

const SOURCE_ICON = { online: Globe, phone: Phone, 'walk-in': Footprints };

const AUTO_TABLE = 'auto';
const EMPTY_FORM = { source: 'walk-in', guestName: '', guestPhone: '', guests: '2', timeSlot: '19:00', tableId: '', specialRequest: '' };

const ROW_HEIGHT = 64;
const HEAD_HEIGHT = 36;
const COL_WIDTH = 100;

const pad = (n) => String(n).padStart(2, '0');

function getTodayISTString() {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}`;
}

function parseMinutes24(val) {
  const m = String(val || '').match(/^(\d{1,2}):(\d{2})(?:\s*([ap]m))?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h * 60 + min;
}

function formatMinLabel(totalMin) {
  const norm = ((totalMin % 1440) + 1440) % 1440;
  const h24 = Math.floor(norm / 60);
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(norm % 60)} ${period}`;
}

const toDate = (ymd) => {
  const [y, m, d] = String(ymd).split('-').map(Number);
  return new Date(y, m - 1, d);
};
const toYMD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTime = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  const d = new Date();
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
};

const guestNameOf = (b) => b.user?.name || b.guestName || 'Guest';

function Badge({ tone, children }) {
  return (
    <View style={[styles.badge, { backgroundColor: tone.bg, borderColor: tone.border }]}>
      <Text style={[styles.badgeText, { color: tone.fg }]}>{children}</Text>
    </View>
  );
}

function ActionButton({ icon: Icon, label, bg, border, fg, onPress }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.action, { backgroundColor: bg, borderColor: border || bg }, pressed && { opacity: 0.7 }]}>
      <Icon size={14} color={fg} />
      <Text style={[styles.actionText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export default function DiningReservationsBoard() {
  const [date, setDate] = useState(getTodayISTString);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'list'
  const [loading, setLoading] = useState(true);
  const [board, setBoard] = useState({ restaurantId: null, schedule: null, dayWindow: null, tables: [], bookings: [] });

  // Walk-in / Phone modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [addForm, setAddForm] = useState(EMPTY_FORM);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Move Table modal
  const [moveTarget, setMoveTarget] = useState(null);
  const [selectedMoveTableId, setSelectedMoveTableId] = useState('');
  const [moving, setMoving] = useState(false);

  const loadBoard = useCallback(
    async ({ silent = false } = {}) => {
      try {
        if (!silent) setLoading(true);
        const res = await diningAPI.getBoard(date);
        const data = res?.data?.data || {};
        setBoard({
          restaurantId: data.restaurantId || null,
          schedule: data.schedule || null,
          dayWindow: data.dayWindow || null,
          tables: Array.isArray(data.tables) ? data.tables : [],
          bookings: Array.isArray(data.bookings) ? data.bookings : [],
        });
      } catch (err) {
        if (!silent) toast.error(err?.response?.data?.message || 'Failed to load reservations board');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [date],
  );

  useEffect(() => {
    loadBoard();
  }, [loadBoard]);

  // Live Socket.IO updates (authenticated socket + window event from useRestaurantNotifications + silent fallback poll)
  useEffect(() => {
    const activeRestId = board.restaurantId;
    if (!activeRestId) return undefined;

    const handleRefresh = () => {
      loadBoard({ silent: true });
    };
    window.addEventListener('diningBoardUpdated', handleRefresh);

    const token = localStorage.getItem('restaurant_accessToken') || localStorage.getItem('accessToken');
    const socketUrl = API_BASE_URL.replace(/\/api\/v1\/?$/, '').replace(/\/v1\/?$/, '');
    const socket = io(socketUrl, {
      auth: token ? { token } : undefined,
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });
    socket.on('connect', () => {
      socket.emit('join-restaurant', String(activeRestId));
    });
    socket.on('dining_board_updated', handleRefresh);
    socket.on('new_dining_booking', handleRefresh);
    socket.on('diningBookingStatusUpdate', handleRefresh);

    const pollTimer = setInterval(handleRefresh, 15000);

    return () => {
      clearInterval(pollTimer);
      window.removeEventListener('diningBoardUpdated', handleRefresh);
      socket.off('dining_board_updated', handleRefresh);
      socket.off('new_dining_booking', handleRefresh);
      socket.off('diningBookingStatusUpdate', handleRefresh);
      socket.disconnect();
    };
  }, [board.restaurantId, loadBoard]);

  const timeColumns = useMemo(() => {
    const dw = board.dayWindow;
    const interval = board.schedule?.slotIntervalMin || 30;
    const openMin = dw?.isOpen && typeof dw.openMin === 'number' ? dw.openMin : 11 * 60;
    const closeMin = dw?.isOpen && typeof dw.closeMin === 'number' ? dw.closeMin : 23 * 60;
    const cols = [];
    for (let m = openMin; m < closeMin; m += interval) cols.push({ minutes: m, label: formatMinLabel(m) });
    return cols;
  }, [board.dayWindow, board.schedule]);

  const handleStatusChange = async (booking, nextStatus) => {
    try {
      await diningAPI.updateBookingStatusRestaurant(booking._id, nextStatus);
      toast.success(`Booking ${booking.bookingId} marked as ${nextStatus}`);
      await loadBoard();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update status');
    }
  };

  const handlePrintBill = async (booking) => {
    try {
      await printDiningAdvanceBill(booking, { share: true });
      await diningAPI.updateBookingBillStatus(booking._id, 'printed');
      toast.success(`Printed ${booking?.bill?.fileName || booking.bookingId}`);
      await loadBoard();
    } catch (err) {
      try {
        await diningAPI.updateBookingBillStatus(booking._id, 'failed', err?.message || 'Print failed');
      } catch {
        // the bill status stays as it was
      }
      toast.error(err?.message || 'Failed to print receipt');
    }
  };

  const setField = (key, value) => setAddForm((p) => ({ ...p, [key]: value }));

  const handleCreateStaffBooking = async () => {
    // web: the form's `required` fields
    if (!addForm.guestName.trim()) {
      toast.error('Please enter the guest name');
      return;
    }
    const guests = Number(addForm.guests);
    if (!(guests >= 1 && guests <= 30)) {
      toast.error('Guests must be between 1 and 30');
      return;
    }
    try {
      setSubmittingAdd(true);
      await diningAPI.createStaffBooking({
        source: addForm.source,
        guestName: addForm.guestName.trim(),
        guestPhone: addForm.guestPhone.trim(),
        guests,
        date,
        timeSlot: addForm.timeSlot,
        tableId: addForm.tableId || undefined,
        specialRequest: addForm.specialRequest.trim(),
        status: addForm.source === 'walk-in' ? 'seated' : 'confirmed',
      });
      toast.success('Reservation added');
      setShowAddModal(false);
      setAddForm(EMPTY_FORM);
      await loadBoard();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not add reservation');
    } finally {
      setSubmittingAdd(false);
    }
  };

  const openMove = (booking) => {
    setMoveTarget(booking);
    setSelectedMoveTableId(String(booking.tableId || ''));
  };

  const handleMoveTable = async () => {
    if (!moveTarget || !selectedMoveTableId) return;
    try {
      setMoving(true);
      await diningAPI.moveBookingTable(moveTarget._id, selectedMoveTableId);
      toast.success(`Moved ${moveTarget.bookingId} to new table`);
      setMoveTarget(null);
      setSelectedMoveTableId('');
      await loadBoard();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not move table');
    } finally {
      setMoving(false);
    }
  };

  const activeBookings = board.bookings.filter((b) => !['cancelled', 'rejected'].includes(b.status));
  const slotMinutes = board.schedule?.slotIntervalMin || 30;
  const moveTables = board.tables.filter((t) => t.active && String(t._id) !== String(moveTarget?.tableId));

  return (
    <View style={{ gap: sp(4) }}>
      {/* Toolbar */}
      <View style={[styles.card, styles.toolbar]}>
        <View style={styles.wrapRow}>
          <Pressable onPress={() => setShowDatePicker(true)} style={styles.dateBtn}>
            <Calendar size={16} color={colors.slate[500]} />
            <Text style={styles.dateText}>{date}</Text>
          </Pressable>
          <View style={styles.segment}>
            <Pressable onPress={() => setViewMode('grid')} style={[styles.segBtn, viewMode === 'grid' && styles.segOn]}>
              <LayoutGrid size={14} color={viewMode === 'grid' ? colors.white : colors.slate[700]} />
              <Text style={[styles.segText, viewMode === 'grid' && styles.segTextOn]}>Table Grid</Text>
            </Pressable>
            <Pressable onPress={() => setViewMode('list')} style={[styles.segBtn, viewMode === 'list' && styles.segOn]}>
              <List size={14} color={viewMode === 'list' ? colors.white : colors.slate[700]} />
              <Text style={[styles.segText, viewMode === 'list' && styles.segTextOn]}>{`List (${board.bookings.length})`}</Text>
            </Pressable>
          </View>
          <Pressable onPress={() => loadBoard()} accessibilityLabel="Refresh Board" style={styles.refreshBtn}>
            {loading ? <ActivityIndicator size={16} color={colors.slate[700]} /> : <RefreshCw size={16} color={colors.slate[700]} />}
          </Pressable>
        </View>
        <Pressable onPress={() => setShowAddModal(true)} style={styles.addBtn}>
          <Plus size={16} color={colors.white} />
          <Text style={styles.addText}>Walk-in / Phone Booking</Text>
        </Pressable>
      </View>

      {showDatePicker ? (
        <DateTimePicker
          value={toDate(date)}
          mode="date"
          onValueChange={(_event, picked) => {
            setShowDatePicker(false);
            if (picked) setDate(toYMD(picked));
          }}
          onDismiss={() => setShowDatePicker(false)}
        />
      ) : null}

      {/* Time-by-Table Grid */}
      {viewMode === 'grid' ? (
        <View style={[styles.card, styles.clip]}>
          {board.tables.length === 0 ? (
            <Text style={styles.empty}>No dining tables configured yet. Configure tables first to use the grid view.</Text>
          ) : (
            <View style={styles.gridRow}>
              <View style={styles.tableCol}>
                <View style={styles.headCell}>
                  <Text style={styles.headTableText}>Table</Text>
                </View>
                {board.tables.map((table) => (
                  <View key={table._id} style={[styles.tableCell, !table.active && styles.inactive]}>
                    <Text style={styles.tableName} numberOfLines={1}>
                      {table.name}
                    </Text>
                    <Text style={styles.tableMeta} numberOfLines={2}>
                      {`${table.minSeats}-${table.maxSeats} seats · ${table.area || 'Main'}`}
                    </Text>
                  </View>
                ))}
              </View>
              <ScrollView horizontal nestedScrollEnabled style={styles.gridScroll}>
                <View>
                  <View style={styles.gridLine}>
                    {timeColumns.map((col) => (
                      <View key={col.minutes} style={styles.headSlot}>
                        <Text style={styles.headSlotText}>{col.label}</Text>
                      </View>
                    ))}
                  </View>
                  {board.tables.map((table) => {
                    const tableBookings = activeBookings.filter((b) => String(b.tableId) === String(table._id));
                    return (
                      <View key={table._id} style={[styles.gridLine, !table.active && styles.inactive]}>
                        {timeColumns.map((col) => {
                          const match = tableBookings.find((b) => {
                            const bMin = parseMinutes24(b.timeSlot);
                            return bMin !== null && Math.abs(bMin - col.minutes) < slotMinutes;
                          });
                          const tone = match ? STATUS_BADGE[match.status] || STATUS_BADGE.confirmed : null;
                          return (
                            <View key={col.minutes} style={styles.slotCell}>
                              {match ? (
                                <Pressable onPress={() => openMove(match)} style={[styles.chip, { backgroundColor: tone.bg, borderColor: tone.border }]}>
                                  <Text style={[styles.chipName, { color: tone.fg }]} numberOfLines={1}>
                                    {guestNameOf(match)}
                                  </Text>
                                  <Text style={[styles.chipMeta, { color: tone.fg }]} numberOfLines={1}>
                                    {`${match.guests}p · ${match.source}`}
                                  </Text>
                                  <Text style={[styles.chipStatus, { color: tone.fg }]} numberOfLines={1}>
                                    {String(match.status || '').toUpperCase()}
                                  </Text>
                                </Pressable>
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          )}
        </View>
      ) : null}

      {/* Reservations List / Action Cards */}
      <View style={[styles.card, styles.clip]}>
        {board.bookings.length === 0 ? (
          <Text style={styles.empty}>{`No reservations on ${date}.`}</Text>
        ) : (
          board.bookings.map((b, index) => {
            const SrcIcon = SOURCE_ICON[b.source] || Globe;
            const isTerminal = ['completed', 'cancelled', 'rejected', 'no-show'].includes(b.status);
            const phone = b.user?.phone || b.guestPhone;
            const total = b.pricing?.totalAmount;
            return (
              <View key={b._id} style={[styles.booking, index > 0 && styles.divider]}>
                <View style={styles.wrapRowSm}>
                  <Text style={styles.guest}>{guestNameOf(b)}</Text>
                  <Text style={styles.bookingId}>{`#${b.bookingId}`}</Text>
                  <Badge tone={STATUS_BADGE[b.status] || STATUS_BADGE.confirmed}>{b.status}</Badge>
                  <View style={styles.sourcePill}>
                    <SrcIcon size={12} color={colors.slate[700]} />
                    <Text style={styles.sourceText}>{b.source || 'online'}</Text>
                  </View>
                </View>
                <View style={styles.meta}>
                  <View style={styles.metaItem}>
                    <Clock size={14} color={colors.slate[600]} />
                    <Text style={styles.metaText}>{b.timeSlot}</Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Users size={14} color={colors.slate[600]} />
                    <Text style={styles.metaText}>{`${b.guests} guests`}</Text>
                  </View>
                  <Text style={[styles.metaText, styles.metaStrong]}>{`Table: ${b.tableName || b.table?.name || 'Unassigned'}`}</Text>
                  {phone ? <Text style={styles.metaText}>{phone}</Text> : null}
                  {total > 0 && b.payment?.method === 'cash' ? (
                    <Text style={[styles.metaText, styles.metaPay]}>{`Pay at Restaurant ₹${total} (Bill: ${b.bill?.status || 'pending'})`}</Text>
                  ) : null}
                  {b.payment?.status === 'paid' && total > 0 ? (
                    <Text style={[styles.metaText, styles.metaPay]}>{`Paid ₹${total} (Bill: ${b.bill?.status || 'pending'})`}</Text>
                  ) : null}
                  {b.payment?.status === 'refunded' ? <Text style={[styles.metaText, styles.metaPay]}>{`Refunded ₹${total || 0}`}</Text> : null}
                </View>
                {b.specialRequest ? (
                  <View style={styles.note}>
                    <Text style={styles.noteText}>{`Note: ${b.specialRequest}`}</Text>
                  </View>
                ) : null}

                <View style={styles.wrapRowSm}>
                  {total > 0 && (b.payment?.status === 'paid' || b.payment?.method === 'cash') ? (
                    <ActionButton
                      icon={Printer}
                      label={b.bill?.status === 'printed' ? 'Reprint Bill' : 'Print Bill'}
                      bg={colors.white}
                      border={colors.slate[300]}
                      fg={colors.slate[700]}
                      onPress={() => handlePrintBill(b)}
                    />
                  ) : null}
                  {!isTerminal ? (
                    <>
                      {b.status !== 'seated' && b.status !== 'checked-in' ? (
                        <ActionButton icon={UserCheck} label="Seat" bg={colors.emerald[600]} fg={colors.white} onPress={() => handleStatusChange(b, 'seated')} />
                      ) : null}
                      <ActionButton icon={CheckCircle2} label="Complete" bg={colors.slate[800]} fg={colors.white} onPress={() => handleStatusChange(b, 'completed')} />
                      <ActionButton icon={ArrowRightLeft} label="Move" bg={colors.white} border={colors.slate[300]} fg={colors.slate[700]} onPress={() => openMove(b)} />
                      <ActionButton icon={UserX} label="No-Show" bg={restaurantTheme.primarySoft} border="#F3B5B5" fg={colors.orange[800]} onPress={() => handleStatusChange(b, 'no-show')} />
                      <ActionButton icon={XCircle} label="Cancel" bg={colors.rose[50]} border={colors.rose[300]} fg={colors.rose[700]} onPress={() => handleStatusChange(b, 'cancelled')} />
                    </>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Add Walk-in / Phone Booking Modal */}
      <Dialog open={showAddModal} onClose={() => setShowAddModal(false)} style={styles.dialog}>
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.dialogScroll} contentContainerStyle={styles.dialogBody}>
          <Text style={styles.dialogTitle}>New Walk-in / Phone Reservation</Text>
          <View style={styles.two}>
            <View style={styles.flex}>
              <Text style={styles.label}>Source</Text>
              <Select value={addForm.source} onValueChange={(v) => setField('source', v)}>
                <SelectTrigger style={styles.select}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="walk-in">Walk-in</SelectItem>
                  <SelectItem value="phone">Phone</SelectItem>
                </SelectContent>
              </Select>
            </View>
            <View style={styles.flex}>
              <Text style={styles.label}>Guests</Text>
              <TextInput keyboardType="number-pad" maxLength={2} value={addForm.guests} onChangeText={(v) => setField('guests', v.replace(/\D/g, ''))} style={styles.input} />
            </View>
          </View>
          <TextInput placeholder="Guest Name" placeholderTextColor={colors.slate[400]} value={addForm.guestName} onChangeText={(v) => setField('guestName', v)} style={styles.input} />
          <TextInput
            placeholder="Phone Number (optional)"
            placeholderTextColor={colors.slate[400]}
            keyboardType="phone-pad"
            value={addForm.guestPhone}
            onChangeText={(v) => setField('guestPhone', v)}
            style={styles.input}
          />
          <View style={styles.two}>
            <View style={styles.flex}>
              <Text style={styles.label}>Time (IST)</Text>
              <Pressable onPress={() => setShowTimePicker(true)} style={[styles.input, styles.timeBox]}>
                <Text style={styles.inputText}>{addForm.timeSlot}</Text>
                <Clock size={14} color={colors.slate[500]} />
              </Pressable>
            </View>
            <View style={styles.flex}>
              <Text style={styles.label}>Table (Auto if empty)</Text>
              <Select value={addForm.tableId || AUTO_TABLE} onValueChange={(v) => setField('tableId', v === AUTO_TABLE ? '' : v)}>
                <SelectTrigger style={styles.select}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO_TABLE}>Auto-assign smallest</SelectItem>
                  {board.tables
                    .filter((t) => t.active)
                    .map((t) => (
                      <SelectItem key={t._id} value={String(t._id)}>{`${t.name} (${t.minSeats}-${t.maxSeats}p)`}</SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </View>
          </View>
          {showTimePicker ? (
            <DateTimePicker
              value={toTime(addForm.timeSlot)}
              mode="time"
              is24Hour
              onValueChange={(_event, picked) => {
                setShowTimePicker(false);
                if (picked) setField('timeSlot', `${pad(picked.getHours())}:${pad(picked.getMinutes())}`);
              }}
              onDismiss={() => setShowTimePicker(false)}
            />
          ) : null}
          <TextInput
            placeholder="Special request (optional)"
            placeholderTextColor={colors.slate[400]}
            value={addForm.specialRequest}
            onChangeText={(v) => setField('specialRequest', v)}
            style={styles.input}
          />
          <View style={styles.dialogActions}>
            <Pressable onPress={() => setShowAddModal(false)} style={styles.secondaryBtn}>
              <Text style={styles.secondaryText}>Cancel</Text>
            </Pressable>
            <Pressable onPress={handleCreateStaffBooking} disabled={submittingAdd} style={[styles.confirmBtn, { backgroundColor: colors.emerald[600] }, submittingAdd && styles.disabled]}>
              <Text style={styles.confirmText}>{submittingAdd ? 'Saving...' : 'Create Booking'}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </Dialog>

      {/* Move Table Modal */}
      <Dialog open={Boolean(moveTarget)} onClose={() => setMoveTarget(null)} style={styles.dialog}>
        {moveTarget ? (
          <View style={styles.dialogBody}>
            <Text style={styles.dialogTitle}>{`Move Table for #${moveTarget.bookingId}`}</Text>
            <Text style={styles.metaText}>{`${guestNameOf(moveTarget)} · ${moveTarget.guests} guests · ${moveTarget.timeSlot}`}</Text>
            <Select value={moveTables.some((t) => String(t._id) === selectedMoveTableId) ? selectedMoveTableId : ''} onValueChange={setSelectedMoveTableId}>
              <SelectTrigger style={styles.select}>
                <SelectValue placeholder="Select destination table" />
              </SelectTrigger>
              <SelectContent>
                {moveTables.map((t) => (
                  <SelectItem key={t._id} value={String(t._id)}>{`${t.name} (${t.minSeats}-${t.maxSeats}p · ${t.area || 'Main'})`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <View style={styles.dialogActions}>
              <Pressable onPress={() => setMoveTarget(null)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryText}>Close</Text>
              </Pressable>
              <Pressable
                onPress={handleMoveTable}
                disabled={moving || !selectedMoveTableId}
                style={[styles.confirmBtn, { backgroundColor: colors.slate[900] }, (moving || !selectedMoveTableId) && styles.disabled]}
              >
                <Text style={styles.confirmText}>{moving ? 'Moving...' : 'Confirm Move'}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </Dialog>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.slate[200], ...shadow.sm },
  clip: { overflow: 'hidden' },
  toolbar: { padding: sp(4), gap: sp(3), alignItems: 'flex-start' },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: sp(3) },
  wrapRowSm: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: sp(2) },
  dateBtn: { flexDirection: 'row', alignItems: 'center', gap: sp(2), borderWidth: 1, borderColor: colors.slate[300], borderRadius: 8, paddingHorizontal: sp(3), paddingVertical: sp(1.5) },
  dateText: { fontSize: 14, fontWeight: '500', color: colors.slate[800] },
  segment: { flexDirection: 'row', borderWidth: 1, borderColor: colors.slate[300], borderRadius: 8, overflow: 'hidden' },
  segBtn: { flexDirection: 'row', alignItems: 'center', gap: sp(1.5), paddingHorizontal: sp(3), paddingVertical: sp(1.5), backgroundColor: colors.white },
  segOn: { backgroundColor: colors.slate[900] },
  segText: { fontSize: 12, fontWeight: '600', color: colors.slate[700] },
  segTextOn: { color: colors.white },
  refreshBtn: { padding: sp(2), borderRadius: 8, borderWidth: 1, borderColor: colors.slate[300] },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: sp(2), backgroundColor: colors.emerald[600], borderRadius: 8, paddingHorizontal: sp(4), paddingVertical: sp(2) },
  addText: { fontSize: 14, fontWeight: '600', color: colors.white },
  empty: { padding: sp(8), textAlign: 'center', fontSize: 14, color: colors.slate[500] },
  gridRow: { flexDirection: 'row' },
  gridScroll: { flex: 1 },
  gridLine: { flexDirection: 'row' },
  tableCol: { width: 120, borderRightWidth: 1, borderRightColor: colors.slate[200] },
  headCell: { height: HEAD_HEIGHT, justifyContent: 'center', paddingHorizontal: sp(3), backgroundColor: colors.slate[50], borderBottomWidth: 1, borderBottomColor: colors.slate[200] },
  headTableText: { fontSize: 12, fontWeight: '700', color: colors.slate[700] },
  tableCell: { height: ROW_HEIGHT, justifyContent: 'center', paddingHorizontal: sp(3), borderBottomWidth: 1, borderBottomColor: colors.slate[100] },
  tableName: { fontSize: 12, fontWeight: '600', color: colors.slate[900] },
  tableMeta: { fontSize: 11, lineHeight: 14, color: colors.slate[500] },
  inactive: { opacity: 0.5, backgroundColor: colors.slate[50] },
  headSlot: { width: COL_WIDTH, height: HEAD_HEIGHT, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.slate[50], borderRightWidth: 1, borderRightColor: colors.slate[100], borderBottomWidth: 1, borderBottomColor: colors.slate[200] },
  headSlotText: { fontSize: 12, fontWeight: '600', color: colors.slate[600] },
  slotCell: { width: COL_WIDTH, height: ROW_HEIGHT, padding: sp(1), borderRightWidth: 1, borderRightColor: colors.slate[100], borderBottomWidth: 1, borderBottomColor: colors.slate[100] },
  chip: { flex: 1, borderRadius: 8, borderWidth: 1, paddingHorizontal: sp(1.5), justifyContent: 'center' },
  chipName: { fontSize: 11, lineHeight: 14, fontWeight: '700' },
  chipMeta: { fontSize: 10, lineHeight: 13 },
  chipStatus: { fontSize: 10, lineHeight: 13, fontWeight: '600' },
  booking: { padding: sp(4), gap: sp(2) },
  divider: { borderTopWidth: 1, borderTopColor: colors.slate[100] },
  guest: { fontSize: 16, fontWeight: '700', color: colors.slate[900] },
  bookingId: { fontSize: 12, color: colors.slate[500] },
  badge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: sp(2), paddingVertical: 2 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  sourcePill: { flexDirection: 'row', alignItems: 'center', gap: sp(1), borderRadius: 999, backgroundColor: colors.slate[100], paddingHorizontal: sp(2), paddingVertical: 2 },
  sourceText: { fontSize: 12, color: colors.slate[700] },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: sp(4), rowGap: sp(1) },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: sp(1) },
  metaText: { fontSize: 12, color: colors.slate[600] },
  metaStrong: { fontWeight: '600', color: colors.slate[800] },
  metaPay: { fontWeight: '600', color: restaurantTheme.primaryStrong },
  note: { alignSelf: 'flex-start', backgroundColor: restaurantTheme.primarySoft, borderRadius: 4, paddingHorizontal: sp(2.5), paddingVertical: sp(1) },
  noteText: { fontSize: 12, color: restaurantTheme.primaryStrong },
  action: { flexDirection: 'row', alignItems: 'center', gap: sp(1), borderRadius: 8, borderWidth: 1, paddingHorizontal: sp(2.5), paddingVertical: sp(1.5) },
  actionText: { fontSize: 12, fontWeight: '600' },
  dialog: { backgroundColor: colors.white },
  dialogScroll: { maxHeight: 520 },
  dialogBody: { padding: sp(6), gap: sp(4) },
  dialogTitle: { fontSize: 18, fontWeight: '700', color: colors.slate[900] },
  two: { flexDirection: 'row', gap: sp(3) },
  label: { fontSize: 12, fontWeight: '600', color: colors.slate[600], marginBottom: sp(1) },
  input: { height: 40, borderRadius: 8, borderWidth: 1, borderColor: colors.slate[300], paddingHorizontal: sp(3), paddingVertical: 0, fontSize: 14, color: colors.slate[900] },
  inputText: { fontSize: 14, color: colors.slate[900] },
  timeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  select: { alignSelf: 'stretch', height: 40 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: sp(2), paddingTop: sp(2) },
  secondaryBtn: { borderRadius: 8, borderWidth: 1, borderColor: colors.slate[300], paddingHorizontal: sp(4), paddingVertical: sp(2) },
  secondaryText: { fontSize: 14, fontWeight: '500', color: colors.slate[700] },
  confirmBtn: { borderRadius: 8, paddingHorizontal: sp(4), paddingVertical: sp(2) },
  confirmText: { fontSize: 14, fontWeight: '600', color: colors.white },
  disabled: { opacity: 0.5 },
});
