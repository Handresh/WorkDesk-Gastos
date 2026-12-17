import React, { useMemo, useState } from 'react';
import { Camera, Image, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { formatCLP, formatDateCL } from '@/domain/currency';
import type { FieldExpenseCategory } from '@/domain/types';
import { useGastos } from '@/state/GastosContext';
import { ReceiptViewerModal } from '@/ui/components/ReceiptViewerModal';

interface ExpensesTabProps {
  onOpenScanner: () => void;
  onOpenManual: () => void;
}

type CategoryFilter = 'all' | FieldExpenseCategory;

export const ExpensesTab: React.FC<ExpensesTabProps> = ({ onOpenScanner, onOpenManual }) => {
  const { currentUser, snapshot, activeProject, deleteExpense } = useGastos();
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [search, setSearch] = useState('');
  const [viewer, setViewer] = useState<{ title: string; subtitle?: string; path: string } | null>(
    null,
  );

  const expenses = useMemo(() => {
    if (!snapshot || !activeProject) return [];
    const term = search.trim().toLowerCase();
    return snapshot.expenses.filter((e) => {
      if (e.projectId !== activeProject.id) return false;
      if (filter !== 'all' && e.category !== filter) return false;
      if (!term) return true;
      return [e.description, e.vendor, e.documentRef].some((v) =>
        v.toLowerCase().includes(term),
      );
    });
  }, [activeProject, filter, search, snapshot]);

  if (!currentUser || !activeProject) return null;

  const isAdmin = currentUser.role === 'admin';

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
