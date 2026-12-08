// Web: components/restaurant/PrinterConfigModal.jsx. Same popup, modes, texts and buttons.
// Native: no folder picker and no USB pairing (browser APIs). The directory box says where the PDFs are kept, and
// Print mode uses Android's print window (see utils/thermalBillPrinter.js).
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Check, FolderOpen, HardDriveDownload, Printer, RefreshCw, X } from 'lucide-react-native';
import { toast } from '@/lib/toast';
import { Dialog, Text } from '@/native/ui';
import { alpha, colors, sp } from '@/theme';
import { BILL_PRINT_CONFIG, resolveBillOutputMode } from '@food/constants/billPrintConfig';
import { getPrinterSettings, isPrinterConfigured, printThermalOrder, savePrinterSettings } from '@food/utils/thermalBillPrinter';

const ACCENT = '#B80B3D';

const currentMode = () => {
  const s = getPrinterSettings();
  return s.mode === 'print' || s.mode === 'save_pdf' ? s.mode : resolveBillOutputMode();
};

function ModeCard({ active, icon: Icon, title, body, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: active }} style={[styles.modeCard, active && styles.modeCardActive]}>
      <View style={styles.between}>
        <Icon size={20} color={active ? ACCENT : colors.slate[500]} />
        {active ? (
          <View style={styles.tick}>
            <Check size={12} color={colors.white} />
          </View>
        ) : null}
      </View>
      <Text style={styles.modeTitle}>{title}</Text>
      <Text style={styles.modeBody}>{body}</Text>
    </Pressable>
  );
}

