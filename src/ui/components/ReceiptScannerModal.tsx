import React, { useRef, useState } from 'react';
import { Camera, ImagePlus, Plus, Sparkles, Trash2 } from 'lucide-react';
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
    setPreviewUrl('');
    setDocType('boleta');
    setVendor('');
    setDocRef('');
    setDate(getTodayISO());
    setGlobalDiscount('');
    setLines([]);
  };

  const handleClose = () => {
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
      handleClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Escanear Boleta o Factura con IA"
      subtitle={
        activeProject
          ? `Proyecto: ${activeProject.projectNumber} — ${activeProject.title}`
          : undefined
      }
      maxWidthClass="max-w-4xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-[#48484A]">
            {lines.length > 0 && (
              <span>
                Total documento:{' '}
                <strong className="text-sm text-[#0D9488]">{formatCLP(computed.total)}</strong>
                {docType === 'factura' &&
                  ` (Neto ${formatCLP(computed.neto)} + IVA ${formatCLP(computed.iva)})`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleClose} className="mac-btn-secondary">
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || scanning || lines.length === 0}
              onClick={() => void handleSave()}
              className="mac-btn-primary"
            >
              {saving ? 'Guardando…' : `Guardar ${lines.length} gasto(s)`}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Selector cámara / archivo */}
        <div className="flex flex-wrap items-center gap-2">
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
          <button
            type="button"
            disabled={scanning}
            onClick={() => cameraRef.current?.click()}
            className="mac-btn-primary"
          >
            <Camera className="h-4 w-4" />
            <span>{scanning ? 'Analizando con IA…' : 'Tomar foto'}</span>
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={() => fileRef.current?.click()}
            className="mac-btn-secondary"
          >
            <ImagePlus className="h-4 w-4" />
            <span>Subir imagen</span>
          </button>
          {scanning && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D9488]">
              <Sparkles className="h-4 w-4 animate-pulse" />
              Extrayendo ítems y montos en CLP…
            </span>
          )}
        </div>

        {previewUrl && (
          <div className="flex items-center gap-3 rounded-xl border border-black/[0.07] bg-[#FAFAFC] p-2.5">
            <img
              src={previewUrl}
              alt="Vista previa boleta"
              className="h-16 w-16 rounded-lg object-cover"
            />
            <div className="text-xs text-[#48484A]">
              <p className="font-semibold text-[#1D1D1F]">Imagen lista para respaldo en la nube</p>
              <p className="text-[11px] text-[#6E6E73]">
                Se guardará adjunta y podrás verla también desde WorkDesk.
              </p>
            </div>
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
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0D9488] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Agregar línea</span>
            </button>
          </div>

          {lines.length === 0 ? (
            <p className="rounded-xl border border-dashed border-black/15 py-8 text-center text-xs text-[#6E6E73]">
              Toma una foto o sube una boleta/factura para que la IA complete las líneas
              automáticamente.
            </p>
          ) : (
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
          )}
        </div>
      </div>
    </Modal>
  );
};
