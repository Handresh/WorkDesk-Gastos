import React from 'react';
import { Banknote, Camera, Hammer, Package, Plus } from 'lucide-react';
import { formatCLP } from '@/domain/currency';
import { calculateProjectFieldSummary } from '@/domain/receiptCalculator';
import { useGastos } from '@/state/GastosContext';

interface SummaryTabProps {
  onOpenScanner: () => void;
  onOpenManual: () => void;
  onOpenAdvance: () => void;
}

export const SummaryTab: React.FC<SummaryTabProps> = ({
  onOpenScanner,
  onOpenManual,
  onOpenAdvance,
}) => {
  const { currentUser, snapshot, activeProject } = useGastos();
  if (!currentUser || !snapshot) return null;

  if (!activeProject) {
    return (
      <div className="mac-surface p-8 text-center">
        <p className="text-sm font-semibold text-[#1D1D1F]">No tienes proyectos asignados aún</p>
        <p className="mt-1 text-xs text-[#6E6E73]">
          Cuando el Administrador te asigne a un proyecto en WorkDesk aparecerá aquí en tiempo real.
        </p>
      </div>
    );
  }

  const projectExpenses = snapshot.expenses.filter((e) => e.projectId === activeProject.id);
  const projectAdvances = snapshot.advances.filter((a) => a.projectId === activeProject.id);
  const summary = calculateProjectFieldSummary(activeProject, projectExpenses, projectAdvances);
  const isAdmin = currentUser.role === 'admin';
  const negativeBalance = summary.balance < 0;

  return (
    <div className="space-y-4">
      {/* Acciones rápidas móviles */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <button
          type="button"
          onClick={onOpenScanner}
          className="mac-btn-primary !justify-start !rounded-2xl !px-4 !py-3.5 text-left"
        >
          <Camera className="h-5 w-5 shrink-0" />
          <div>
            <span className="block text-xs font-semibold">Escanear Boleta IA</span>
            <span className="block text-[10px] opacity-85">Foto boleta o factura</span>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenManual}
          className="mac-btn-secondary !justify-start !rounded-2xl !px-4 !py-3.5 text-left"
        >
          <Plus className="h-5 w-5 shrink-0 text-[#0D9488]" />
          <div>
            <span className="block text-xs font-semibold text-[#1D1D1F]">Gasto Manual</span>
            <span className="block text-[10px] text-[#6E6E73]">Material o arriendo</span>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenAdvance}
          className="mac-btn-secondary !justify-start !rounded-2xl !px-4 !py-3.5 text-left"
        >
          <Banknote className="h-5 w-5 shrink-0 text-[#34C759]" />
          <div>
            <span className="block text-xs font-semibold text-[#1D1D1F]">Registrar Abono</span>
            <span className="block text-[10px] text-[#6E6E73]">Efectivo o transferencia</span>
          </div>
        </button>
      </div>

      {/* Balance de rendición */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="mac-surface p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
            Abonos recibidos
          </span>
          <p className="mt-1 text-xl font-bold text-[#1D1D1F]">
            {formatCLP(summary.totalAdvances)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E6E73]">
            {projectAdvances.length} abono(s) registrado(s)
          </p>
        </div>

        <div className="mac-surface p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
            Total gastado
          </span>
          <p className="mt-1 text-xl font-bold text-[#1D1D1F]">
            {formatCLP(summary.totalSpent)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E6E73]">
            {projectExpenses.length} gasto(s) en terreno
          </p>
        </div>

        <div className="mac-surface p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
            {negativeBalance ? 'Saldo a favor (excedido)' : 'Saldo por rendir'}
          </span>
          <p
            className={`mt-1 text-xl font-bold ${
              negativeBalance ? 'text-[#FF3B30]' : 'text-[#1E7E34]'
            }`}
          >
            {formatCLP(summary.balance)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E6E73]">Abonos menos gastos</p>
        </div>
      </div>

      {/* Desglose Materiales vs Maquinarias y herramientas */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="mac-surface p-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E]">
              <Package className="h-4 w-4" />
              Materiales
            </span>
            {isAdmin && summary.materialsUsagePercent !== null && (
              <span className="text-xs font-semibold text-[#6E6E73]">
                {summary.materialsUsagePercent}%
              </span>
            )}
          </div>
          <p className="mt-2 text-lg font-bold text-[#1D1D1F]">
            {formatCLP(summary.materialsSpent)}
          </p>
          {isAdmin && summary.materialsEstimated !== null ? (
            <>
              <p className="text-[11px] text-[#6E6E73]">
                Estimado WorkDesk: <strong>{formatCLP(summary.materialsEstimated)}</strong>
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/[0.07]">
                <div
                  className={`h-full rounded-full ${
                    (summary.materialsUsagePercent ?? 0) > 100 ? 'bg-[#FF3B30]' : 'bg-[#0D9488]'
                  }`}
                  style={{ width: `${Math.min(100, summary.materialsUsagePercent ?? 0)}%` }}
                />
              </div>
            </>
          ) : (
            <p className="text-[11px] text-[#6E6E73]">Gastos acumulados en materiales</p>
          )}
        </div>

        <div className="mac-surface p-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C66E00]">
              <Hammer className="h-4 w-4" />
              Maq. y herramientas
            </span>
            {isAdmin && summary.machineryUsagePercent !== null && (
              <span className="text-xs font-semibold text-[#6E6E73]">
                {summary.machineryUsagePercent}%
              </span>
            )}
          </div>
          <p className="mt-2 text-lg font-bold text-[#1D1D1F]">
            {formatCLP(summary.machinerySpent)}
          </p>
          {isAdmin && summary.machineryEstimated !== null ? (
            <>
              <p className="text-[11px] text-[#6E6E73]">
                Estimado WorkDesk: <strong>{formatCLP(summary.machineryEstimated)}</strong>
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/[0.07]">
                <div
                  className={`h-full rounded-full ${
                    (summary.machineryUsagePercent ?? 0) > 100 ? 'bg-[#FF3B30]' : 'bg-[#FF9500]'
                  }`}
                  style={{ width: `${Math.min(100, summary.machineryUsagePercent ?? 0)}%` }}
                />
              </div>
            </>
          ) : (
            <p className="text-[11px] text-[#6E6E73]">Arriendos y herramientas del proyecto</p>
          )}
        </div>
      </div>
    </div>
  );
};
