import {
  BILL_PRINT_CONFIG,
  RUNTIME_PRINTER_SETTINGS_KEY,
  getRuntimePrinterSettings,
  resolveBillOutputMode,
} from '@food/constants/billPrintConfig';
import { bogoDishName, isBogoFreeLine } from '@food/utils/bogo';

const PRINTED_STORAGE_KEY = 'food_restaurant_auto_printed_orders_v1';
const PRINTER_PREF_KEY = 'food_restaurant_thermal_printer_pref_v1';
const MAX_TRACKED_PRINTED_IDS = 300;
const IDB_NAME = 'ariston_thermal_printer_db';
const IDB_STORE = 'handles';
const IDB_DIR_KEY = 'pdfSaveDirectoryHandle';

const printedMemorySet = new Set();
const inFlightPrintSet = new Set();
const pendingPreConfigQueue = new Map();
let activeSerialPort = null;
let activeUsbDevice = null;
let cachedUsbEndpointOut = null;
let cachedDirHandle = null;

function openPrinterDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed opening IndexedDB'));
  });
}

async function readStoredDirHandle() {
  if (cachedDirHandle) return cachedDirHandle;
  try {
    const db = await openPrinterDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const getReq = store.get(IDB_DIR_KEY);
      getReq.onsuccess = () => {
        cachedDirHandle = getReq.result || null;
        resolve(cachedDirHandle);
      };
      getReq.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeStoredDirHandle(handle) {
  cachedDirHandle = handle || null;
  try {
    const db = await openPrinterDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = handle ? store.put(handle, IDB_DIR_KEY) : store.delete(IDB_DIR_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore storage errors
  }
}

function isDevLocalBridgeAvailable() {
  return typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
}

export function supportsDirectoryPicker() {
  return (
    (typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function') ||
    isDevLocalBridgeAvailable()
  );
}

export function getPrinterSettings() {
  return getRuntimePrinterSettings();
}

export function isPrinterConfigured() {
  if (!BILL_PRINT_CONFIG.requireConfigBeforeAutoPrint) return true;
  return Boolean(getRuntimePrinterSettings().configured);
}

export function openPrinterConfigModal() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('openRestaurantPrinterConfig'));
  }
}

export async function getSavedPdfDirectoryStatus() {
  const runtime = getRuntimePrinterSettings();
  if (runtime.localFolderPath && isDevLocalBridgeAvailable()) {
    return {
      supported: true,
      hasHandle: true,
      folderName: runtime.localFolderPath,
      permissionState: 'granted',
      isLocalPath: true,
    };
  }
  const handle = await readStoredDirHandle();
  if (!handle) {
    return {
      supported: supportsDirectoryPicker(),
      hasHandle: false,
      folderName: '',
      permissionState: 'none',
    };
  }
  let permissionState = 'prompt';
  try {
    permissionState = (await handle.queryPermission?.({ mode: 'readwrite' })) || 'prompt';
  } catch {
    permissionState = 'prompt';
  }
  return {
    supported: supportsDirectoryPicker(),
    hasHandle: true,
    folderName: handle.name || runtime.folderName || 'Selected Folder',
    permissionState,
  };
}

export async function ensurePdfDirectoryPermission() {
  const runtime = getRuntimePrinterSettings();
  if (runtime.localFolderPath && isDevLocalBridgeAvailable()) return true;
  const handle = await readStoredDirHandle();
  if (!handle) return false;
  try {
    const cur = await handle.queryPermission?.({ mode: 'readwrite' });
    if (cur === 'granted') return true;
    const req = await handle.requestPermission?.({ mode: 'readwrite' });
    return req === 'granted';
  } catch {
    return false;
  }
}

export async function pickPdfSaveDirectory() {
  if (typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function') {
    try {
      const handle = await window.showDirectoryPicker({
        id: 'ariston-bill-pdfs',
        mode: 'readwrite',
      });
      if (!handle) return { ok: false, message: 'No folder selected' };
      await writeStoredDirHandle(handle);
      savePrinterSettings({ folderName: handle.name || 'Selected Folder', localFolderPath: '' });
      return { ok: true, folderName: handle.name || 'Selected Folder' };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, cancelled: true, message: 'Folder selection cancelled' };
      }
      return { ok: false, message: err?.message || 'Could not select folder' };
    }
  }

  if (isDevLocalBridgeAvailable()) {
    try {
      const resp = await fetch('/__local-printer/pick-folder', { method: 'POST' });
      const data = await resp.json();
      if (data?.ok && data.folderPath) {
        savePrinterSettings({ folderName: data.folderPath, localFolderPath: data.folderPath });
        return { ok: true, folderName: data.folderPath };
      }
      if (data?.cancelled) {
        return { ok: false, cancelled: true, message: 'Folder selection cancelled' };
      }
      return { ok: false, message: data?.message || 'Could not select folder' };
    } catch (err) {
      return { ok: false, message: err?.message || 'Local folder picker unavailable' };
    }
  }

  return {
    ok: false,
    message:
      'Brave blocks folder selection by default. Open brave://flags/#file-system-access-api, set File System Access API to Enabled, and relaunch Brave (or use Chrome/Edge).',
  };
}

export async function clearPdfSaveDirectory() {
  await writeStoredDirHandle(null);
  savePrinterSettings({ folderName: '', localFolderPath: '' });
}

