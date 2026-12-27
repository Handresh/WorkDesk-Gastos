import React, { useEffect, useRef, useState } from 'react';
import { Camera, Image, Plus, RotateCcw, ScanLine, Sparkles, X } from 'lucide-react';
import {
  COMMON_UNITS,
  formatCLP,
  formatNumberEsCL,
  getTodayISO,
  parseLocalizedNumber,
  roundCLP,
} from '@/domain/currency';
import {
  computeDocumentTotals,
  inferStockCategoryFromScannedItem,
  recalculateUnitPriceFromSubtotal,
} from '@/domain/receiptCalculator';
import type { DocumentType, FieldExpenseCategory, StockCategory } from '@/domain/types';
import { analyzeReceipt, compressImageToBase64 } from '@/infrastructure/ai/geminiScanner';
import { useGastos } from '@/state/GastosContext';

interface ReceiptScannerModalProps {
  open: boolean;
  onClose: () => void;
}

interface DraftLine {
  categoria: FieldExpenseCategory;
  stockCategoria: StockCategory;
  stockItemId: string;
  nombre: string;
  cantidad: number;
  unidad: string;
  valorUnitario: number;
  descuento: number;
  subtotal: number;
}

interface ClpNumberInputProps {
  value: number;
  onChangeValue: (val: number) => void;
  className?: string;
  allowDecimals?: boolean;
}

const ClpNumberInput: React.FC<ClpNumberInputProps> = ({
  value,
  onChangeValue,
  className = '',
  allowDecimals = false,
}) => {
  const [focused, setFocused] = useState(false);
  const [rawText, setRawText] = useState('');

  useEffect(() => {
    if (!focused) {
      setRawText(formatNumberEsCL(value, allowDecimals && value % 1 !== 0 ? 2 : 0));
    }
  }, [allowDecimals, focused, value]);

  return (
    <input
      type="text"
      inputMode={allowDecimals ? 'decimal' : 'numeric'}
      className={className}
      value={focused ? rawText : formatNumberEsCL(value, allowDecimals && value % 1 !== 0 ? 2 : 0)}
      onFocus={() => {
        setFocused(true);
        setRawText(
          value === 0
            ? ''
            : allowDecimals
              ? String(value).replace('.', ',')
              : String(roundCLP(value)),
        );
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setRawText(nextRaw);
        const parsed = parseLocalizedNumber(nextRaw, { isMoney: true });
        if (Number.isFinite(parsed) && parsed >= 0) {
          onChangeValue(allowDecimals ? Number(parsed.toFixed(2)) : roundCLP(parsed));
        } else {
          onChangeValue(0);
        }
      }}
      onBlur={() => {
        setFocused(false);
      }}
    />
  );
};

