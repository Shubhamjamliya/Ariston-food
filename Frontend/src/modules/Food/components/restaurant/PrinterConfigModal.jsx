import { useCallback, useEffect, useState } from "react"
import { Check, FolderOpen, HardDriveDownload, Printer, RefreshCw, ShieldCheck, Usb, X } from "lucide-react"
import { toast } from "sonner"
import { BILL_PRINT_CONFIG, resolveBillOutputMode } from "@food/constants/billPrintConfig"
import {
  clearPdfSaveDirectory,
  connectThermalPrinter,
  ensurePdfDirectoryPermission,
  getPrinterSettings,
  getSavedPdfDirectoryStatus,
  getThermalPrinterSummary,
  isPrinterConfigured,
  pickPdfSaveDirectory,
  printThermalOrder,
  savePrinterSettings,
  supportsDirectoryPicker,
} from "@food/utils/thermalBillPrinter"

export default function PrinterConfigModal() {
  const [open, setOpen] = useState(() => !isPrinterConfigured())
  const [mode, setMode] = useState(() => {
    const s = getPrinterSettings()
    return s.mode === "print" || s.mode === "save_pdf" ? s.mode : resolveBillOutputMode()
  })
  const [alsoSavePdfWhenPrinting, setAlsoSavePdfWhenPrinting] = useState(
    () => getPrinterSettings().alsoSavePdfWhenPrinting !== false,
  )
  const [dirStatus, setDirStatus] = useState({
    supported: supportsDirectoryPicker(),
    hasHandle: false,
    folderName: "",
    permissionState: "none",
  })
  const [hardwareConnected, setHardwareConnected] = useState(false)
  const [hardwareLabel, setHardwareLabel] = useState("")
  const [fallbackNotice, setFallbackNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const [alreadyConfigured, setAlreadyConfigured] = useState(() => isPrinterConfigured())

  const refreshStatus = useCallback(async () => {
    const settings = getPrinterSettings()
    setAlreadyConfigured(Boolean(settings.configured))
    setMode(settings.mode === "print" || settings.mode === "save_pdf" ? settings.mode : resolveBillOutputMode())
    setAlsoSavePdfWhenPrinting(settings.alsoSavePdfWhenPrinting !== false)
    const [dir, summary] = await Promise.all([
      getSavedPdfDirectoryStatus().catch(() => ({
        supported: supportsDirectoryPicker(),
        hasHandle: false,
        folderName: "",
        permissionState: "none",
      })),
      getThermalPrinterSummary().catch(() => ({ hardwareConnected: false, label: "" })),
    ])
    setDirStatus(dir)
    setHardwareConnected(Boolean(summary.hardwareConnected))
    setHardwareLabel(summary.label || "")
  }, [])

  useEffect(() => {
    refreshStatus()
    const onOpen = () => {
      refreshStatus()
      setOpen(true)
    }
    const onUpdated = () => refreshStatus()
    window.addEventListener("openRestaurantPrinterConfig", onOpen)
    window.addEventListener("restaurantPrinterSettingsUpdated", onUpdated)
    return () => {
      window.removeEventListener("openRestaurantPrinterConfig", onOpen)
      window.removeEventListener("restaurantPrinterSettingsUpdated", onUpdated)
    }
  }, [refreshStatus])

  if (!open) return null

  const handlePickDirectory = async () => {
    setBusy(true)
    setFallbackNotice("")
    try {
      const res = await pickPdfSaveDirectory()
      await refreshStatus()
      if (res.ok) {
        toast.success(`PDF save folder selected: ${res.folderName}`)
      } else if (!res.cancelled) {
        setFallbackNotice(res.message)
        toast.info(res.message)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleGrantFolderPermission = async () => {
    const granted = await ensurePdfDirectoryPermission()
    await refreshStatus()
    if (granted) toast.success("Folder write permission granted")
    else toast.error("Folder permission not granted")
  }

  const handleConnectPrinter = async () => {
    const res = await connectThermalPrinter()
    await refreshStatus()
    if (res.ok) toast.success(`Connected: ${res.name}`)
    else toast.info(res.message)
  }

  const handleTestSample = async () => {
    setBusy(true)
    try {
      if (dirStatus.hasHandle && dirStatus.permissionState === "prompt") {
        await ensurePdfDirectoryPermission()
      }
      savePrinterSettings({ mode, alsoSavePdfWhenPrinting })
      const sampleOrder = {
        orderId: "TEST-101",
        orderType: "dining",
        kotNumber: 13,
        tableNumber: "T1",
        restaurantName: "Ariston Cafe",
        items: [{ name: "Espresso 30", quantity: 1, price: 120 }],
        note: "Test thermal ticket",
        payment: { method: "cash" },
        pricing: { subtotal: 120, total: 120 },
        createdAt: new Date().toISOString(),
      }
      const res = await printThermalOrder(sampleOrder, {
        mode,
        style: BILL_PRINT_CONFIG.autoTicketStyle || "kot",
        alsoSavePdf: mode === "print" && alsoSavePdfWhenPrinting,
      })
      if (res?.channel === "save_directory") {
        toast.success(`Saved sample PDF to "${res.folderName || dirStatus.folderName}"`)
      } else if (res?.channel === "save_pdf") {
        toast.success(`Downloaded sample PDF (${res.fileName})`)
      } else if (res?.pdfSaved) {
        toast.success(`Printed sample KOT & saved PDF copy to folder (${res.fileName})`)
      } else {
        toast.success("Sent sample KOT to printer")
      }
      await refreshStatus()
    } catch (err) {
      toast.error(err?.message || "Test failed")
    } finally {
      setBusy(false)
    }
  }

  const handleConfirm = async () => {
    setBusy(true)
    try {
      if (dirStatus.hasHandle && dirStatus.permissionState === "prompt") {
        await ensurePdfDirectoryPermission()
      }
      savePrinterSettings({
        configured: true,
        mode,
        alsoSavePdfWhenPrinting,
      })
      toast.success(
        mode === "save_pdf"
          ? `Headless auto-save PDF enabled${dirStatus.folderName ? ` (${dirStatus.folderName})` : ""}`
          : "Headless thermal printing enabled",
      )
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-rose-50 text-[#B80B3D]">
                <Printer className="h-4 w-4" />
              </div>
              <h2 className="text-base font-bold text-slate-900">Bill &amp; KOT Printer Setup</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Choose how Delivery, Takeaway &amp; Table orders output bills automatically when placed.
            </p>
          </div>
          {alreadyConfigured && (
            <button
              onClick={() => setOpen(false)}
              className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close printer setup"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto px-6 py-5">
          {/* Output mode selection */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode("print")}
              className={`flex flex-col items-start rounded-xl border p-4 text-left transition-all ${
                mode === "print"
                  ? "border-[#B80B3D] bg-rose-50/40 ring-2 ring-[#B80B3D]/15"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <Printer className={`h-5 w-5 ${mode === "print" ? "text-[#B80B3D]" : "text-slate-500"}`} />
                {mode === "print" && (
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-[#B80B3D] text-white">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </div>
              <p className="mt-2.5 text-sm font-bold text-slate-900">Print Mode</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Print 80mm KOT directly on the thermal printer &amp; optionally save a PDF copy to folder.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode("save_pdf")}
              className={`flex flex-col items-start rounded-xl border p-4 text-left transition-all ${
                mode === "save_pdf"
                  ? "border-[#B80B3D] bg-rose-50/40 ring-2 ring-[#B80B3D]/15"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <HardDriveDownload className={`h-5 w-5 ${mode === "save_pdf" ? "text-[#B80B3D]" : "text-slate-500"}`} />
                {mode === "save_pdf" && (
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-[#B80B3D] text-white">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </div>
              <p className="mt-2.5 text-sm font-bold text-slate-900">Save PDF Mode</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Save all incoming order KOT bills silently as 80mm PDFs into your selected folder.
              </p>
            </button>
          </div>

          {/* Save Directory Picker */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <FolderOpen className="h-3.5 w-3.5 text-[#B80B3D]" />
                  PDF Save Directory
                </p>
                {dirStatus.hasHandle ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 border border-slate-200">
                      {dirStatus.folderName}
                    </span>
                    {dirStatus.permissionState === "granted" ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                        <ShieldCheck className="h-3.5 w-3.5" /> Write access granted
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleGrantFolderPermission}
                        className="text-xs font-semibold text-amber-700 underline hover:text-amber-800"
                      >
                        Grant write access
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    {dirStatus.supported
                      ? "No folder chosen yet — select a folder to save all KOT PDFs directly inside it."
                      : "Select a save folder (full direct-to-folder write works on Chrome/Edge via localhost or HTTPS)."}
                  </p>
                )}
                {fallbackNotice ? (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-700">{fallbackNotice}</p>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePickDirectory}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#B80B3D]" />
                  {dirStatus.hasHandle ? "Change Folder" : "Select Folder"}
                </button>
                {dirStatus.hasHandle && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={clearPdfSaveDirectory}
                    className="rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-200/70"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {mode === "print" && (
              <label className="mt-3 flex cursor-pointer items-center gap-2.5 border-t border-slate-200/80 pt-3 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={alsoSavePdfWhenPrinting}
                  onChange={(e) => setAlsoSavePdfWhenPrinting(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#B80B3D] focus:ring-[#B80B3D]"
                />
                <span>Also save a PDF copy in this selected directory whenever a bill prints</span>
              </label>
            )}
          </div>

          {/* Thermal USB / Serial Pairing when in Print Mode */}
          {mode === "print" && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3">
              <div>
                <p className="text-xs font-bold text-slate-800">Thermal Printer Hardware (Optional)</p>
                <p className="text-[11px] text-slate-500">
                  {hardwareConnected
                    ? `${hardwareLabel} — zero-dialog silent print active.`
                    : "Pair once via USB/Serial for silent ESC-POS printing, or use 80mm silent browser print (--kiosk-printing)."}
                </p>
              </div>
              <button
                type="button"
                onClick={handleConnectPrinter}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Usb className="h-3.5 w-3.5" />
                {hardwareConnected ? "Re-pair" : "Connect USB"}
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleTestSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            Test Sample KOT
          </button>

          <div className="flex items-center gap-2">
            {alreadyConfigured && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirm}
              className="rounded-lg bg-[#B80B3D] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#9c0833] disabled:opacity-50"
            >
              Save &amp; Enable Auto-Print
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