export function savePrinterSettings(partial = {}) {
  const current = getRuntimePrinterSettings();
  const next = {
    ...current,
    ...partial,
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(RUNTIME_PRINTER_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('restaurantPrinterSettingsUpdated', { detail: next }));
  }
  if (next.configured && pendingPreConfigQueue.size > 0) {
    const queued = Array.from(pendingPreConfigQueue.values());
    pendingPreConfigQueue.clear();
    queued.forEach((order) => {
      void autoPrintOrderOnArrival(order).catch(() => {});
    });
  }
  return next;
}

function readPrintedIds() {
  try {
    const raw = localStorage.getItem(PRINTED_STORAGE_KEY);
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

function writePrintedIds(ids) {
  try {
    localStorage.setItem(
      PRINTED_STORAGE_KEY,
      JSON.stringify(ids.slice(-MAX_TRACKED_PRINTED_IDS)),
    );
  } catch {
    // ignore storage quota errors
  }
}

function getOrderPrintKeys(order = {}) {
  const source = order?.raw ? { ...order.raw, ...order } : order || {};
  const keys = [
    source.orderMongoId,
    source._id,
    source.mongoId,
    source.id,
    source.orderId,
    source.order_id,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  return [...new Set(keys)];
}

export function hasAutoPrintedOrder(order) {
  const keys = getOrderPrintKeys(order);
  if (!keys.length) return false;
  if (keys.some((k) => printedMemorySet.has(k) || inFlightPrintSet.has(k))) {
    return true;
  }
  const saved = new Set(readPrintedIds());
  return keys.some((k) => saved.has(k));
}

export function markOrderAutoPrinted(order) {
  const keys = getOrderPrintKeys(order);
  if (!keys.length) return;
  const saved = readPrintedIds();
  const merged = new Set(saved);
  keys.forEach((k) => {
    printedMemorySet.add(k);
    merged.add(k);
  });
  writePrintedIds(Array.from(merged));
}

function formatReceiptDateTime(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return formatReceiptDateTime(new Date());
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yy} ${hh}:${min}`;
}

function formatAddress(addr) {
  if (!addr) return '';
  if (typeof addr === 'string') return addr.trim();
  if (addr.formattedAddress) return String(addr.formattedAddress).trim();
  if (addr.address) return String(addr.address).trim();
  return [addr.street, addr.additionalDetails, addr.area, addr.city, addr.zipCode]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(', ');
}

function toAsciiSafe(text = '') {
  return String(text || '')
    .replace(/₹/g, 'Rs.')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Normalize any restaurant/desktop/socket order shape into one consistent thermal receipt model. */
export function normalizeBillPayload(orderInput = {}) {
  const raw = orderInput?.raw && typeof orderInput.raw === 'object' ? orderInput.raw : {};
  const src = { ...raw, ...orderInput };

  const orderId = String(
    src.orderId ||
      src.order_id ||
      src.id ||
      src.orderMongoId ||
      src._id ||
      'ORD',
  ).trim();

  const orderTypeRaw = String(src.orderType || src.type || 'delivery').toLowerCase().trim();
  const normalizedType =
    orderTypeRaw === 'dining' || orderTypeRaw === 'table' || orderTypeRaw === 'dine_in' || orderTypeRaw === 'dine-in'
      ? 'dining'
      : orderTypeRaw === 'takeaway' || orderTypeRaw === 'pickup'
        ? 'takeaway'
        : 'delivery';

  const orderTypeLabel =
    normalizedType === 'dining'
      ? 'Dine In'
      : normalizedType === 'takeaway'
        ? 'Takeaway'
        : 'Delivery';

  const kotRaw = src.kotNumber ?? raw.kotNumber;
  const kotNumber =
    Number.isFinite(Number(kotRaw)) && Number(kotRaw) > 0
      ? Number(kotRaw)
      : Number(String(orderId).replace(/\D/g, '').slice(-3)) || 1;

  const tableNumber = String(
    src.tableNumber || src.tableNo || raw.tableNumber || raw.tableNo || '',
  ).trim();

  const customerName = String(
    src.customerName ||
      src.customer?.name ||
      src.customer ||
      src.userName ||
      src.userId?.name ||
      src.deliveryAddress?.fullName ||
      '',
  ).trim();

  const customerPhone = String(
    src.customerPhone ||
      src.phone ||
      src.userPhone ||
      src.customer?.phone ||
      src.userId?.phone ||
      src.deliveryAddress?.phone ||
      '',
  ).trim();

  const customerAddress =
    formatAddress(src.deliveryAddress) ||
    formatAddress(src.customerAddress) ||
    formatAddress(src.address) ||
    String(src.customer?.location || '').trim();

  const itemsRaw = Array.isArray(src.items) ? src.items : [];
  const items = itemsRaw.map((item) => {
    const isFree = isBogoFreeLine(item);
    const baseName = isFree ? bogoDishName(item) : item?.name || 'Item';
    const qty = Math.max(1, Number(item?.quantity || item?.qty || 1) || 1);
    const unitPrice = isFree ? 0 : Number(item?.price ?? item?.unitPrice ?? 0) || 0;
    const noteParts = [];
    if (item?.variantName) noteParts.push(String(item.variantName).trim());
    if (item?.specialNote || item?.note) noteParts.push(String(item.specialNote || item.note).trim());
    if (isFree) noteParts.push('BOGO FREE');
    return {
      name: String(baseName || 'Item').trim(),
      specialNote: noteParts.filter(Boolean).join(', '),
      quantity: qty,
      unitPrice,
      lineTotal: unitPrice * qty,
      isFree,
    };
  });

  const billing = src.billing || {};
  const pricing = src.pricing || {};
  const subtotal =
    Number(billing.itemSubtotal ?? pricing.baseSubtotal ?? pricing.subtotal) ||
    items.reduce((s, it) => s + it.lineTotal, 0);
  const taxes = Number(billing.taxes ?? pricing.tax ?? pricing.gst ?? 0) || 0;
  const packagingFee = Number(billing.packagingFee ?? pricing.packagingFee ?? 0) || 0;
  const deliveryFee =
    normalizedType === 'delivery'
      ? Number(billing.deliveryFee ?? pricing.deliveryFee ?? src.deliveryFee ?? 0) || 0
      : 0;
  const discount =
    Number(billing.discount ?? pricing.discount ?? 0) +
    Number(billing.couponDiscount ?? pricing.couponDiscount ?? 0) +
    Number(billing.referralDiscount ?? pricing.referralDiscount ?? 0);
  const total =
    Number(billing.total ?? pricing.total ?? src.total) ||
    Math.max(0, subtotal + taxes + packagingFee + deliveryFee - discount);

  const paymentMethod = String(
    src.paymentMethod || src.payment?.method || src.payment || 'N/A',
  )
    .replace(/_/g, ' ')
    .toUpperCase();

  const customerNote = String(
    src.note || src.restaurantNote || src.specialRequest || '',
  ).trim();

  const restaurantName = String(
    src.restaurantName || src.restaurant || 'Ariston Cafe',
  ).trim();

  return {
    orderId,
    kotNumber,
    kotLabel: `KOT - ${kotNumber}`,
    dateTimeLabel: formatReceiptDateTime(src.createdAt || src.updatedAt),
    orderType: normalizedType,
    orderTypeLabel,
    tableNumber,
    restaurantName,
    customerName,
    customerPhone,
    customerAddress,
    customerNote,
    items,
    subtotal,
    taxes,
    packagingFee,
    deliveryFee,
    discount,
    total,
    paymentMethod,
  };
}

function wrapFixedWidth(text, width) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + (line ? ' ' : '') + w).length <= width) {
      line = line ? `${line} ${w}` : w;
    } else {
      if (line) lines.push(line);
      line = w.length > width ? w.slice(0, width) : w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Build raw ESC/POS command buffer matching an 80mm (or 58mm) thermal POS receipt printer. */
function buildEscPosBytes(ticket, style = 'kot', paperWidthMm = 80) {
  const cols = paperWidthMm <= 60 ? 32 : 42;
  const sep = '-'.repeat(cols);
  const bytes = [];
  const pushBytes = (...arr) => bytes.push(...arr);
  const pushText = (str) => {
    const clean = toAsciiSafe(str);
    for (let i = 0; i < clean.length; i += 1) {
      bytes.push(clean.charCodeAt(i) & 0x7f);
    }
    bytes.push(0x0a);
  };
  const centerLine = (str) => {
    pushBytes(0x1b, 0x61, 0x01); // ESC a 1 (center)
    pushText(str);
  };
  const leftLine = (str) => {
    pushBytes(0x1b, 0x61, 0x00); // ESC a 0 (left)
    pushText(str);
  };

  pushBytes(0x1b, 0x40); // ESC @ Initialize printer
  pushBytes(0x1b, 0x45, 0x00); // Bold off

  if (style === 'bill') {
    pushBytes(0x1b, 0x45, 0x01);
    centerLine(ticket.restaurantName);
    pushBytes(0x1b, 0x45, 0x00);
  }

  centerLine(ticket.dateTimeLabel);
  pushBytes(0x1b, 0x45, 0x01, 0x1d, 0x21, 0x11); // Bold + 2x size
  centerLine(ticket.kotLabel);
  pushBytes(0x1d, 0x21, 0x00); // Normal size
  centerLine(ticket.orderTypeLabel);
  pushBytes(0x1b, 0x45, 0x00);

  if (ticket.tableNumber) {
    pushBytes(0x1b, 0x45, 0x01);
    centerLine(`Table No: ${ticket.tableNumber}`);
    pushBytes(0x1b, 0x45, 0x00);
  } else {
    centerLine(`Order: #${ticket.orderId}`);
  }

  leftLine(sep);

  if (style === 'bill') {
    const nameW = cols - 14;
    pushBytes(0x1b, 0x45, 0x01);
    leftLine(`${'Item'.padEnd(nameW)}${'Qty'.padStart(4)}${'Amt'.padStart(10)}`);
    pushBytes(0x1b, 0x45, 0x00);
    leftLine(sep);
    for (const it of ticket.items) {
      const wrapped = wrapFixedWidth(it.name, nameW);
      const amtStr = it.isFree ? 'FREE' : `Rs.${it.lineTotal.toFixed(0)}`;
      leftLine(
        `${wrapped[0].padEnd(nameW)}${String(it.quantity).padStart(4)}${amtStr.padStart(10)}`,
      );
      for (let i = 1; i < wrapped.length; i += 1) leftLine(wrapped[i]);
      if (it.specialNote) {
        for (const n of wrapFixedWidth(`  (${it.specialNote})`, cols)) leftLine(n);
      }
    }
  } else {
    const itemW = Math.max(12, Math.floor(cols * 0.45));
    const noteW = Math.max(8, cols - itemW - 5);
    pushBytes(0x1b, 0x45, 0x01);
    leftLine(`${'Item'.padEnd(itemW)}${'Special Note'.padEnd(noteW)}${'Qty'.padStart(5)}`);
    pushBytes(0x1b, 0x45, 0x00);
    leftLine(sep);
    for (const it of ticket.items) {
      const itemLines = wrapFixedWidth(it.name, itemW - 1);
      const noteLines = it.specialNote ? wrapFixedWidth(it.specialNote, noteW - 1) : [''];
      const maxRows = Math.max(itemLines.length, noteLines.length);
      for (let r = 0; r < maxRows; r += 1) {
        const col1 = (itemLines[r] || '').padEnd(itemW);
        const col2 = (noteLines[r] || '').padEnd(noteW);
        const col3 = r === 0 ? String(it.quantity).padStart(5) : ''.padStart(5);
        leftLine(`${col1}${col2}${col3}`);
      }
    }
  }

  leftLine(sep);
  if (ticket.customerName || ticket.customerPhone) {
    const contact = [ticket.customerName, ticket.customerPhone].filter(Boolean).join(' - ');
    for (const line of wrapFixedWidth(`Customer: ${contact}`, cols)) leftLine(line);
  }
  if (ticket.orderType === 'delivery' && ticket.customerAddress) {
    for (const line of wrapFixedWidth(`Address: ${ticket.customerAddress}`, cols)) leftLine(line);
  }
  for (const line of wrapFixedWidth(`Customer Notes: ${ticket.customerNote || '-'}`, cols)) {
    leftLine(line);
  }

  if (style === 'bill' || style === 'kot_bill') {
    leftLine(sep);
    leftLine(`${'Subtotal'.padEnd(cols - 12)}${`Rs.${ticket.subtotal.toFixed(2)}`.padStart(12)}`);
    if (ticket.packagingFee > 0) {
      leftLine(`${'Packaging'.padEnd(cols - 12)}${`Rs.${ticket.packagingFee.toFixed(2)}`.padStart(12)}`);
    }
    if (ticket.taxes > 0) {
      leftLine(`${'Taxes'.padEnd(cols - 12)}${`Rs.${ticket.taxes.toFixed(2)}`.padStart(12)}`);
    }
    if (ticket.deliveryFee > 0) {
      leftLine(`${'Delivery Fee'.padEnd(cols - 12)}${`Rs.${ticket.deliveryFee.toFixed(2)}`.padStart(12)}`);
    }
    if (ticket.discount > 0) {
      leftLine(`${'Discount'.padEnd(cols - 12)}${`-Rs.${ticket.discount.toFixed(2)}`.padStart(12)}`);
    }
    pushBytes(0x1b, 0x45, 0x01);
    leftLine(`${'TOTAL'.padEnd(cols - 12)}${`Rs.${ticket.total.toFixed(2)}`.padStart(12)}`);
    pushBytes(0x1b, 0x45, 0x00);
    leftLine(`Payment: ${ticket.paymentMethod}`);
  }

  leftLine('');
  leftLine('');
  pushBytes(0x1d, 0x56, 0x42, 0x03); // GS V 66 3 Partial cut with feed
  return new Uint8Array(bytes);
}

/** Measure and create the exact continuous-roll jsPDF instance for the ticket. */
async function buildThermalPdfDoc(ticket, style = 'kot', paperWidthMm = 80) {
  const { jsPDF } = await import('jspdf');
  const margin = 4;
  const usableW = paperWidthMm - margin * 2;
  const itemColW = style === 'bill' ? usableW * 0.56 : usableW * 0.44;
  const noteColW = usableW * 0.36;

  // Measure height first on scratch doc so PDF rolls to exact content length
  const measureDoc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [paperWidthMm, 260] });
  measureDoc.setFont('courier', 'normal');
  measureDoc.setFontSize(8.5);

  let estY = 7;
  if (style === 'bill') estY += 5;
  estY += 18; // timestamp, KOT - #, type, table/order line
  estY += 7; // header divider + cols header
  for (const it of ticket.items) {
    const itemLines = measureDoc.splitTextToSize(toAsciiSafe(it.name), itemColW);
    const noteLines =
      style !== 'bill' && it.specialNote
        ? measureDoc.splitTextToSize(toAsciiSafe(it.specialNote), noteColW)
        : [];
    const subNoteLines =
      style === 'bill' && it.specialNote
        ? measureDoc.splitTextToSize(toAsciiSafe(`(${it.specialNote})`), usableW - 6)
        : [];
    estY += Math.max(itemLines.length, noteLines.length, 1) * 3.8 + subNoteLines.length * 3.4 + 1.5;
  }
  estY += 5;
  if (ticket.customerName || ticket.customerPhone) estY += 4.5;
  if (ticket.orderType === 'delivery' && ticket.customerAddress) {
    estY += measureDoc.splitTextToSize(toAsciiSafe(`Address: ${ticket.customerAddress}`), usableW).length * 3.8 + 1;
  }
  estY += measureDoc.splitTextToSize(toAsciiSafe(`Customer Notes: ${ticket.customerNote || '-'}`), usableW).length * 3.8 + 3;
  if (style === 'bill' || style === 'kot_bill') {
    estY += 26;
  }
  const pageHeight = Math.max(paperWidthMm + 6, Math.ceil(estY + 6));

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [paperWidthMm, pageHeight],
  });

  const cx = paperWidthMm / 2;
  let y = 6;

  doc.setTextColor(0, 0, 0);
  if (style === 'bill') {
    doc.setFont('courier', 'bold');
    doc.setFontSize(10.5);
    doc.text(toAsciiSafe(ticket.restaurantName), cx, y, { align: 'center' });
    y += 4.8;
  }

  doc.setFont('courier', 'normal');
  doc.setFontSize(8.5);
  doc.text(ticket.dateTimeLabel, cx, y, { align: 'center' });
  y += 4.5;

  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  doc.text(ticket.kotLabel, cx, y, { align: 'center' });
  y += 4.5;

  doc.setFontSize(9.5);
  doc.text(ticket.orderTypeLabel, cx, y, { align: 'center' });
  y += 4.2;

  doc.setFontSize(9);
  const subHeader = ticket.tableNumber
    ? `Table No: ${toAsciiSafe(ticket.tableNumber)}`
    : `Order #${toAsciiSafe(ticket.orderId)}`;
  doc.text(subHeader, cx, y, { align: 'center' });
  y += 3.5;

  const drawDashedRule = () => {
    doc.setLineDashPattern([1, 1], 0);
    doc.setLineWidth(0.25);
    doc.line(margin, y, paperWidthMm - margin, y);
    doc.setLineDashPattern([], 0);
    y += 3.5;
  };

  drawDashedRule();

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  if (style === 'bill') {
    doc.text('Item', margin, y);
    doc.text('Qty', margin + itemColW + 6, y, { align: 'right' });
    doc.text('Amount', paperWidthMm - margin, y, { align: 'right' });
  } else {
    doc.text('Item', margin, y);
    doc.text('Special Note', margin + itemColW + 1, y);
    doc.text('Qty', paperWidthMm - margin, y, { align: 'right' });
  }
  y += 2.2;
  drawDashedRule();

  doc.setFont('courier', 'normal');
  doc.setFontSize(8.5);
  for (const it of ticket.items) {
    const itemLines = doc.splitTextToSize(toAsciiSafe(it.name), itemColW);
    if (style === 'bill') {
      doc.setFont('courier', 'bold');
      doc.text(itemLines, margin, y);
      doc.setFont('courier', 'normal');
      doc.text(String(it.quantity), margin + itemColW + 6, y, { align: 'right' });
      doc.text(it.isFree ? 'FREE' : `Rs.${it.lineTotal.toFixed(2)}`, paperWidthMm - margin, y, {
        align: 'right',
      });
      y += itemLines.length * 3.8;
      if (it.specialNote) {
        const subLines = doc.splitTextToSize(toAsciiSafe(`(${it.specialNote})`), usableW - 6);
        doc.setFontSize(7.5);
        doc.text(subLines, margin + 2, y);
        doc.setFontSize(8.5);
        y += subLines.length * 3.4;
      }
      y += 1.2;
    } else {
      const noteLines = it.specialNote
        ? doc.splitTextToSize(toAsciiSafe(it.specialNote), noteColW)
        : [];
      doc.setFont('courier', 'bold');
      doc.text(itemLines, margin, y);
      doc.setFont('courier', 'normal');
      if (noteLines.length) doc.text(noteLines, margin + itemColW + 1, y);
      doc.setFont('courier', 'bold');
      doc.text(String(it.quantity), paperWidthMm - margin, y, { align: 'right' });
      doc.setFont('courier', 'normal');
      y += Math.max(itemLines.length, noteLines.length, 1) * 3.8 + 1.4;
    }
  }

  drawDashedRule();

  doc.setFontSize(8);
  if (ticket.customerName || ticket.customerPhone) {
    const contact = toAsciiSafe(
      `Customer: ${[ticket.customerName, ticket.customerPhone].filter(Boolean).join(' - ')}`,
    );
    const contactLines = doc.splitTextToSize(contact, usableW);
    doc.text(contactLines, margin, y);
    y += contactLines.length * 3.6 + 0.5;
  }
  if (ticket.orderType === 'delivery' && ticket.customerAddress) {
    const addrLines = doc.splitTextToSize(
      toAsciiSafe(`Address: ${ticket.customerAddress}`),
      usableW,
    );
    doc.text(addrLines, margin, y);
    y += addrLines.length * 3.6 + 0.5;
  }

  doc.setFont('courier', 'bold');
  const noteLines = doc.splitTextToSize(
    toAsciiSafe(`Customer Notes: ${ticket.customerNote || '-'}`),
    usableW,
  );
  doc.text(noteLines, margin, y);
  doc.setFont('courier', 'normal');
  y += noteLines.length * 3.8 + 1.5;

  if (style === 'bill' || style === 'kot_bill') {
    drawDashedRule();
    const row = (label, value, bold = false) => {
      doc.setFont('courier', bold ? 'bold' : 'normal');
      doc.setFontSize(bold ? 9.5 : 8);
      doc.text(label, margin, y);
      doc.text(value, paperWidthMm - margin, y, { align: 'right' });
      y += bold ? 4.4 : 3.7;
    };
    row('Item Subtotal', `Rs.${ticket.subtotal.toFixed(2)}`);
    if (ticket.packagingFee > 0) row('Packaging', `Rs.${ticket.packagingFee.toFixed(2)}`);
    if (ticket.taxes > 0) row('Taxes', `Rs.${ticket.taxes.toFixed(2)}`);
    if (ticket.deliveryFee > 0) row('Delivery Fee', `Rs.${ticket.deliveryFee.toFixed(2)}`);
    if (ticket.discount > 0) row('Discount', `-Rs.${ticket.discount.toFixed(2)}`);
    row('TOTAL', `Rs.${ticket.total.toFixed(2)}`, true);
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.text(`Payment: ${toAsciiSafe(ticket.paymentMethod)}`, margin, y);
    y += 4;
  }

  const cleanOrder = String(ticket.orderId || 'order').replace(/[^a-zA-Z0-9_-]/g, '');
  const prefix = style === 'bill' ? 'Bill' : BILL_PRINT_CONFIG.pdfFilePrefix || 'KOT-Bill';
  const fileName = `${prefix}-KOT${ticket.kotNumber}-${cleanOrder}.pdf`;
  return { doc, fileName };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function writePdfToSelectedDirectory(doc, fileName) {
  const handle = await readStoredDirHandle();
  if (handle) {
    try {
      const perm = await handle.queryPermission?.({ mode: 'readwrite' });
      if (perm === 'granted') {
        const fileHandle = await handle.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(doc.output('arraybuffer'));
        await writable.close();
        return cachedDirHandle?.name || handle.name || true;
      }
    } catch {
      // fall through to dev bridge if configured
    }
  }

  const runtime = getRuntimePrinterSettings();
  if (runtime.localFolderPath && isDevLocalBridgeAvailable()) {
    try {
      const resp = await fetch('/__local-printer/save-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderPath: runtime.localFolderPath,
          fileName,
          base64: arrayBufferToBase64(doc.output('arraybuffer')),
        }),
      });
      const data = await resp.json();
      if (data?.ok) {
        return runtime.localFolderPath;
      }
    } catch {
      return false;
    }
  }

  return false;
}

