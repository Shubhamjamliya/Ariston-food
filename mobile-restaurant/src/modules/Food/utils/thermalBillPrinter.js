// Web: modules/Food/utils/thermalBillPrinter.js. The ticket model, de-duplication and receipt HTML are the web's.
// Native changes (platform only):
//   - WebUSB / WebSerial ESC-POS and the hidden print iframe -> expo-print. "Print" opens Android's print window
//     (it cannot print silently); the KOT and the tax invoice go into one job as two pages.
//   - "Save PDF" keeps the PDFs in the app's documents/bills folder (no folder picker). A manual save also opens
//     the share sheet, so the file can be put anywhere.
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import {
  BILL_PRINT_CONFIG,
  RUNTIME_PRINTER_SETTINGS_KEY,
  getRuntimePrinterSettings,
  resolveBillOutputMode,
} from '@food/constants/billPrintConfig';
import { restaurantAPI } from '@food/api';
import { bogoDishName, isBogoFreeLine } from '@food/utils/bogo';

const PRINTED_STORAGE_KEY = 'food_restaurant_auto_printed_orders_v1';
const MAX_TRACKED_PRINTED_IDS = 300;

const printedMemorySet = new Set();
const inFlightPrintSet = new Set();
const pendingPreConfigQueue = new Map();

export const getPrinterSettings = () => getRuntimePrinterSettings();

export function isPrinterConfigured() {
  if (!BILL_PRINT_CONFIG.requireConfigBeforeAutoPrint) return true;
  return Boolean(getRuntimePrinterSettings().configured);
}

export function openPrinterConfigModal() {
  window.dispatchEvent(new CustomEvent('openRestaurantPrinterConfig'));
}