export default function PrinterConfigModal() {
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(() => !isPrinterConfigured());
  const [mode, setMode] = useState(currentMode);
  const [alsoSavePdf, setAlsoSavePdf] = useState(() => getPrinterSettings().alsoSavePdfWhenPrinting !== false);
  const [busy, setBusy] = useState(false);
  const [alreadyConfigured, setAlreadyConfigured] = useState(() => isPrinterConfigured());

  const refresh = useCallback(() => {
    const settings = getPrinterSettings();
    setAlreadyConfigured(Boolean(settings.configured));
    setMode(currentMode());
    setAlsoSavePdf(settings.alsoSavePdfWhenPrinting !== false);
  }, []);

  useEffect(() => {
    const onOpen = () => {
      refresh();
      setOpen(true);
    };
    window.addEventListener('openRestaurantPrinterConfig', onOpen);
    window.addEventListener('restaurantPrinterSettingsUpdated', refresh);
    return () => {
      window.removeEventListener('openRestaurantPrinterConfig', onOpen);
      window.removeEventListener('restaurantPrinterSettingsUpdated', refresh);
    };
  }, [refresh]);

  const handleTestSample = async () => {
    setBusy(true);
    try {
      savePrinterSettings({ mode, alsoSavePdfWhenPrinting: alsoSavePdf });
      const sampleOrder = {
        orderId: 'TEST-101',
        orderType: 'dining',
        kotNumber: 13,
        tableNumber: 'T1',
        restaurantName: 'Ariston Cafe',
        items: [{ name: 'Espresso 30', quantity: 1, price: 120 }],
        note: 'Test thermal ticket',
        payment: { method: 'cash' },
        pricing: { subtotal: 120, total: 120 },
        createdAt: new Date().toISOString(),
      };
      const res = await printThermalOrder(sampleOrder, {
        mode,
        style: BILL_PRINT_CONFIG.autoTicketStyle || 'kot',
        alsoSavePdf: mode === 'print' && alsoSavePdf,
        share: true,
      });
      toast.success(res?.channel === 'save_pdf' ? `Saved sample PDF (${res.fileName})` : 'Sent sample KOT to printer');
    } catch (err) {
      toast.error(err?.message || 'Test failed');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = () => {
    savePrinterSettings({ configured: true, mode, alsoSavePdfWhenPrinting: alsoSavePdf });
    toast.success(mode === 'save_pdf' ? 'Headless auto-save PDF enabled' : 'Auto-print enabled');
    setOpen(false);
  };

  const close = () => setOpen(false);

  return (
    <Dialog open={open} onClose={close} dismissible={alreadyConfigured} style={styles.dialog}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <View style={styles.row}>
            <View style={styles.headIcon}>
              <Printer size={16} color={ACCENT} />
            </View>
            <Text style={styles.title}>Bill & KOT Printer Setup</Text>
          </View>
          <Text style={styles.subtitle}>Choose how Delivery, Takeaway & Table orders output bills automatically when placed.</Text>
        </View>
        {alreadyConfigured ? (
          <Pressable onPress={close} accessibilityLabel="Close printer setup" style={styles.closeBtn}>
            <X size={16} color={colors.slate[400]} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView style={{ maxHeight: height * 0.55 }} contentContainerStyle={styles.body}>
        <ModeCard
          active={mode === 'print'}
          icon={Printer}
          title="Print Mode"
          body="Print 80mm KOT through the phone's print window & optionally save a PDF copy."
          onPress={() => setMode('print')}
        />
        <ModeCard
          active={mode === 'save_pdf'}
          icon={HardDriveDownload}
          title="Save PDF Mode"
          body="Save all incoming order KOT bills silently as 80mm PDFs on this phone."
          onPress={() => setMode('save_pdf')}
        />

        <View style={styles.dirBox}>
          <View style={styles.row}>
            <FolderOpen size={14} color={ACCENT} />
            <Text style={styles.dirLabel}>PDF SAVE DIRECTORY</Text>
          </View>
          <Text style={styles.dirText}>PDFs are kept inside this app. Saving a bill by hand also opens the share sheet so you can keep a copy anywhere.</Text>

          {mode === 'print' ? (
            <Pressable
              onPress={() => setAlsoSavePdf((v) => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: alsoSavePdf }}
              style={styles.checkRow}
            >
              <View style={[styles.checkbox, alsoSavePdf && styles.checkboxOn]}>{alsoSavePdf ? <Check size={12} color={colors.white} /> : null}</View>
              <Text style={styles.checkText}>Also save a PDF copy whenever a bill prints</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable onPress={handleTestSample} disabled={busy} style={[styles.outlineBtn, busy && styles.disabled]}>
          {busy ? <ActivityIndicator size={14} color={colors.slate[700]} /> : <RefreshCw size={14} color={colors.slate[700]} />}
          <Text style={styles.outlineText}>Test Sample KOT</Text>
        </Pressable>
        <View style={styles.row}>
          {alreadyConfigured ? (
            <Pressable onPress={close} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={handleConfirm} disabled={busy} style={[styles.primaryBtn, busy && styles.disabled]}>
            <Text style={styles.primaryText}>Save & Enable Auto-Print</Text>
          </Pressable>
        </View>
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: sp(2) },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 20 },
  dialog: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.slate[200] },
  header: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: sp(6), paddingVertical: sp(4), borderBottomWidth: 1, borderBottomColor: colors.slate[100] },
  headIcon: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.rose[50], alignItems: 'center', justifyContent: 'center' },
  title: { flexShrink: 1, fontSize: 16, fontWeight: '700', color: colors.slate[900] },
  subtitle: { marginTop: sp(1), fontSize: 12, lineHeight: 16, color: colors.slate[500] },
  closeBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: sp(6), paddingVertical: sp(5), gap: sp(3) },
  modeCard: { borderWidth: 1, borderColor: colors.slate[200], borderRadius: 12, padding: sp(4) },
  modeCardActive: { borderColor: ACCENT, backgroundColor: alpha(colors.rose[50], 0.4) },
  tick: { width: 20, height: 20, borderRadius: 10, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  modeTitle: { marginTop: sp(2.5), fontSize: 14, fontWeight: '700', color: colors.slate[900] },
  modeBody: { marginTop: sp(1), fontSize: 12, lineHeight: 19, color: colors.slate[500] },
  dirBox: { borderWidth: 1, borderColor: colors.slate[200], borderRadius: 12, backgroundColor: alpha(colors.slate[50], 0.7), padding: sp(4) },
  dirLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4, color: colors.slate[700] },
  dirText: { marginTop: sp(1.5), fontSize: 12, lineHeight: 17, color: colors.slate[500] },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: sp(2.5), marginTop: sp(3), paddingTop: sp(3), borderTopWidth: 1, borderTopColor: colors.slate[200] },
  checkbox: { width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: colors.slate[300], alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  checkText: { flex: 1, fontSize: 12, fontWeight: '500', color: colors.slate[700] },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: sp(2), paddingHorizontal: sp(6), paddingVertical: sp(3.5), borderTopWidth: 1, borderTopColor: colors.slate[100], backgroundColor: alpha(colors.slate[50], 0.6) },
  outlineBtn: { flexDirection: 'row', alignItems: 'center', gap: sp(1.5), borderWidth: 1, borderColor: colors.slate[300], backgroundColor: colors.white, borderRadius: 8, paddingHorizontal: sp(3.5), paddingVertical: sp(2) },
  outlineText: { fontSize: 12, fontWeight: '600', color: colors.slate[700] },
  cancelBtn: { paddingHorizontal: sp(3.5), paddingVertical: sp(2) },
  cancelText: { fontSize: 12, fontWeight: '600', color: colors.slate[600] },
  primaryBtn: { backgroundColor: ACCENT, borderRadius: 8, paddingHorizontal: sp(4), paddingVertical: sp(2) },
  primaryText: { fontSize: 12, fontWeight: '700', color: colors.white },
  disabled: { opacity: 0.5 },
});