/** Generate an exact thermal-roll-sized (80mm / 58mm) PDF and save to selected directory (or browser download fallback). */
async function saveThermalPdf(ticket, style = 'kot', paperWidthMm = 80, { allowDownloadFallback = true } = {}) {
  const { doc, fileName } = await buildThermalPdfDoc(ticket, style, paperWidthMm);
  const wroteFolderName = await writePdfToSelectedDirectory(doc, fileName);
  if (wroteFolderName) {
    return {
      channel: 'save_directory',
      fileName,
      folderName: typeof wroteFolderName === 'string' ? wroteFolderName : cachedDirHandle?.name || '',
    };
  }
  if (!allowDownloadFallback) {
    return { channel: 'skipped_no_folder', fileName };
  }
  doc.save(fileName);
  return { channel: 'save_pdf', fileName };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildThermalPrintHtml(ticket, style = 'kot', paperWidthMm = 80) {
  const showBill = style === 'bill' || style === 'kot_bill';
  const rowsHtml = ticket.items
    .map((it) => {
      if (style === 'bill') {
        return `
          <tr>
            <td class="c-item"><strong>${escapeHtml(it.name)}</strong>${
              it.specialNote ? `<div class="sub">(${escapeHtml(it.specialNote)})</div>` : ''
            }</td>
            <td class="c-qty">${it.quantity}</td>
            <td class="c-amt">${it.isFree ? 'FREE' : `₹${it.lineTotal.toFixed(2)}`}</td>
          </tr>`;
      }
      return `
        <tr>
          <td class="c-item"><strong>${escapeHtml(it.name)}</strong></td>
          <td class="c-note">${escapeHtml(it.specialNote || '')}</td>
          <td class="c-qty"><strong>${it.quantity}</strong></td>
        </tr>`;
    })
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: ${paperWidthMm}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: ${paperWidthMm}mm;
    background: #fff;
    color: #000;
    font-family: "Courier New", Courier, monospace;
    font-size: 11px;
    line-height: 1.3;
  }
  .slip { padding: 4mm 3.5mm 6mm; width: ${paperWidthMm}mm; }
  .center { text-align: center; }
  .rest { font-weight: 700; font-size: 13px; margin-bottom: 2px; }
  .kot { font-weight: 800; font-size: 15px; letter-spacing: 0.3px; margin: 1px 0; }
  .type { font-weight: 700; font-size: 12px; }
  .subhead { font-weight: 700; font-size: 11.5px; margin-top: 1px; }
  .rule { border-top: 1px dashed #000; margin: 5px 0; }
  table { width: 100%; border-collapse: collapse; }
  th { font-size: 10.5px; font-weight: 700; text-align: left; padding-bottom: 2px; border-bottom: 1px dashed #000; }
  td { vertical-align: top; padding: 3px 0; font-size: 11px; }
  .c-item { width: ${style === 'bill' ? '56%' : '46%'}; padding-right: 4px; }
  .c-note { width: 38%; padding-right: 4px; font-size: 10px; }
  .c-qty { text-align: right; white-space: nowrap; }
  .c-amt { text-align: right; white-space: nowrap; width: 28%; }
  .sub { font-size: 9.5px; font-weight: 400; }
  .meta { font-size: 10.5px; margin-top: 2px; word-break: break-word; }
  .notes { font-weight: 700; font-size: 11px; margin-top: 3px; word-break: break-word; }
  .tot-row { display: flex; justify-content: space-between; font-size: 10.5px; margin: 1.5px 0; }
  .tot-grand { display: flex; justify-content: space-between; font-weight: 800; font-size: 12.5px; margin-top: 3px; }
</style>
</head>
<body>
  <div class="slip">
    ${style === 'bill' ? `<div class="center rest">${escapeHtml(ticket.restaurantName)}</div>` : ''}
    <div class="center">${escapeHtml(ticket.dateTimeLabel)}</div>
    <div class="center kot">${escapeHtml(ticket.kotLabel)}</div>
    <div class="center type">${escapeHtml(ticket.orderTypeLabel)}</div>
    <div class="center subhead">${
      ticket.tableNumber
        ? `Table No: ${escapeHtml(ticket.tableNumber)}`
        : `Order #${escapeHtml(ticket.orderId)}`
    }</div>
    <div class="rule"></div>
    <table>
      <thead>
        <tr>
          <th>Item</th>
          ${style === 'bill' ? '<th style="text-align:right">Qty</th><th style="text-align:right">Amt</th>' : '<th>Special Note</th><th style="text-align:right">Qty</th>'}
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="rule"></div>
    ${
      ticket.customerName || ticket.customerPhone
        ? `<div class="meta">Customer: ${escapeHtml([ticket.customerName, ticket.customerPhone].filter(Boolean).join(' · '))}</div>`
        : ''
    }
    ${
      ticket.orderType === 'delivery' && ticket.customerAddress
        ? `<div class="meta">Address: ${escapeHtml(ticket.customerAddress)}</div>`
        : ''
    }
    <div class="notes">Customer Notes: ${escapeHtml(ticket.customerNote || '-')}</div>
    ${
      showBill
        ? `<div class="rule"></div>
           <div class="tot-row"><span>Subtotal</span><span>₹${ticket.subtotal.toFixed(2)}</span></div>
           ${ticket.packagingFee > 0 ? `<div class="tot-row"><span>Packaging</span><span>₹${ticket.packagingFee.toFixed(2)}</span></div>` : ''}
           ${ticket.taxes > 0 ? `<div class="tot-row"><span>Taxes</span><span>₹${ticket.taxes.toFixed(2)}</span></div>` : ''}
           ${ticket.deliveryFee > 0 ? `<div class="tot-row"><span>Delivery Fee</span><span>₹${ticket.deliveryFee.toFixed(2)}</span></div>` : ''}
           ${ticket.discount > 0 ? `<div class="tot-row"><span>Discount</span><span>-₹${ticket.discount.toFixed(2)}</span></div>` : ''}
           <div class="tot-grand"><span>TOTAL</span><span>₹${ticket.total.toFixed(2)}</span></div>
           <div class="meta">Payment: ${escapeHtml(ticket.paymentMethod)}</div>`
        : ''
    }
  </div>
</body>
</html>`;
}

/** Silently print via previously paired WebSerial or WebUSB ESC/POS printer if available. */
async function tryEscPosHardwarePrint(bytes) {
  if (typeof navigator === 'undefined') return false;

  // 1. WebSerial (USB-COM thermal printers)
  try {
    if (navigator.serial?.getPorts) {
      if (!activeSerialPort) {
        const ports = await navigator.serial.getPorts();
        if (ports.length > 0) activeSerialPort = ports[0];
      }
      if (activeSerialPort) {
        if (!activeSerialPort.writable) {
          await activeSerialPort.open({ baudRate: 9600 });
        }
        const writer = activeSerialPort.writable.getWriter();
        try {
          await writer.write(bytes);
        } finally {
          writer.releaseLock();
        }
        return 'serial';
      }
    }
  } catch {
    activeSerialPort = null;
  }

  // 2. WebUSB (direct USB bulk-OUT thermal printers)
  try {
    if (navigator.usb?.getDevices) {
      if (!activeUsbDevice) {
        const devices = await navigator.usb.getDevices();
        const savedPref = (() => {
          try {
            return JSON.parse(localStorage.getItem(PRINTER_PREF_KEY) || 'null');
          } catch {
            return null;
          }
        })();
        activeUsbDevice =
          devices.find(
            (d) =>
              savedPref &&
              d.vendorId === savedPref.vendorId &&
              d.productId === savedPref.productId,
          ) ||
          devices[0] ||
          null;
      }
      if (activeUsbDevice) {
        if (!activeUsbDevice.opened) await activeUsbDevice.open();
        if (!activeUsbDevice.configuration) await activeUsbDevice.selectConfiguration(1);
        const iface =
          activeUsbDevice.configuration.interfaces.find((i) =>
            i.alternates.some((a) => a.endpoints.some((e) => e.direction === 'out')),
          ) || activeUsbDevice.configuration.interfaces[0];
        if (iface) {
          await activeUsbDevice.claimInterface(iface.interfaceNumber);
          const outEp = iface.alternates[0]?.endpoints?.find((e) => e.direction === 'out');
          cachedUsbEndpointOut = outEp?.endpointNumber ?? cachedUsbEndpointOut ?? 1;
          await activeUsbDevice.transferOut(cachedUsbEndpointOut, bytes);
          return 'usb';
        }
      }
    }
  } catch {
    activeUsbDevice = null;
  }

  return false;
}

/** Print HTML cleanly inside an offscreen hidden iframe (`@page 80mm auto`). */
async function printViaHiddenIframe(html) {
  if (typeof document === 'undefined') return false;
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      setTimeout(() => {
        iframe.remove();
        resolve(true);
      }, 400);
    };

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      cleanup();
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();

    setTimeout(() => {
      try {
        const win = iframe.contentWindow;
        win.addEventListener('afterprint', cleanup, { once: true });
        win.focus();
        win.print();
        setTimeout(cleanup, 2500);
      } catch {
        cleanup();
      }
    }, 120);
  });
}

/** Pair a USB/Serial thermal printer once on button click so future prints are 100% silent. */
export async function connectThermalPrinter() {
  if (typeof navigator === 'undefined') {
    return { ok: false, message: 'Browser environment unavailable' };
  }
  if (navigator.usb?.requestDevice) {
    try {
      const dev = await navigator.usb.requestDevice({ filters: [] });
      activeUsbDevice = dev;
      try {
        localStorage.setItem(
          PRINTER_PREF_KEY,
          JSON.stringify({ type: 'usb', vendorId: dev.vendorId, productId: dev.productId, name: dev.productName || 'USB Thermal Printer' }),
        );
      } catch {}
      return { ok: true, transport: 'usb', name: dev.productName || 'USB Thermal Printer' };
    } catch (e) {
      if (e?.name === 'AbortError' || e?.name === 'NotFoundError') {
        // user closed picker or no WebUSB interface — try Serial next if supported
      } else {
        return { ok: false, message: e?.message || 'USB pairing failed' };
      }
    }
  }
  if (navigator.serial?.requestPort) {
    try {
      const port = await navigator.serial.requestPort();
      activeSerialPort = port;
      try {
        localStorage.setItem(
          PRINTER_PREF_KEY,
          JSON.stringify({ type: 'serial', name: 'Serial Thermal Printer' }),
        );
      } catch {}
      return { ok: true, transport: 'serial', name: 'Serial Thermal Printer' };
    } catch (e) {
      return { ok: false, message: e?.message || 'Printer selection cancelled' };
    }
  }
  return {
    ok: false,
    message: 'Direct USB/Serial not supported here; 80mm browser print (--kiosk-printing) will be used.',
  };
}

export async function getThermalPrinterSummary() {
  const mode = resolveBillOutputMode();
  const runtime = getRuntimePrinterSettings();
  const dirStatus = await getSavedPdfDirectoryStatus();
  let pairedName = '';
  try {
    const usbList = (await navigator.usb?.getDevices?.()) || [];
    const serialList = (await navigator.serial?.getPorts?.()) || [];
    if (usbList.length > 0) pairedName = usbList[0].productName || 'USB Printer';
    else if (serialList.length > 0) pairedName = 'Serial Printer';
  } catch {}

  if (!runtime.configured && BILL_PRINT_CONFIG.requireConfigBeforeAutoPrint) {
    return {
      mode,
      configured: false,
      hardwareConnected: Boolean(pairedName),
      dirStatus,
      label: 'Configure Printer',
    };
  }

  if (mode === 'save_pdf') {
    const folderNote = dirStatus.hasHandle
      ? dirStatus.permissionState === 'granted'
        ? `Save PDF · ${dirStatus.folderName}`
        : `Reconnect Folder`
      : 'Auto-Save PDF';
    return { mode, configured: runtime.configured, hardwareConnected: false, dirStatus, label: folderNote };
  }

  const baseLabel = pairedName ? `Print · ${pairedName}` : 'Print Mode';
  return {
    mode,
    configured: runtime.configured,
    hardwareConnected: Boolean(pairedName),
    dirStatus,
    label: dirStatus.hasHandle && dirStatus.permissionState === 'granted' && runtime.alsoSavePdfWhenPrinting
      ? `${baseLabel} + PDF`
      : baseLabel,
  };
}

/**
 * Print or save the thermal bill/KOT for an order according to printer config.
 * When in 'print' mode with a selected Save Directory (and alsoSavePdfWhenPrinting enabled),
 * saves a PDF copy into that folder alongside printing.
 */
export async function printThermalOrder(order, options = {}) {
  const mode = resolveBillOutputMode(options.mode);
  const runtime = getRuntimePrinterSettings();
  const style = options.style || BILL_PRINT_CONFIG.autoTicketStyle || 'kot';
  const paperWidthMm = Number(options.paperWidthMm || BILL_PRINT_CONFIG.paperWidthMm) || 80;
  const ticket = normalizeBillPayload(order);

  if (mode === 'save_pdf') {
    return saveThermalPdf(ticket, style, paperWidthMm, { allowDownloadFallback: true });
  }

  // Save PDF copy into the chosen directory when printing if configured
  let pdfResult = null;
  if (runtime.alsoSavePdfWhenPrinting || options.alsoSavePdf) {
    pdfResult = await saveThermalPdf(ticket, style, paperWidthMm, {
      allowDownloadFallback: false,
    }).catch(() => null);
  }

  if (BILL_PRINT_CONFIG.preferDirectEscPos) {
    const escPosBytes = buildEscPosBytes(ticket, style, paperWidthMm);
    const hardwareUsed = await tryEscPosHardwarePrint(escPosBytes);
    if (hardwareUsed) {
      return { channel: hardwareUsed, pdfSaved: pdfResult?.channel === 'save_directory', fileName: pdfResult?.fileName };
    }
  }

  const html = buildThermalPrintHtml(ticket, style, paperWidthMm);
  await printViaHiddenIframe(html);
  return { channel: 'browser_80mm', pdfSaved: pdfResult?.channel === 'save_directory', fileName: pdfResult?.fileName };
}

/**
 * Headless auto-print entrypoint invoked when a new order reaches the restaurant page.
 * Deduplicates across Socket.IO, polling, and page reloads. If printer config hasn't
 * been confirmed yet, opens Printer Config and defers printing until confirmed.
 */
export async function autoPrintOrderOnArrival(order) {
  if (!BILL_PRINT_CONFIG.autoPrintOnNewOrder) return { skipped: 'disabled' };
  if (!order || hasAutoPrintedOrder(order)) return { skipped: 'duplicate' };

  const ticket = normalizeBillPayload(order);
  const enabledTypes = (BILL_PRINT_CONFIG.enabledOrderTypes || []).map((t) =>
    String(t).toLowerCase(),
  );
  if (!enabledTypes.includes(ticket.orderType)) {
    return { skipped: 'order_type' };
  }

  if (!isPrinterConfigured()) {
    const keys = getOrderPrintKeys(order);
    const primaryKey = keys[0] || ticket.orderId;
    pendingPreConfigQueue.set(primaryKey, order);
    openPrinterConfigModal();
    return { skipped: 'awaiting_printer_config', orderId: ticket.orderId };
  }

  const keys = getOrderPrintKeys(order);
  keys.forEach((k) => inFlightPrintSet.add(k));
  try {
    const result = await printThermalOrder(order, {
      style: BILL_PRINT_CONFIG.autoTicketStyle || 'kot',
    });
    markOrderAutoPrinted(order);
    return { ...result, kotLabel: ticket.kotLabel, orderId: ticket.orderId };
  } finally {
    keys.forEach((k) => inFlightPrintSet.delete(k));
  }
}