export function savePrinterSettings(partial = {}) {
  const next = { ...getRuntimePrinterSettings(), ...partial };
  try {
    localStorage.setItem(RUNTIME_PRINTER_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('restaurantPrinterSettingsUpdated', { detail: next }));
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

function formatInvoiceDate(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return formatInvoiceDate(new Date());
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

function formatBillNo(src = {}, orderId = 'ORD') {
  const explicit = String(src.billNo || src.billNumber || src.invoiceNumber || '').trim();
  if (explicit) return explicit;
  const digits = String(orderId || '').replace(/\D/g, '');
  if (digits) return `ATO-${digits.slice(-6).padStart(6, '0')}`;
  return `ATO-${String(orderId || '000001').slice(-6).toUpperCase().padStart(6, '0')}`;
}

function formatMoneyAmount(val) {
  const n = Number(val) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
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
  const givenTax = billing.taxes ?? pricing.tax ?? pricing.gst ?? src.tax;
  const taxes = givenTax == null ? Math.round(subtotal * 5) / 100 : Number(givenTax) || 0;
  const packagingFee = Number(billing.packagingFee ?? pricing.packagingFee ?? 0) || 0;
  const deliveryFee =
    normalizedType === 'delivery'
      ? Number(billing.deliveryFee ?? pricing.deliveryFee ?? src.deliveryFee ?? 0) || 0
      : 0;
  const discount =
    Number(billing.discount ?? pricing.discount ?? 0) +
    Number(billing.couponDiscount ?? pricing.couponDiscount ?? 0) +
    Number(billing.referralDiscount ?? pricing.referralDiscount ?? 0);
  const rawTotal = Number(billing.total ?? pricing.total ?? src.total) || 0;
  const total =
    givenTax != null && rawTotal > 0
      ? rawTotal
      : Math.max(0, Math.round((subtotal + taxes + packagingFee + deliveryFee - discount) * 100) / 100);

  const paymentMethod = String(
    src.paymentMethod || src.payment?.method || src.payment || 'UPI',
  )
    .replace(/_/g, ' ')
    .toUpperCase();

  const paymentStatusRaw = String(src.paymentStatus || src.payment?.status || '')
    .trim()
    .toUpperCase();
  const isPaid =
    paymentStatusRaw === 'PAID' ||
    paymentStatusRaw === 'COMPLETED' ||
    paymentStatusRaw === 'SUCCESS' ||
    (paymentStatusRaw === '' && paymentMethod !== 'COD' && paymentMethod !== 'CASH');
  const paymentBadgeLabel = `${isPaid ? 'PAID' : paymentStatusRaw || 'PENDING'} · ${paymentMethod}`;

  const customerNote = String(
    src.note || src.restaurantNote || src.specialRequest || '',
  ).trim();

  const restaurantName = String(
    src.restaurantName || src.restaurant || 'Ariston The Oasis',
  ).trim();

  const branchLine = String(
    src.branchName || src.restaurantBranch || '',
  )
    .trim()
    .toUpperCase();

  const cleanOrderId = orderId.startsWith('#') ? orderId.slice(1) : orderId;
  const foodId = String(
    src.foodId ||
      src.food_id ||
      raw.foodId ||
      raw.food_id ||
      src.order_id ||
      raw.order_id ||
      cleanOrderId ||
      src.orderMongoId ||
      raw._id ||
      src._id ||
      `ORD-${Date.now()}`,
  )
    .replace(/^#/, '')
    .trim();

  return {
    orderId: cleanOrderId,
    foodId,
    billNo: formatBillNo(src, cleanOrderId),
    kotNumber,
    kotLabel: `KOT - ${kotNumber}`,
    dateTimeLabel: formatReceiptDateTime(src.createdAt || src.updatedAt),
    dateOnlyLabel: formatInvoiceDate(src.createdAt || src.updatedAt),
    orderType: normalizedType,
    orderTypeLabel,
    tableNumber,
    restaurantName,
    branchLine,
    customerName,
    customerPhone,
    customerAddress,
    customerNote,
    items,
    subtotal,
    taxes,
    gstRateLabel: 'GST (5%)',
    packagingFee,
    deliveryFee,
    discount,
    total,
    paymentMethod,
    paymentBadgeLabel,
    isPaid,
  };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildThermalPrintHtml(ticket, style = 'kot', paperWidthMm = 80) {
  if (style === 'bill') {
    const itemsHtml = ticket.items
      .map(
        (it) => `
          <${'tr'}>
            <${'td'} class="c-item">
              <${'div'}>${escapeHtml(it.name)}</${'div'}>
              ${it.specialNote ? `<${'div'} class="sub">(${escapeHtml(it.specialNote)})</${'div'}>` : ''}
            </${'td'}>
            <${'td'} class="c-qty">${it.quantity}</${'td'}>
            <${'td'} class="c-amt">${it.isFree ? 'FREE' : `₹${formatMoneyAmount(it.lineTotal)}`}</${'td'}>
          </${'tr'}>`,
      )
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
    color: #111827;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    font-size: 11.5px;
    line-height: 1.38;
  }
  .slip { padding: 5mm 4mm 6mm; width: ${paperWidthMm}mm; }
  .center { text-align: center; }
  .brand-top { font-weight: 900; font-size: 20px; letter-spacing: 0.6px; color: #B89347; line-height: 1.05; }
  .brand-sub { font-weight: 800; font-size: 14px; letter-spacing: 0.5px; color: #111827; margin-top: 2px; }
  .branch { font-size: 8.8px; color: #6B7280; letter-spacing: 0.6px; text-transform: uppercase; margin-top: 2px; }
  .pill-wrap { margin-top: 5px; }
  .pill { display: inline-block; padding: 2px 10px; border-radius: 999px; background: #DCFCE7; color: #15803D; font-weight: 700; font-size: 9px; letter-spacing: 0.4px; }
  .pill-warn { background: #FEF3C7; color: #B45309; }
  .rule { border-top: 1px solid #E5E7EB; margin: 8px 0; }
  .meta-line { font-size: 11px; margin: 3px 0; }
  .meta-line strong { font-weight: 700; }
  .sec-label { font-size: 9.5px; color: #6B7280; margin: 6px 0 3px; }
  table { width: 100%; border-collapse: collapse; }
  th { font-size: 10.5px; font-weight: 700; text-align: left; padding: 0 0 5px; border-bottom: 1px solid #E5E7EB; color: #111827; }
  td { vertical-align: top; padding: 6px 0; font-size: 11px; border-bottom: 1px solid #F3F4F6; }
  tr:last-child td { border-bottom: none; }
  .c-item { width: 56%; padding-right: 4px; }
  .c-qty { width: 14%; text-align: center; white-space: nowrap; }
  .c-amt { width: 30%; text-align: right; white-space: nowrap; }
  .sub { font-size: 9.5px; color: #6B7280; margin-top: 1px; }
  .tot-row { display: flex; justify-content: space-between; font-size: 11.2px; margin: 3.5px 0; color: #111827; }
  .tot-grand { display: flex; justify-content: space-between; align-items: baseline; font-weight: 800; font-size: 13.5px; margin: 4px 0 5px; }
  .tot-grand-val { color: #B89347; font-size: 14.5px; }
  .thanks { font-weight: 800; font-size: 12px; color: #111827; margin-top: 2px; }
  .hope { font-size: 10px; color: #6B7280; margin-top: 2px; }
  .foot-brand { font-size: 9.5px; color: #6B7280; letter-spacing: 0.5px; margin-top: 2px; text-transform: uppercase; }
</style>
</head>
<body>
  <${'div'} class="slip">
    <${'div'} class="center">
      <${'div'} class="brand-top">ARISTON</${'div'}>
      <${'div'} class="brand-sub">THE OASIS</${'div'}>
      <${'div'} class="branch">${escapeHtml(ticket.branchLine)}</${'div'}>
      <${'div'} class="pill-wrap"><${'span'} class="pill">TAX INVOICE</${'span'}></${'div'}>
    </${'div'}>

    <${'div'} class="rule"></${'div'}>

    <${'div'} class="meta-line"><${'strong'}>Bill No:</${'strong'}> ${escapeHtml(ticket.billNo)}</${'div'}>
    <${'div'} class="meta-line"><${'strong'}>Date:</${'strong'}> ${escapeHtml(ticket.dateOnlyLabel)}</${'div'}>
    <${'div'} class="sec-label">Customer Details</${'div'}>
    <${'div'} class="meta-line"><${'strong'}>Customer:</${'strong'}> ${escapeHtml([ticket.customerName || 'Guest', ticket.customerPhone].filter(Boolean).join(' · '))}</${'div'}>
    <${'div'} class="meta-line"><${'strong'}>Order ID:</${'strong'}> #${escapeHtml(ticket.orderId)}</${'div'}>
    <${'div'} class="meta-line"><${'strong'}>Order Type:</${'strong'}> ${escapeHtml(ticket.orderTypeLabel)}${ticket.tableNumber ? ` (Table ${escapeHtml(ticket.tableNumber)})` : ''}</${'div'}>

    <${'div'} class="rule"></${'div'}>

    <${'table'}>
      <thead>
        <${'tr'}>
          <${'th'}>Item</${'th'}>
          <${'th'} style="text-align:center">Qty</${'th'}>
          <${'th'} style="text-align:right">Amount</${'th'}>
        </${'tr'}>
      </thead>
      <tbody>${itemsHtml}</tbody>
    </${'table'}>

    <${'div'} class="rule"></${'div'}>

    <${'div'} class="tot-row"><${'span'}>Subtotal</${'span'}><${'span'}>₹${ticket.subtotal.toFixed(2)}</${'span'}></${'div'}>
    <${'div'} class="tot-row"><${'span'}>GST (5%)</${'span'}><${'span'}>₹${ticket.taxes.toFixed(2)}</${'span'}></${'div'}>
    ${ticket.packagingFee > 0 ? `<${'div'} class="tot-row"><${'span'}>Packaging</${'span'}><${'span'}>₹${ticket.packagingFee.toFixed(2)}</${'span'}></${'div'}>` : ''}
    ${ticket.deliveryFee > 0 ? `<${'div'} class="tot-row"><${'span'}>Delivery Charge</${'span'}><${'span'}>₹${ticket.deliveryFee.toFixed(2)}</${'span'}></${'div'}>` : ''}
    ${ticket.discount > 0 ? `<${'div'} class="tot-row"><${'span'}>Discount</${'span'}><${'span'}>-₹${ticket.discount.toFixed(2)}</${'span'}></${'div'}>` : ''}

    <${'div'} class="rule"></${'div'}>

    <${'div'} class="tot-grand">
      <${'span'}>Grand Total</${'span'}>
      <${'span'} class="tot-grand-val">₹${ticket.total.toFixed(2)}</${'span'}>
    </${'div'}>
    <${'div'}><${'span'} class="pill${ticket.isPaid ? '' : ' pill-warn'}">${escapeHtml(ticket.paymentBadgeLabel)}</${'span'}></${'div'}>

    <${'div'} class="rule"></${'div'}>

    <${'div'} class="center">
      <${'div'} class="thanks">Thank You for Ordering!</${'div'}>
      <${'div'} class="hope">We hope to serve you again.</${'div'}>
      <${'div'} class="foot-brand">ARISTON THE OASIS</${'div'}>
    </${'div'}>
  </${'div'}>
</body>
</html>`;
  }

  const showBill = style === 'bill' || style === 'kot_bill';
  const rowsHtml = ticket.items
    .map((it) => {
      if (style === 'bill') {
        return `
          <${'tr'}>
            <${'td'} class="c-item"><${'strong'}>${escapeHtml(it.name)}</${'strong'}>${
              it.specialNote ? `<${'div'} class="sub">(${escapeHtml(it.specialNote)})</${'div'}>` : ''
            }</${'td'}>
            <${'td'} class="c-qty">${it.quantity}</${'td'}>
            <${'td'} class="c-amt">${it.isFree ? 'FREE' : `₹${it.lineTotal.toFixed(2)}`}</${'td'}>
          </${'tr'}>`;
      }
      return `
        <${'tr'}>
          <${'td'} class="c-item"><${'strong'}>${escapeHtml(it.name)}</${'strong'}></${'td'}>
          <${'td'} class="c-note">${escapeHtml(it.specialNote || '')}</${'td'}>
          <${'td'} class="c-qty"><${'strong'}>${it.quantity}</${'strong'}></${'td'}>
        </${'tr'}>`;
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
  <${'div'} class="slip">
    ${style === 'bill' ? `<${'div'} class="center rest">${escapeHtml(ticket.restaurantName)}</${'div'}>` : ''}
    <${'div'} class="center">${escapeHtml(ticket.dateTimeLabel)}</${'div'}>
    <${'div'} class="center kot">${escapeHtml(ticket.kotLabel)}</${'div'}>
    <${'div'} class="center type">${escapeHtml(ticket.orderTypeLabel)}</${'div'}>
    <${'div'} class="center subhead">${
      ticket.tableNumber
        ? `Table No: ${escapeHtml(ticket.tableNumber)}`
        : `Order #${escapeHtml(ticket.orderId)}`
    }</${'div'}>
    <${'div'} class="rule"></${'div'}>
    <${'table'}>
      <thead>
        <${'tr'}>
          <${'th'}>Item</${'th'}>
          ${style === 'bill' ? `<${'th'} style="text-align:right">Qty</${'th'}><${'th'} style="text-align:right">Amt</${'th'}>` : `<${'th'}>Special Note</${'th'}><${'th'} style="text-align:right">Qty</${'th'}>`}
        </${'tr'}>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </${'table'}>
    <${'div'} class="rule"></${'div'}>
    ${
      ticket.customerName || ticket.customerPhone
        ? `<${'div'} class="meta">Customer: ${escapeHtml([ticket.customerName, ticket.customerPhone].filter(Boolean).join(' · '))}</${'div'}>`
        : ''
    }
    ${
      ticket.orderType === 'delivery' && ticket.customerAddress
        ? `<${'div'} class="meta">Address: ${escapeHtml(ticket.customerAddress)}</${'div'}>`
        : ''
    }
    <${'div'} class="notes">Customer Notes: ${escapeHtml(ticket.customerNote || '-')}</${'div'}>
    ${
      showBill
        ? `<${'div'} class="rule"></${'div'}>
           <${'div'} class="tot-row"><${'span'}>Subtotal</${'span'}><${'span'}>₹${ticket.subtotal.toFixed(2)}</${'span'}></${'div'}>
           ${ticket.packagingFee > 0 ? `<${'div'} class="tot-row"><${'span'}>Packaging</${'span'}><${'span'}>₹${ticket.packagingFee.toFixed(2)}</${'span'}></${'div'}>` : ''}
           ${ticket.taxes > 0 ? `<${'div'} class="tot-row"><${'span'}>Taxes</${'span'}><${'span'}>₹${ticket.taxes.toFixed(2)}</${'span'}></${'div'}>` : ''}
           ${ticket.deliveryFee > 0 ? `<${'div'} class="tot-row"><${'span'}>Delivery Fee</${'span'}><${'span'}>₹${ticket.deliveryFee.toFixed(2)}</${'span'}></${'div'}>` : ''}
           ${ticket.discount > 0 ? `<${'div'} class="tot-row"><${'span'}>Discount</${'span'}><${'span'}>-₹${ticket.discount.toFixed(2)}</${'span'}></${'div'}>` : ''}
           <${'div'} class="tot-grand"><${'span'}>TOTAL</${'span'}><${'span'}>₹${ticket.total.toFixed(2)}</${'span'}></${'div'}>
           <${'div'} class="meta">Payment: ${escapeHtml(ticket.paymentMethod)}</${'div'}>`
        : ''
    }
  </${'div'}>
</body>
</html>`;
}

const mmToPt = (mm) => Math.round((mm / 25.4) * 72);

// One roll-sized page; the height follows the number of lines so the slip is not cut or padded much.
const pageSize = (rows, paperWidthMm) => ({ width: mmToPt(paperWidthMm), height: 430 + rows * 36 });

async function savePdf(html, fileName, rows, paperWidthMm, share) {
  const { uri } = await Print.printToFileAsync({ html, ...pageSize(rows, paperWidthMm) });
  const dir = new Directory(Paths.document, 'bills');
  if (!dir.exists) dir.create();
  const target = new File(dir, fileName);
  if (target.exists) target.delete();
  await new File(uri).copy(target);
  if (share && (await Sharing.isAvailableAsync())) {
    await Sharing.shareAsync(target.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: fileName });
  }
  return { channel: 'save_pdf', fileName };
}

/** Puts several complete ticket documents into one print job (one page each), keeping each one's own styles. */
function joinTickets(documents) {
  if (documents.length === 1) return documents[0];
  let css = '';
  let body = '';
  documents.forEach((html, i) => {
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] || '';
    css += style.replace(/([^{}]+)\{([^{}]*)\}/g, (rule, selector, declarations) => {
      const sel = selector.trim();
      if (sel.startsWith('@page')) return i === 0 ? rule : '';
      const scoped = sel.split(',').map((part) => {
        const p = part.trim();
        return p === 'html' || p === 'body' ? `.tkt${i}` : `.tkt${i} ${p}`;
      });
      return `\n${[...new Set(scoped)].join(', ')} {${declarations}}`;
    });
    const inner = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] || '';
    body += `<${'div'} class="tkt${i}" style="${i ? 'page-break-before:always' : ''}">${inner}</${'div'}>`;
  });
  return `<!doctype html><html><head><meta charset="utf-8" /><style>${css}</style></head><body>${body}</body></html>`;
}

const safeId = (ticket) => String(ticket.foodId || ticket.orderId || `ORD-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');

const ticketFileName = (ticket, style) =>
  style === 'bill'
    ? `Bill-${safeId(ticket)}.pdf`
    : `${BILL_PRINT_CONFIG.pdfFilePrefix || 'KOT-Bill'}-${safeId(ticket)}-KOT${ticket.kotNumber}.pdf`;

/**
 * Print or save the thermal bill/KOT for an order according to printer config.
 * Generates both the primary ticket and the 2nd bill (KOT + Tax Invoice) at the same time.
 * options.share: open the share sheet after saving (manual actions only).
 */
export async function printThermalOrder(order, options = {}) {
  const mode = resolveBillOutputMode(options.mode);
  const runtime = getRuntimePrinterSettings();
  const style = options.style || BILL_PRINT_CONFIG.autoTicketStyle || 'kot';
  const styles = options.skipSecondary ? [style] : [style, style === 'bill' ? 'kot' : 'bill'];
  const paperWidthMm = Number(options.paperWidthMm || BILL_PRINT_CONFIG.paperWidthMm) || 80;
  const ticket = normalizeBillPayload(order);
  const documents = styles.map((s) => buildThermalPrintHtml(ticket, s, paperWidthMm));
  const rows = ticket.items.length;

  if (mode === 'save_pdf') {
    // the second ticket first, so the share sheet shows the requested one
    for (let i = styles.length - 1; i > 0; i -= 1) {
      await savePdf(documents[i], ticketFileName(ticket, styles[i]), rows, paperWidthMm, false).catch(() => null);
    }
    return savePdf(documents[0], ticketFileName(ticket, style), rows, paperWidthMm, options.share);
  }

  if (runtime.alsoSavePdfWhenPrinting || options.alsoSavePdf) {
    for (let i = 0; i < styles.length; i += 1) {
      await savePdf(documents[i], ticketFileName(ticket, styles[i]), rows, paperWidthMm, false).catch(() => null);
    }
  }
  await Print.printAsync({ html: joinTickets(documents), ...pageSize(rows, paperWidthMm) });
  return { channel: 'print', fileName: ticketFileName(ticket, style) };
}

/**
 * Prints the customer bill of one order, read fresh from the server so items and totals are complete.
 * `fallback` (what the screen already has) is used if the server cannot be reached.
 */
export async function printOrderBill(orderId, fallback) {
  let order = null;
  try {
    const response = await restaurantAPI.getOrderById(orderId);
    order = response?.data?.data?.order || response?.data?.data || null;
  } catch {
    // offline or unknown id: print from what the screen has
  }
  order = order || fallback;
  if (!order?.items?.length) throw new Error('Order details could not be loaded');
  const restaurantName = order.restaurantName || order.restaurantId?.restaurantName || order.restaurant?.restaurantName;
  return printThermalOrder(
    { ...order, restaurantName: restaurantName || 'Ariston' },
    { style: BILL_PRINT_CONFIG.manualTicketStyle, skipSecondary: true },
  );
}

/**
 * Auto-print entrypoint for a new order. De-duplicates across Socket.IO, polling and app restarts. If the printer
 * setup is not confirmed yet, it opens the setup popup and prints after it is saved.
 */
export async function autoPrintOrderOnArrival(order) {
  if (!BILL_PRINT_CONFIG.autoPrintOnNewOrder) return { skipped: 'disabled' };
  if (!order || hasAutoPrintedOrder(order)) return { skipped: 'duplicate' };

  const ticket = normalizeBillPayload(order);
  const enabledTypes = (BILL_PRINT_CONFIG.enabledOrderTypes || []).map((t) => String(t).toLowerCase());
  if (!enabledTypes.includes(ticket.orderType)) return { skipped: 'order_type' };

  if (!isPrinterConfigured()) {
    const keys = getOrderPrintKeys(order);
    pendingPreConfigQueue.set(keys[0] || ticket.orderId, order);
    openPrinterConfigModal();
    return { skipped: 'awaiting_printer_config', orderId: ticket.orderId };
  }

  const keys = getOrderPrintKeys(order);
  keys.forEach((k) => inFlightPrintSet.add(k));
  try {
    const result = await printThermalOrder(order, { style: BILL_PRINT_CONFIG.autoTicketStyle || 'kot' });
    markOrderAutoPrinted(order);
    return { ...result, kotLabel: ticket.kotLabel, orderId: ticket.orderId };
  } finally {
    keys.forEach((k) => inFlightPrintSet.delete(k));
  }
}

function buildDiningAdvanceReceiptHtml(booking, paperWidthMm = 80) {
  const widthCss = `${paperWidthMm}mm`;
  const pricing = booking?.pricing || {};
  const restName = escapeHtml(booking?.restaurant?.restaurantName || booking?.restaurant?.name || 'Restaurant');
  const gstin = escapeHtml(pricing.gstin || booking?.restaurant?.gstNumber || '');
  const guestName = escapeHtml(booking?.user?.name || booking?.guestName || 'Guest');
  const guestPhone = escapeHtml(booking?.user?.phone || booking?.guestPhone || '');
  const bookingId = escapeHtml(booking?.bookingId || booking?._id || '');
  const billNumber = escapeHtml(booking?.bill?.billNumber || `TBA-${bookingId}`);
  const gstRate = Number(pricing.gstRate ?? 5);
  const halfRate = Number((gstRate / 2).toFixed(2));
  const baseAmt = Number(pricing.baseAmount || 0).toFixed(2);
  const cgstAmt = Number(pricing.cgst || 0).toFixed(2);
  const sgstAmt = Number(pricing.sgst || 0).toFixed(2);
  const totalAmt = Number(pricing.totalAmount || 0).toFixed(2);
  const dateStr = booking?.date ? new Date(booking.date).toLocaleDateString('en-IN') : '';
  const timeStr = escapeHtml(booking?.timeSlot || '');
  const tableStr = escapeHtml(booking?.tableName || booking?.table?.name || '');

  const paymentLabel = booking?.payment?.method === 'cash' ? 'Payable at Restaurant (Cash)' : 'Total Paid (Razorpay)';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Table Booking Advance Receipt - ${bookingId}</title>
<style>
  @page { size: ${widthCss} auto; margin: 2mm; }
  body { font-family: monospace; width: ${widthCss}; margin: 0 auto; padding: 6px; font-size: 12px; color: #000; }
  .center { text-align: center; }
  .bold { font-weight: bold; }
  .line { border-top: 1px dashed #000; margin: 6px 0; }
  .row { display: flex; justify-content: space-between; margin: 3px 0; }
  .small { font-size: 10px; }
</style>
</head>
<body>
  <${'div'} class="center bold" style="font-size:14px;">${restName}</${'div'}>
  ${gstin ? `<${'div'} class="center small">GSTIN: ${gstin}</${'div'}>` : ''}
  <${'div'} class="center bold" style="margin-top:4px;">Table Booking Advance Receipt</${'div'}>
  <${'div'} class="line"></${'div'}>
  <${'div'} class="row"><${'span'}>Bill No:</${'span'}><${'span'}>${billNumber}</${'span'}></${'div'}>
  <${'div'} class="row"><${'span'}>Booking ID:</${'span'}><${'span'}>${bookingId}</${'span'}></${'div'}>
  <${'div'} class="row"><${'span'}>Guest:</${'span'}><${'span'}>${guestName}</${'span'}></${'div'}>
  ${guestPhone ? `<${'div'} class="row"><${'span'}>Phone:</${'span'}><${'span'}>${guestPhone}</${'span'}></${'div'}>` : ''}
  <${'div'} class="row"><${'span'}>Table / Guests:</${'span'}><${'span'}>${tableStr} (${booking?.guests || 1}p)</${'span'}></${'div'}>
  <${'div'} class="row"><${'span'}>Slot:</${'span'}><${'span'}>${dateStr} ${timeStr}</${'span'}></${'div'}>
  <${'div'} class="line"></${'div'}>
  <${'div'} class="row bold"><${'span'}>Table Booking Advance</${'span'}><${'span'}>₹${totalAmt}</${'span'}></${'div'}>
  <${'div'} class="row small"><${'span'}>Taxable Value</${'span'}><${'span'}>₹${baseAmt}</${'span'}></${'div'}>
  <${'div'} class="row small"><${'span'}>CGST (${halfRate}%)</${'span'}><${'span'}>₹${cgstAmt}</${'span'}></${'div'}>
  <${'div'} class="row small"><${'span'}>SGST (${halfRate}%)</${'span'}><${'span'}>₹${sgstAmt}</${'span'}></${'div'}>
  <${'div'} class="line"></${'div'}>
  <${'div'} class="row bold" style="font-size:13px;"><${'span'}>${paymentLabel}</${'span'}><${'span'}>₹${totalAmt}</${'span'}></${'div'}>
  <${'div'} class="small" style="margin-top:6px;">Advance will be deducted from your final food bill.</${'div'}>
</body>
</html>`;
}

export async function printDiningAdvanceBill(booking, options = {}) {
  const mode = resolveBillOutputMode(options.mode);
  const paperWidthMm = Number(options.paperWidthMm || BILL_PRINT_CONFIG.paperWidthMm) || 80;
  const html = buildDiningAdvanceReceiptHtml(booking, paperWidthMm);
  const fileName = String(booking?.bill?.fileName || `dining-bill-${booking?.bookingId || booking?._id}.pdf`).replace(/[\\/]/g, '-');

  if (mode === 'save_pdf') return savePdf(html, fileName, 4, paperWidthMm, options.share);
  await Print.printAsync({ html, ...pageSize(4, paperWidthMm) });
  return { channel: 'print', fileName };
}

export async function autoPrintDiningBookingOnArrival(booking) {
  if (!booking || booking?.payment?.status !== 'paid' || !(Number(booking?.pricing?.totalAmount) > 0)) {
    return { skipped: 'not_paid' };
  }
  if (booking?.bill?.status === 'printed') {
    return { skipped: 'already_printed' };
  }
  const key = `dining_${booking.bookingId || booking._id}`;
  if (printedMemorySet.has(key) || inFlightPrintSet.has(key) || hasAutoPrintedOrder({ orderId: key })) {
    return { skipped: 'duplicate' };
  }
  if (!isPrinterConfigured()) {
    return { skipped: 'printer_not_configured' };
  }

  inFlightPrintSet.add(key);
  try {
    const result = await printDiningAdvanceBill(booking);
    markOrderAutoPrinted({ orderId: key });
    return result;
  } finally {
    inFlightPrintSet.delete(key);
  }
}
