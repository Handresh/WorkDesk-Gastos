import React, { useRef, useState } from 'react';
import { Camera, Image, Plus, RotateCcw, ScanLine, Sparkles, Trash2, X } from 'lucide-react';
import { COMMON_UNITS, formatCLP, getTodayISO, roundCLP } from '@/domain/currency';
import { computeDocumentTotals } from '@/domain/receiptCalculator';
import type { DocumentType, FieldExpenseCategory } from '@/domain/types';
import { analyzeReceipt, compressImageToBase64 } from '@/infrastructure/ai/geminiScanner';
import { useGastos } from '@/state/GastosContext';
import { Modal } from './Modal';

interface ReceiptScannerModalProps {
  open: boolean;
  onClose: () => void;
}

interface DraftLine {
  categoria: FieldExpenseCategory;
  nombre: string;
  cantidad: number;
  unidad: string;
  valorUnitario: number;
  descuento: number;
  subtotal: number;
}

export const ReceiptScannerModal: React.FC<ReceiptScannerModalProps> = ({ open, onClose }) => {
  const { activeProject, addExpenses, uploadReceiptImage, notify } = useGastos();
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
  const [globalDiscount, setGlobalDiscount] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);

  const resetForm = () => {
    setStep('capture');
    setPreviewUrl('');
    setDocType('boleta');
    setVendor('');
    setDocRef('');
    setDate(getTodayISO());
    setGlobalDiscount('');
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
      setVendor(result.comercio);
      setDocRef(result.numeroBoleta);
      setDate(result.fecha || getTodayISO());
      setGlobalDiscount(result.descuentoGlobal > 0 ? String(result.descuentoGlobal) : '');
      setLines(
        result.items.map((it) => ({
          categoria: it.categoria,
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
          next.subtotal = Math.max(
            0,
            roundCLP(next.cantidad * next.valorUnitario * (1 - next.descuento / 100)),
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
    if (!activeProject) {
      notify('Selecciona un proyecto primero.', 'error');
      return;
    }
    const validLines = computed.items.filter((it) => it.nombre.trim().length > 0 && it.total >= 0);
    if (validLines.length === 0) {
      notify('Agrega o escanea al menos un ítem válido.', 'error');
      return;
    }

    setSaving(true);
    try {
      const receiptPath = previewUrl ? await uploadReceiptImage(previewUrl, 'exp') : '';
      await addExpenses(
        validLines.map((it) => ({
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
          receiptPath,
        })),
      );
      resetForm();
      onClose();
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
    <Modal
      open={open}
      onClose={handleClose}
      title="Confirmar Boleta o Factura"
      subtitle={
        activeProject
          ? `Proyecto: ${activeProject.projectNumber} — ${activeProject.title}`
          : undefined
      }
      maxWidthClass="max-w-3xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-[#48484A]">
            {lines.length > 0 && (
              <span>
                Total documento:{' '}
                <strong className="text-sm text-[#007AFF]">{formatCLP(computed.total)}</strong>
                {docType === 'factura' &&
                  ` (Neto ${formatCLP(computed.neto)} + IVA ${formatCLP(computed.iva)})`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleClose}
              className="mac-btn-secondary"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || scanning || lines.length === 0}
              onClick={() => void handleSave()}
              className="inline-flex items-center justify-center rounded-[10px] bg-[#007AFF] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0066D6] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Guardando…' : `Guardar ${lines.length} gasto(s)`}
            </button>
          </div>
        </div>
      }
    >
      {hiddenInputs}
      <div className="space-y-4">
        {previewUrl && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-black/[0.07] bg-[#FAFAFC] p-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src={previewUrl}
                alt="Vista previa boleta"
                className="h-14 w-14 shrink-0 rounded-lg object-cover"
              />
              <div className="min-w-0 text-xs text-[#48484A]">
                <p className="truncate font-semibold text-[#1D1D1F]">
                  Imagen lista para respaldo en la nube
                </p>
                <p className="text-[11px] text-[#6E6E73]">
                  Se guardará adjunta y podrás verla también desde WorkDesk.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={resetForm}
              className="mac-btn-secondary shrink-0 !px-2.5 !py-1.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Escanear otra</span>
            </button>
          </div>
        )}

        {/* Cabecera del documento */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Documento</label>
            <select
              className="mac-input text-xs"
              value={docType}
              onChange={(e) => setDocType(e.target.value as DocumentType)}
            >
              <option value="boleta">Boleta (IVA incl.)</option>
              <option value="factura">Factura (+19% IVA)</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Comercio</label>
            <input
              className="mac-input text-xs"
              placeholder="Ferretería / Proveedor"
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#48484A]">N° Doc</label>
            <input
              className="mac-input text-xs"
              placeholder="FAC-123"
              value={docRef}
              onChange={(e) => setDocRef(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Fecha</label>
            <input
              type="date"
              className="mac-input text-xs"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Desc. Global %</label>
            <input
              type="number"
              min={0}
              max={100}
              step="0.1"
              placeholder="0"
              className="mac-input text-right text-xs"
              value={globalDiscount}
              onChange={(e) => setGlobalDiscount(e.target.value)}
            />
          </div>
        </div>

        {/* Líneas detectadas */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#1D1D1F]">
              Ítems detectados ({lines.length})
            </span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  {
                    categoria: 'materiales',
                    nombre: '',
                    cantidad: 1,
                    unidad: 'Unid',
                    valorUnitario: 0,
                    descuento: 0,
                    subtotal: 0,
                  },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-[#007AFF] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Agregar línea</span>
            </button>
          </div>

          <div className="space-y-2">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 items-center gap-2 rounded-xl border border-black/[0.07] bg-[#FAFAFC] p-2"
              >
                <div className="col-span-6 sm:col-span-3">
                  <select
                    className="mac-input !py-1.5 text-xs"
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
                </div>
                <div className="col-span-6 sm:col-span-3">
                  <input
                    className="mac-input !py-1.5 text-xs"
                    placeholder="Descripción"
                    value={line.nombre}
                    onChange={(e) => updateLine(idx, { nombre: e.target.value })}
                  />
                </div>
                <div className="col-span-3 sm:col-span-1">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="mac-input !py-1.5 text-right text-xs"
                    value={line.cantidad}
                    onChange={(e) =>
                      updateLine(idx, { cantidad: Number(e.target.value) || 0 })
                    }
                  />
                </div>
                <div className="col-span-3 sm:col-span-2">
                  <select
                    className="mac-input !py-1.5 text-xs"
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
                <div className="col-span-4 sm:col-span-2">
                  <input
                    type="number"
                    min={0}
                    step="1"
                    className="mac-input !py-1.5 text-right text-xs"
                    value={line.valorUnitario}
                    onChange={(e) =>
                      updateLine(idx, { valorUnitario: Number(e.target.value) || 0 })
                    }
                  />
                </div>
                <div className="col-span-2 flex items-center justify-end gap-1 sm:col-span-1">
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-[#8E8E93] hover:text-[#FF3B30]"
                    title="Quitar línea"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
};
