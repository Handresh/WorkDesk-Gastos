import React, { useMemo, useState } from 'react';
import { Camera, Image, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { formatCLP, formatDateCL } from '@/domain/currency';
import { STOCK_CATEGORY_LABELS } from '@/domain/receiptCalculator';
import type { FieldExpenseCategory, StockCategory } from '@/domain/types';
import { useGastos } from '@/state/GastosContext';
import { ReceiptViewerModal } from '@/ui/components/ReceiptViewerModal';

interface ExpensesTabProps {
  onOpenScanner: () => void;
  onOpenManual: () => void;
}

type CategoryFilter = 'all' | FieldExpenseCategory;
type StockFilter = 'all' | StockCategory;

const STOCK_BADGE_STYLES: Record<StockCategory, string> = {
  materiales: 'bg-[#0D9488]/12 text-[#0F766E]',
  epp: 'bg-[#D97706]/15 text-[#B45309]',
  herramientas: 'bg-[#5856D6]/12 text-[#4B49C8]',
};

export const ExpensesTab: React.FC<ExpensesTabProps> = ({ onOpenScanner, onOpenManual }) => {
  const {
    currentUser,
    snapshot,
    activeProject,
    isLogisticsMode,
    deleteExpense,
    deleteLogisticsPurchase,
  } = useGastos();
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [search, setSearch] = useState('');
  const [viewer, setViewer] = useState<{ title: string; subtitle?: string; path: string } | null>(
    null,
  );

  const expenses = useMemo(() => {
    if (!snapshot || !activeProject || isLogisticsMode) return [];
    const term = search.trim().toLowerCase();
    return snapshot.expenses.filter((e) => {
      if (e.projectId !== activeProject.id) return false;
      if (filter !== 'all' && e.category !== filter) return false;
      if (!term) return true;
      return [e.description, e.vendor, e.documentRef].some((v) =>
        v.toLowerCase().includes(term),
      );
    });
  }, [activeProject, filter, isLogisticsMode, search, snapshot]);

  const logisticsPurchases = useMemo(() => {
    if (!snapshot || !isLogisticsMode) return [];
    const term = search.trim().toLowerCase();
    return snapshot.logisticsPurchases.filter((p) => {
      if (stockFilter !== 'all' && p.category !== stockFilter) return false;
      if (!term) return true;
      return [p.description, p.vendor, p.documentRef].some((v) =>
        v.toLowerCase().includes(term),
      );
    });
  }, [isLogisticsMode, search, snapshot, stockFilter]);

  if (!currentUser || !snapshot) return null;

  const isAdmin = currentUser.role === 'admin';

  if (isLogisticsMode) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap rounded-[10px] bg-black/[0.055] p-1 text-xs">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'materiales', label: 'Materiales' },
                { id: 'epp', label: 'EPP' },
                { id: 'herramientas', label: 'Herramientas' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStockFilter(opt.id)}
                className={`rounded-[8px] px-2.5 py-1 font-medium transition ${
                  stockFilter === opt.id
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenManual}
              className="mac-btn-secondary !px-3 !py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Manual</span>
            </button>
            <button
              type="button"
              onClick={onOpenScanner}
              className="mac-btn-primary !px-3 !py-1.5 text-xs"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Escanear IA</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E8E93]" />
          <input
            className="mac-input pl-9 text-xs"
            placeholder="Buscar por insumo, comercio o N° documento…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {logisticsPurchases.length === 0 ? (
          <div className="mac-surface p-8 text-center">
            <Receipt className="mx-auto h-7 w-7 text-[#8E8E93]" />
            <p className="mt-2 text-sm font-semibold text-[#1D1D1F]">
              No hay compras de logística registradas
            </p>
            <p className="mt-1 text-xs text-[#6E6E73]">
              Cada compra que registres o escanees se sumará automáticamente al Stock en WorkDesk.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {logisticsPurchases.map((p) => {
              const canDelete = isAdmin || p.createdBy === currentUser.id;
              return (
                <div
                  key={p.id}
                  className="mac-surface flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${STOCK_BADGE_STYLES[p.category]}`}
                      >
                        {STOCK_CATEGORY_LABELS[p.category]}
                      </span>
                      <span className="rounded-md bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#48484A]">
                        {p.documentType === 'factura' ? 'Factura' : 'Boleta'}
                      </span>
                      <span className="truncate text-xs font-semibold text-[#1D1D1F]">
                        {p.description}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#6E6E73]">
                      {p.quantity} {p.unit} × {formatCLP(p.unitPrice)} • {formatDateCL(p.date)}
                      {p.vendor ? ` • ${p.vendor}` : ''}
                      {p.documentRef ? ` • ${p.documentRef}` : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-sm font-bold text-[#1D1D1F]">{formatCLP(p.amount)}</span>
                    {p.receiptPath && (
                      <button
                        type="button"
                        onClick={() =>
                          setViewer({
                            title: p.description,
                            subtitle: `${formatDateCL(p.date)}${p.vendor ? ` • ${p.vendor}` : ''}`,
                            path: p.receiptPath,
                          })
                        }
                        className="rounded-lg p-1.5 text-[#0D9488] hover:bg-[#0D9488]/10"
                        title="Ver foto de boleta"
                      >
                        <Image className="h-4 w-4" />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `¿Eliminar compra "${p.description}" (${formatCLP(p.amount)})? También se descontarán ${p.quantity} ${p.unit} del stock de bodega.`,
                            )
                          ) {
                            void deleteLogisticsPurchase(p.id);
                          }
                        }}
                        className="rounded-lg p-1.5 text-[#8E8E93] hover:bg-black/5 hover:text-[#FF3B30]"
                        title="Eliminar compra y descontar stock"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <ReceiptViewerModal
          open={Boolean(viewer)}
          title={viewer?.title ?? 'Comprobante'}
          subtitle={viewer?.subtitle}
          receiptPath={viewer?.path ?? ''}
          onClose={() => setViewer(null)}
        />
      </div>
    );
  }

  if (!activeProject) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[10px] bg-black/[0.055] p-1 text-xs">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'materiales', label: 'Materiales' },
              { id: 'maquinarias_herramientas', label: 'Maq. y herram.' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`rounded-[8px] px-3 py-1 font-medium transition ${
                filter === opt.id
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={onOpenManual} className="mac-btn-secondary !px-3 !py-1.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            <span>Manual</span>
          </button>
          <button type="button" onClick={onOpenScanner} className="mac-btn-primary !px-3 !py-1.5 text-xs">
            <Camera className="h-3.5 w-3.5" />
            <span>Escanear IA</span>
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E8E93]" />
        <input
          className="mac-input pl-9 text-xs"
          placeholder="Buscar por material, comercio o N° documento…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {expenses.length === 0 ? (
        <div className="mac-surface p-8 text-center">
          <Receipt className="mx-auto h-7 w-7 text-[#8E8E93]" />
          <p className="mt-2 text-sm font-semibold text-[#1D1D1F]">No hay gastos registrados</p>
          <p className="mt-1 text-xs text-[#6E6E73]">
            Escanea una boleta o factura para cargarla automáticamente y sincronizarla con WorkDesk.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {expenses.map((exp) => {
            const canDelete = isAdmin || exp.createdBy === currentUser.id;
            const isMachinery = exp.category === 'maquinarias_herramientas';
            return (
              <div
                key={exp.id}
                className="mac-surface flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                        isMachinery
                          ? 'bg-[#FF9500]/15 text-[#B25E00]'
                          : 'bg-[#0D9488]/12 text-[#0F766E]'
                      }`}
                    >
                      {isMachinery ? 'Maq. y herram.' : 'Materiales'}
                    </span>
                    <span className="rounded-md bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#48484A]">
                      {exp.documentType === 'factura' ? 'Factura' : 'Boleta'}
                    </span>
                    <span className="truncate text-xs font-semibold text-[#1D1D1F]">
                      {exp.description}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#6E6E73]">
                    {exp.quantity} {exp.unit} × {formatCLP(exp.unitPrice)} • {formatDateCL(exp.date)}
                    {exp.vendor ? ` • ${exp.vendor}` : ''}
                    {exp.documentRef ? ` • ${exp.documentRef}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-sm font-bold text-[#1D1D1F]">{formatCLP(exp.amount)}</span>
                  {exp.receiptPath && (
                    <button
                      type="button"
                      onClick={() =>
                        setViewer({
                          title: exp.description,
                          subtitle: `${formatDateCL(exp.date)}${exp.vendor ? ` • ${exp.vendor}` : ''}`,
                          path: exp.receiptPath,
                        })
                      }
                      className="rounded-lg p-1.5 text-[#0D9488] hover:bg-[#0D9488]/10"
                      title="Ver foto de boleta"
                    >
                      <Image className="h-4 w-4" />
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`¿Eliminar "${exp.description}" (${formatCLP(exp.amount)})?`)) {
                          void deleteExpense(exp.id);
                        }
                      }}
                      className="rounded-lg p-1.5 text-[#8E8E93] hover:bg-black/5 hover:text-[#FF3B30]"
                      title="Eliminar gasto"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ReceiptViewerModal
        open={Boolean(viewer)}
        title={viewer?.title ?? 'Comprobante'}
        subtitle={viewer?.subtitle}
        receiptPath={viewer?.path ?? ''}
        onClose={() => setViewer(null)}
      />
    </div>
  );
};