export const ReceiptScannerModal: React.FC<ReceiptScannerModalProps> = ({ open, onClose }) => {
  const {
    activeProject,
    isLogisticsMode,
    snapshot,
    addExpenses,
    addLogisticsPurchases,
    uploadReceiptImage,
    deleteReceiptImage,
    notify,
  } = useGastos();
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<'capture' | 'review'>('capture');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [docType, setDocType] = useState<DocumentType>('boleta');
  const [vendor, setVendor] = useState('');
  const [docRef, setDocRef] = useState('');
  const [date, setDate] = useState(() => getTodayISO());
  const [globalDiscount, setGlobalDiscount] = useState('0');
  const [lines, setLines] = useState<DraftLine[]>([]);

  const resetForm = () => {
    setStep('capture');
    setPreviewUrl('');
    setDocType('boleta');
    setVendor('');
    setDocRef('');
    setDate(getTodayISO());
    setGlobalDiscount('0');
    setLines([]);
  };

  const handleClose = () => {
    if (scanning || saving) return;
    resetForm();
    onClose();
  };

  const processFile = async (file: File | undefined) => {
    if (!file) return;
    setScanning(true);
    try {
      const compressed = await compressImageToBase64(file);
      setPreviewUrl(compressed.previewUrl);
      const result = await analyzeReceipt(compressed.base64Data, compressed.mimeType);
      setDocType(result.tipoDocumento);
      setVendor(result.comercio || '');
      setDocRef(result.numeroBoleta || '');
      setDate(result.fecha || getTodayISO());
      setGlobalDiscount(result.descuentoGlobal > 0 ? String(result.descuentoGlobal) : '0');
      setLines(
        result.items.map((it) => ({
          categoria: it.categoria,
          stockCategoria: inferStockCategoryFromScannedItem(it.categoria, it.nombre),
          stockItemId: '',
          nombre: it.nombre,
          cantidad: it.cantidad,
          unidad: it.unidad,
          valorUnitario: it.valorUnitario,
          descuento: it.descuento,
          subtotal: it.subtotal,
        })),
      );
      setStep('review');
      notify(`IA detectó ${result.items.length} ítem(s)`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error analizando la imagen', 'error');
    } finally {
      setScanning(false);
    }
  };

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (
          patch.cantidad !== undefined ||
          patch.valorUnitario !== undefined ||
          patch.descuento !== undefined
        ) {
          next.subtotal =
            next.cantidad > 0
              ? Math.max(
                  0,
                  roundCLP(next.cantidad * next.valorUnitario * (1 - next.descuento / 100)),
                )
              : 0;
        } else if (patch.subtotal !== undefined) {
          next.valorUnitario = recalculateUnitPriceFromSubtotal(
            next.subtotal,
            next.cantidad,
            next.descuento,
          );
        }
        return next;
      }),
    );
  };

  const computed = computeDocumentTotals(lines, {
    tipoDocumento: docType,
    descuentoGlobal: Number(globalDiscount) || 0,
  });

  const handleSave = async () => {
    if (!isLogisticsMode && !activeProject) {
      notify('Selecciona un proyecto primero.', 'error');
      return;
    }
    const hasUnnamedPricedItem = computed.items.some(
      (item) =>
        (item.total > 0 || item.valorUnitario > 0) && item.nombre.trim().length === 0,
    );
    if (hasUnnamedPricedItem) {
      notify('Completa la descripción de todos los ítems con monto antes de guardar.', 'error');
      return;
    }

    const validEntries = computed.items
      .map((item, idx) => ({ item, draft: lines[idx] }))
      .filter(({ item }) => item.nombre.trim().length > 0 && item.cantidad > 0 && item.total > 0);
    if (validEntries.length === 0) {
      notify(
        'Agrega al menos un ítem con descripción, cantidad mayor a 0 y monto mayor a $0.',
        'error',
      );
      return;
    }

    setSaving(true);
    let uploadedReceiptPath = '';
    try {
      uploadedReceiptPath = previewUrl ? await uploadReceiptImage(previewUrl, 'exp') : '';
      if (isLogisticsMode) {
        await addLogisticsPurchases(
          validEntries.map(({ item: it, draft }) => ({
            stockItemId: draft?.stockItemId || null,
            category:
              draft?.stockCategoria ??
              inferStockCategoryFromScannedItem(it.categoria, it.nombre),
            description: it.nombre.trim(),
            amount: it.total,
            date,
            documentRef: docRef,
            documentType: docType,
            vendor,
            quantity: it.cantidad,
            unit: it.unidad,
            unitPrice: it.valorUnitario,
            discountPercent: it.descuento,
            netAmount: it.neto,
            taxAmount: it.iva,
            receiptPath: uploadedReceiptPath,
          })),
        );
      } else if (activeProject) {
        await addExpenses(
          validEntries.map(({ item: it }) => ({
            projectId: activeProject.id,
            category: it.categoria,
            description: it.nombre.trim(),
            amount: it.total,
            date,
            documentRef: docRef,
            documentType: docType,
            vendor,
            quantity: it.cantidad,
            unit: it.unidad,
            unitPrice: it.valorUnitario,
            discountPercent: it.descuento,
            netAmount: it.neto,
            taxAmount: it.iva,
            receiptPath: uploadedReceiptPath,
          })),
        );
      }
      resetForm();
      onClose();
    } catch {
      if (uploadedReceiptPath) {
        void deleteReceiptImage(uploadedReceiptPath);
      }
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const hiddenInputs = (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void processFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void processFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </>
  );

  if (step === 'capture') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-md sm:items-center sm:p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) handleClose();
        }}
      >
        {hiddenInputs}
        <div className="w-full max-w-md rounded-t-[28px] bg-white p-5 pb-7 shadow-2xl sm:rounded-[28px]">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold tracking-tight text-[#1D1D1F]">
              Escanear Boleta con Cámara
            </h2>
            <button
              type="button"
              disabled={scanning}
              onClick={handleClose}
              aria-label="Cerrar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.06] text-[#1D1D1F] transition hover:bg-black/[0.1] disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 rounded-2xl border border-dashed border-[#007AFF]/25 bg-[#F8FAFC] px-5 py-7 text-center">
            {scanning ? (
              <div className="flex flex-col items-center">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Boleta capturada"
                    className="mb-4 h-24 w-24 rounded-xl border border-black/10 object-cover shadow-sm"
                  />
                )}
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#007AFF]/12 text-[#007AFF]">
                  <Sparkles className="h-6 w-6 animate-pulse" />
                </div>
                <p className="mt-3 text-[15px] font-bold text-[#1D1D1F]">
                  Analizando boleta con IA…
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                  Extrayendo fecha, comercio y detalle de ítems en CLP…
                </p>
              </div>
            ) : (
              <>
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#007AFF]/12 text-[#007AFF]">
                  <ScanLine className="h-7 w-7" />
                </div>
                <h3 className="mt-4 text-[15px] font-bold text-[#1D1D1F]">
                  Fotografía o sube tu boleta
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#6E6E73]">
                  La IA leerá automáticamente la fecha, el comercio y cada material por detalle para
                  que solo confirmes.
                </p>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => cameraRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#007AFF] px-4 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0066D6] active:scale-[0.98]"
                  >
                    <Camera className="h-4 w-4" />
                    <span>Tomar Foto</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-black/10 bg-white px-4 py-3 text-xs font-semibold text-[#1D1D1F] shadow-sm transition hover:bg-black/[0.03] active:scale-[0.98]"
                  >
                    <Image className="h-4 w-4" />
                    <span>Galería</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-md sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      {hiddenInputs}
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl sm:max-w-lg sm:rounded-[28px]">
        {/* Cabecera fija */}
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-5 pb-3">
          <h2 className="text-base font-bold tracking-tight text-[#1D1D1F]">
            Escanear Boleta con Cámara
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={handleClose}
            aria-label="Cerrar"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.06] text-[#1D1D1F] transition hover:bg-black/[0.1] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Cuerpo scrolleable */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-6">
          {/* Tarjeta resumen de foto escaneada */}
          <div className="flex items-start gap-3.5 rounded-2xl border border-black/[0.07] bg-[#F8F9FB] p-3.5">
            {previewUrl && (
              <img
                src={previewUrl}
                alt="Vista previa boleta"
                className="h-24 w-20 shrink-0 rounded-xl border border-black/10 object-cover"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-[#1D1D1F]">
                {docType === 'factura' ? 'Factura' : 'Boleta'} · {lines.length} ítem(s)
                detectado(s)
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                Revisa o corrige cualquier dato antes de guardar.
              </p>
              <button
                type="button"
                onClick={resetForm}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] shadow-sm transition hover:bg-black/[0.03]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Cambiar foto</span>
              </button>
            </div>
          </div>

          {/* Selector segmentado Tipo de documento */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#1D1D1F]">Tipo de documento *</label>
            <div className="grid grid-cols-2 rounded-2xl bg-black/[0.06] p-1">
              <button
                type="button"
                onClick={() => setDocType('boleta')}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  docType === 'boleta'
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                Boleta (IVA incl.)
              </button>
              <button
                type="button"
                onClick={() => setDocType('factura')}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  docType === 'factura'
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                Factura (Neto + IVA)
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-[#6E6E73]">
              {docType === 'factura'
                ? 'Los valores por material son Netos; el 19% de IVA se suma automáticamente al total.'
                : 'Los valores por material ya incluyen IVA.'}
            </p>
          </div>

          {/* Fecha de compra y N° Boleta / Folio */}
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-bold text-[#1D1D1F]">
                Fecha de compra *
              </label>
              <input
                type="date"
                className="w-full rounded-xl border border-black/[0.08] bg-[#F2F3F5] px-3 py-2.5 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF] focus:bg-white"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-bold text-[#1D1D1F]">
                N° Boleta / Folio
              </label>
              <input
                type="text"
                className="w-full rounded-xl border border-black/[0.08] bg-[#F2F3F5] px-3 py-2.5 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF] focus:bg-white"
                placeholder="Ej: 123456"
                value={docRef}
                onChange={(e) => setDocRef(e.target.value)}
              />
            </div>
          </div>

          {/* Comercio / Proveedor y Descuento global (%) */}
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-bold text-[#1D1D1F]">
                Comercio / Proveedor
              </label>
              <input
                type="text"
                className="w-full rounded-xl border border-black/[0.08] bg-[#F2F3F5] px-3 py-2.5 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF] focus:bg-white"
                placeholder="Ferretería / Proveedor"
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-bold text-[#1D1D1F]">
                Descuento global (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                placeholder="0"
                className="w-full rounded-xl border border-black/[0.08] bg-[#F2F3F5] px-3.5 py-2.5 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF] focus:bg-white"
                value={globalDiscount}
                onChange={(e) => setGlobalDiscount(e.target.value)}
              />
            </div>
          </div>

          {/* Materiales detectados */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1D1D1F]">Materiales detectados</h3>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      categoria: 'materiales',
                      stockCategoria: 'materiales',
                      stockItemId: '',
                      nombre: '',
                      cantidad: 1,
                      unidad: 'Unid',
                      valorUnitario: 0,
                      descuento: 0,
                      subtotal: 0,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-xl bg-[#007AFF]/12 px-3 py-1.5 text-xs font-semibold text-[#007AFF] transition hover:bg-[#007AFF]/20"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Agregar ítem</span>
              </button>
            </div>

            <div className="space-y-3">
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="space-y-3 rounded-2xl border border-black/[0.08] bg-[#F8F9FB] p-3.5"
                >
                  {/* Nombre + botón eliminar */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      className="min-w-0 flex-1 rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                      placeholder="Nombre del material o equipo"
                      value={line.nombre}
                      onChange={(e) => updateLine(idx, { nombre: e.target.value })}
                    />
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Eliminar ítem"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FF3B30]/12 text-[#D93025] transition hover:bg-[#FF3B30]/20"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Cant. / Unidad */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[#6E6E73]">
                        Cant.
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                        value={line.cantidad}
                        onChange={(e) =>
                          updateLine(idx, { cantidad: Number(e.target.value) || 0 })
                        }
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[#6E6E73]">
                        Unidad
                      </label>
                      <select
                        className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                        value={line.unidad}
                        onChange={(e) => updateLine(idx, { unidad: e.target.value })}
                      >
                        {!COMMON_UNITS.includes(line.unidad as (typeof COMMON_UNITS)[number]) && (
                          <option value={line.unidad}>{line.unidad}</option>
                        )}
                        {COMMON_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* P. Unit / Desc. (%) */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[#6E6E73]">
                        {docType === 'factura' ? 'P. Unit Neto' : 'P. Unit'}
                      </label>
                      <ClpNumberInput
                        value={line.valorUnitario}
                        allowDecimals={docType === 'factura'}
                        onChangeValue={(val) => updateLine(idx, { valorUnitario: val })}
                        className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[#6E6E73]">
                        Desc. (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.1"
                        className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                        value={line.descuento}
                        onChange={(e) =>
                          updateLine(idx, { descuento: Number(e.target.value) || 0 })
                        }
                      />
                    </div>
                  </div>

                  {/* Subt. / Categoría */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[#6E6E73]">
                        {docType === 'factura' ? 'Subt. Neto' : 'Subtotal'}
                      </label>
                      <ClpNumberInput
                        value={line.subtotal}
                        onChangeValue={(val) => updateLine(idx, { subtotal: val })}
                        className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[#6E6E73]">
                        Categoría
                      </label>
                      {isLogisticsMode ? (
                        <select
                          className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                          value={line.stockCategoria}
                          onChange={(e) => {
                            const nextStockCat = e.target.value as StockCategory;
                            updateLine(idx, {
                              stockCategoria: nextStockCat,
                              categoria:
                                nextStockCat === 'herramientas'
                                  ? 'maquinarias_herramientas'
                                  : 'materiales',
                              stockItemId: '',
                            });
                          }}
                        >
                          <option value="materiales">Materiales</option>
                          <option value="epp">EPP</option>
                          <option value="herramientas">Herramientas</option>
                        </select>
                      ) : (
                        <select
                          className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                          value={line.categoria}
                          onChange={(e) =>
                            updateLine(idx, {
                              categoria: e.target.value as FieldExpenseCategory,
                            })
                          }
                        >
                          <option value="materiales">Materiales</option>
                          <option value="maquinarias_herramientas">Maq. y herram.</option>
                        </select>
                      )}
                    </div>
                  </div>
                  {isLogisticsMode && (
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[#6E6E73]">
                        Ítem en Stock (opcional)
                      </label>
                      <select
                        className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-xs font-medium text-[#1D1D1F] outline-none transition focus:border-[#007AFF]"
                        value={line.stockItemId}
                        onChange={(e) => updateLine(idx, { stockItemId: e.target.value })}
                      >
                        <option value="">Automático (sumar si existe o crear)</option>
                        {(snapshot?.stockItems ?? [])
                          .filter((s) => s.category === line.stockCategoria)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.code} — {s.name} (Disp: {s.quantity} {s.unit})
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Resumen de totales */}
          <div className="space-y-2 rounded-2xl border border-black/[0.08] bg-[#F8F9FB] p-4 text-sm">
            {computed.descuentoGlobalMonto > 0 && (
              <>
                <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                  <span>Subtotal ítems</span>
                  <span className="font-semibold text-[#1D1D1F] tabular-nums">
                    {formatCLP(computed.subtotalItems)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                  <span>Descuento global ({computed.descuentoGlobalPct}%)</span>
                  <span className="font-semibold text-[#D93025] tabular-nums">
                    -{formatCLP(computed.descuentoGlobalMonto)}
                  </span>
                </div>
              </>
            )}

            {docType === 'factura' ? (
              <>
                <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                  <span>Neto</span>
                  <span className="font-semibold text-[#1D1D1F] tabular-nums">
                    {formatCLP(computed.neto)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                  <span>IVA (19%)</span>
                  <span className="font-semibold text-[#1D1D1F] tabular-nums">
                    {formatCLP(computed.iva)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-black/[0.08] pt-2.5">
                  <span className="text-sm font-bold text-[#0066CC]">
                    Total factura (Neto + IVA)
                  </span>
                  <span className="text-base font-bold text-[#0066CC] tabular-nums">
                    {formatCLP(computed.total)}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[#0066CC]">
                  Total boleta (IVA incl.)
                </span>
                <span className="text-base font-bold text-[#0066CC] tabular-nums">
                  {formatCLP(computed.total)}
                </span>
              </div>
            )}
          </div>

          {/* Botón azul a todo el ancho */}
          <button
            type="button"
            disabled={saving || scanning || lines.length === 0}
            onClick={() => void handleSave()}
            className="w-full rounded-2xl bg-[#007AFF] py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0066D6] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving
              ? 'Guardando…'
              : isLogisticsMode
                ? 'Guardar compras en Logística'
                : 'Guardar todos los gastos'}
          </button>
        </div>
      </div>
    </div>
  );
};
