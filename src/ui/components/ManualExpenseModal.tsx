import React, { useEffect, useMemo, useState } from 'react';
import { COMMON_UNITS, formatCLP, getTodayISO } from '@/domain/currency';
import { computeDocumentTotals } from '@/domain/receiptCalculator';
import type { DocumentType, FieldExpenseCategory, StockCategory } from '@/domain/types';
import { useGastos } from '@/state/GastosContext';
import { Modal } from './Modal';

interface ManualExpenseModalProps {
  open: boolean;
  onClose: () => void;
}

export const ManualExpenseModal: React.FC<ManualExpenseModalProps> = ({ open, onClose }) => {
  const { activeProject, isLogisticsMode, snapshot, addExpenses, addLogisticsPurchases, notify } =
    useGastos();

  const [category, setCategory] = useState<FieldExpenseCategory>('materiales');
  const [stockCategory, setStockCategory] = useState<StockCategory>('materiales');
  const [selectedStockItemId, setSelectedStockItemId] = useState<string>('');
  const [docType, setDocType] = useState<DocumentType>('boleta');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('Unid');
  const [unitPrice, setUnitPrice] = useState('');
  const [vendor, setVendor] = useState('');
  const [docRef, setDocRef] = useState('');
  const [date, setDate] = useState(() => getTodayISO());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && !description && !unitPrice) {
      setDate(getTodayISO());
    }
  }, [open, description, unitPrice]);

  const selectedStockItem = useMemo(
    () => (snapshot?.stockItems ?? []).find((s) => s.id === selectedStockItemId) ?? null,
    [selectedStockItemId, snapshot?.stockItems],
  );

  const stockSuggestions = useMemo(() => {
    if (!isLogisticsMode) return [];
    const items = snapshot?.stockItems ?? [];
    const q = description.trim().toLowerCase();
    if (!q) return [];
    return items
      .filter((s) => s.category === stockCategory && s.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [description, isLogisticsMode, snapshot?.stockItems, stockCategory]);

  const catalogSuggestions = useMemo(() => {
    const mats = snapshot?.materials ?? [];
    const q = description.trim().toLowerCase();
    if (!q) return [];
    if (isLogisticsMode) {
      if (stockCategory !== 'materiales' || stockSuggestions.length > 0) return [];
    } else if (category !== 'materiales') {
      return [];
    }
    return mats.filter((m) => m.name.toLowerCase().includes(q)).slice(0, 6);
  }, [category, description, isLogisticsMode, snapshot?.materials, stockCategory, stockSuggestions.length]);

  const effectiveCalcCategory: FieldExpenseCategory = isLogisticsMode
    ? stockCategory === 'herramientas'
      ? 'maquinarias_herramientas'
      : 'materiales'
    : category;

  const computed = computeDocumentTotals(
    [
      {
        categoria: effectiveCalcCategory,
        nombre: description || 'Item',
        cantidad: Number.isFinite(Number(quantity)) && Number(quantity) > 0 ? Number(quantity) : 0,
        unidad: unit,
        valorUnitario: Number(unitPrice) || 0,
        descuento: 0,
      },
    ],
    { tipoDocumento: docType },
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLogisticsMode && !activeProject) {
      notify('Selecciona un proyecto primero.', 'error');
      return;
    }
    const line = computed.items[0];
    if (!description.trim() || !line || line.cantidad <= 0 || line.total <= 0) {
      notify('Ingresa descripción, cantidad mayor a 0 y monto mayor a $0.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (isLogisticsMode) {
        await addLogisticsPurchases([
          {
            stockItemId: selectedStockItemId || null,
            category: stockCategory,
            description: description.trim(),
            amount: line.total,
            date,
            documentRef: docRef,
            documentType: docType,
            vendor,
            quantity: line.cantidad,
            unit: line.unidad,
            unitPrice: line.valorUnitario,
            discountPercent: 0,
            netAmount: line.neto,
            taxAmount: line.iva,
            receiptPath: '',
          },
        ]);
      } else if (activeProject) {
        await addExpenses([
          {
            projectId: activeProject.id,
            category,
            description: description.trim(),
            amount: line.total,
            date,
            documentRef: docRef,
            documentType: docType,
            vendor,
            quantity: line.cantidad,
            unit: line.unidad,
            unitPrice: line.valorUnitario,
            discountPercent: 0,
            netAmount: line.neto,
            taxAmount: line.iva,
            receiptPath: '',
          },
        ]);
      }
      setDescription('');
      setSelectedStockItemId('');
      setQuantity('1');
      setUnit('Unid');
      setUnitPrice('');
      setVendor('');
      setDocRef('');
      setDocType('boleta');
      setDate(getTodayISO());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isLogisticsMode ? 'Registrar Compra para Logística' : 'Registrar Gasto Manual'}
      subtitle={
        isLogisticsMode
          ? 'Destino: Logística (Ingreso automático a Stock)'
          : activeProject
            ? `Proyecto: ${activeProject.projectNumber} — ${activeProject.title}`
            : undefined
      }
      maxWidthClass="max-w-lg"
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-[#48484A]">
            Total: <strong className="text-sm text-[#0D9488]">{formatCLP(computed.total)}</strong>
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="mac-btn-secondary">
              Cancelar
            </button>
            <button
              type="submit"
              form="manual-expense-form"
              disabled={saving}
              className="mac-btn-primary"
            >
              {saving ? 'Guardando…' : isLogisticsMode ? 'Guardar compra' : 'Guardar gasto'}
            </button>
          </div>
        </div>
      }
    >
      <form id="manual-expense-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Categoría</label>
            {isLogisticsMode ? (
              <select
                className="mac-input text-xs"
                value={stockCategory}
                onChange={(e) => {
                  setStockCategory(e.target.value as StockCategory);
                  setSelectedStockItemId('');
                }}
              >
                <option value="materiales">Materiales</option>
                <option value="epp">EPP</option>
                <option value="herramientas">Herramientas</option>
              </select>
            ) : (
              <select
                className="mac-input text-xs"
                value={category}
                onChange={(e) => setCategory(e.target.value as FieldExpenseCategory)}
              >
                <option value="materiales">Materiales</option>
                <option value="maquinarias_herramientas">Maquinarias y herramientas</option>
              </select>
            )}
          </div>
          <div>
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
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#48484A]">
            Descripción *
          </label>
          <input
            required
            className="mac-input text-xs"
            placeholder={
              isLogisticsMode
                ? 'Ej: Cable EVA 2.5mm, Casco dieléctrico…'
                : category === 'materiales'
                  ? 'Ej: Cable EVA 2.5mm (sugiere del catálogo WorkDesk)'
                  : 'Ej: Arriendo rotomartillo'
            }
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setSelectedStockItemId('');
            }}
          />
          {stockSuggestions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {stockSuggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setDescription(item.name);
                    setUnit(item.unit);
                    setSelectedStockItemId(item.id);
                  }}
                  className="rounded-lg border border-[#007AFF]/30 bg-[#007AFF]/10 px-2 py-1 text-[11px] font-medium text-[#0066CC]"
                >
                  {item.code} — {item.name} (Stock: {item.quantity} {item.unit})
                </button>
              ))}
            </div>
          )}
          {catalogSuggestions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {catalogSuggestions.map((mat) => (
                <button
                  key={mat.id}
                  type="button"
                  onClick={() => {
                    setDescription(mat.name);
                    setUnit(mat.unit);
                    setUnitPrice(String(mat.unitPrice));
                    setSelectedStockItemId('');
                  }}
                  className="rounded-lg border border-[#0D9488]/30 bg-[#0D9488]/10 px-2 py-1 text-[11px] font-medium text-[#0F766E]"
                >
                  {mat.name} ({formatCLP(mat.unitPrice)}/{mat.unit})
                </button>
              ))}
            </div>
          )}
          {isLogisticsMode && selectedStockItem && (
            <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-[#34C759]/12 px-2.5 py-1 text-[11px] font-medium text-[#1E7E34]">
              Stock actual: {selectedStockItem.quantity} →{' '}
              {Number((selectedStockItem.quantity + (Number(quantity) || 0)).toFixed(3))}{' '}
              {selectedStockItem.unit}
            </p>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Cantidad</label>
            <input
              type="number"
              min={0.01}
              step="0.01"
              className="mac-input text-right text-xs"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Unidad</label>
            <select
              className="mac-input text-xs"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            >
              {COMMON_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">
              {docType === 'factura' ? 'Valor Unit. Neto *' : 'Valor Unit. CLP *'}
            </label>
            <input
              required
              type="number"
              min={docType === 'factura' ? 0.01 : 1}
              step={docType === 'factura' ? '0.01' : '1'}
              placeholder="0"
              className="mac-input text-right text-xs"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Comercio</label>
            <input
              className="mac-input text-xs"
              placeholder="Ferretería"
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">N° Doc</label>
            <input
              className="mac-input text-xs"
              placeholder="BOL-123"
              value={docRef}
              onChange={(e) => setDocRef(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Fecha</label>
            <input
              type="date"
              className="mac-input text-xs"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>
      </form>
    </Modal>
  );
};
