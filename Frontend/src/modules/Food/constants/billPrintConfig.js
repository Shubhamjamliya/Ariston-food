/**
 * Thermal KOT / Bill Auto-Print Configuration
 *
 * Change BILL_PRINT_MODE below for code-level defaults:
 *   - 'auto'     : Automatically saves an 80mm thermal PDF in development (import.meta.env.DEV)
 *                  and prints directly on the counter thermal printer in production.
 *   - 'print'    : Always send straight to the printer (WebUSB / WebSerial ESC-POS or 80mm print).
 *   - 'save_pdf' : Always save the 80mm thermal bill PDF automatically.
 *
 * Note: Restaurant staff can also switch mode & pick a local Save Folder from the
 * Restaurant Portal UI before headless auto-printing starts; runtime choices persist in localStorage + IndexedDB.
 */
export const BILL_PRINT_MODE = 'auto'; // 'auto' | 'print' | 'save_pdf'

export const BILL_PRINT_CONFIG = {
  /** Master switch for automatic printing when a new order reaches the restaurant page */
  autoPrintOnNewOrder: true,

  /** Override mode: 'auto' | 'print' | 'save_pdf' */
  mode: BILL_PRINT_MODE,

  /** Prompt restaurant staff to confirm Print vs Save PDF mode + Save Directory before running headless */
  requireConfigBeforeAutoPrint: true,

  /** When in 'print' mode, also save a PDF copy into the selected directory */
  alsoSavePdfWhenPrinting: true,

  /** Order types that auto-print on placement */
  enabledOrderTypes: ['delivery', 'takeaway', 'dining', 'table'],

  /** Thermal paper roll width in mm (80 matches counter POS thermal machines; 58 also supported) */
  paperWidthMm: 80,

  /**
   * Ticket format for automatic printing on new order:
   *   - 'kot'      : Matches the client counter KOT ticket (Date/Time, KOT - #, Type, Table/Order, Item | Special Note | Qty, Customer Notes)
   *   - 'bill'     : Includes itemized rates, taxes, fees & Grand Total on the 80mm slip
   *   - 'kot_bill' : Prints the KOT block followed by the compact Customer Bill totals
   */
  autoTicketStyle: 'kot',

  /** Ticket format when manually clicking "Print bill" on an order */
  manualTicketStyle: 'bill',

  /** Try paired WebUSB / WebSerial thermal printer first (100% silent, zero print dialog) before browser 80mm iframe print */
  preferDirectEscPos: true,

  /** Prefix used when auto-saving PDFs in dev / save_pdf mode */
  pdfFilePrefix: 'KOT-Bill',
};

export const RUNTIME_PRINTER_SETTINGS_KEY = 'food_restaurant_printer_settings_v1';

/** Read persisted runtime printer config saved from the Restaurant Portal UI. */
export function getRuntimePrinterSettings() {
  const defaults = {
    configured: false,
    mode: BILL_PRINT_CONFIG.mode,
    alsoSavePdfWhenPrinting: BILL_PRINT_CONFIG.alsoSavePdfWhenPrinting,
    folderName: '',
    localFolderPath: '',
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(RUNTIME_PRINTER_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const mode = ['auto', 'print', 'save_pdf'].includes(parsed?.mode)
      ? parsed.mode
      : defaults.mode;
    return {
      configured: Boolean(parsed?.configured),
      mode,
      alsoSavePdfWhenPrinting:
        typeof parsed?.alsoSavePdfWhenPrinting === 'boolean'
          ? parsed.alsoSavePdfWhenPrinting
          : defaults.alsoSavePdfWhenPrinting,
      folderName: String(parsed?.folderName || ''),
      localFolderPath: String(parsed?.localFolderPath || ''),
    };
  } catch {
    return defaults;
  }
}

/** Resolve active output mode ('save_pdf' or 'print') honoring runtime UI config, BILL_PRINT_CONFIG.mode & environment. */
export function resolveBillOutputMode(overrideMode) {
  const runtime = getRuntimePrinterSettings();
  const configured = String(overrideMode || runtime.mode || BILL_PRINT_CONFIG.mode || 'auto')
    .toLowerCase()
    .trim();
  if (configured === 'print' || configured === 'save_pdf') {
    return configured;
  }
  const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
  return isDev ? 'save_pdf' : 'print';
}
