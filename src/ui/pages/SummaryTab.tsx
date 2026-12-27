import React, { useState } from 'react';
import {
  Calendar,
  Hammer,
  Image,
  Package,
  PlusSquare,
  ScanLine,
} from 'lucide-react';
import { formatCLP, formatDateNumericCL } from '@/domain/currency';
import {
  buildLogisticsRecentMovements,
  buildRecentMovements,
  calculateLogisticsSummary,
  calculateProjectFieldSummary,
  type RecentMovement,
} from '@/domain/receiptCalculator';
import { useGastos } from '@/state/GastosContext';
import { ReceiptViewerModal } from '@/ui/components/ReceiptViewerModal';

interface SummaryTabProps {
  onOpenScanner: () => void;
  onOpenManual: () => void;
}

export const SummaryTab: React.FC<SummaryTabProps> = ({
  onOpenScanner,
  onOpenManual,
}) => {
  const { currentUser, snapshot, activeProject, isLogisticsMode } = useGastos();
  const [viewerMovement, setViewerMovement] = useState<RecentMovement | null>(null);

  if (!currentUser || !snapshot) return null;

  if (isLogisticsMode) {
    const logisticsSummary = calculateLogisticsSummary(snapshot.logisticsPurchases);
    const recentPurchases = buildLogisticsRecentMovements(snapshot.logisticsPurchases, 10);

    return (
      <div className="space-y-5">
        <section className="rounded-[24px] bg-[#1C1C1E] p-5 text-white shadow-[0_14px_32px_rgba(0,0,0,0.16)]">
          <p className="text-xs font-medium text-[#A1A1A6]">Total Compras Logística</p>
          <p className="mt-1 break-words text-3xl font-bold leading-tight tracking-tight text-white tabular-nums sm:text-[34px]">
            {formatCLP(logisticsSummary.totalSpent)}
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="min-w-0 rounded-2xl border border-white/[0.08] bg-white/[0.06] px-3.5 py-3">
              <p className="text-[11px] font-medium text-[#A1A1A6]">Materiales</p>
              <p className="mt-1 truncate text-base font-bold tracking-tight text-white tabular-nums sm:text-lg">
                {formatCLP(logisticsSummary.materialsSpent)}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border border-white/[0.08] bg-white/[0.06] px-3.5 py-3">
              <p className="text-[11px] font-medium text-[#A1A1A6]">EPP y Herram.</p>
              <p className="mt-1 truncate text-base font-bold tracking-tight text-white tabular-nums sm:text-lg">
                {formatCLP(logisticsSummary.eppSpent + logisticsSummary.toolsSpent)}
              </p>
            </div>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-[#A1A1A6]">
            <span>Ingreso automático al Stock de WorkDesk (sin abonos)</span>
            <span>
              {logisticsSummary.purchaseCount}{' '}
              {logisticsSummary.purchaseCount === 1 ? 'compra' : 'compras'} ·{' '}
              {snapshot.stockItems.length} ítems en stock
            </span>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onOpenManual}
            className="flex min-w-0 flex-col items-center justify-center gap-2.5 rounded-2xl border border-black/[0.06] bg-white px-2 py-4 text-center shadow-[0_2px_8px_rgba(0,0,0,0.04)] transition hover:bg-black/[0.02] active:scale-[0.98]"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-black/[0.05] text-[#1D1D1F]">
              <PlusSquare className="h-5 w-5" />
            </span>
            <span className="text-xs font-semibold leading-tight text-[#1D1D1F]">
              Compra Manual
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenScanner}
            className="flex min-w-0 flex-col items-center justify-center gap-2.5 rounded-2xl border border-[#007AFF]/25 bg-[#007AFF]/[0.08] px-2 py-4 text-center shadow-[0_2px_8px_rgba(0,122,255,0.08)] transition hover:bg-[#007AFF]/[0.12] active:scale-[0.98]"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#007AFF] text-white shadow-sm">
              <ScanLine className="h-5 w-5" />
            </span>
            <span className="text-xs font-semibold leading-tight text-[#007AFF]">
              Escanear Boleta
            </span>
          </button>
        </section>

        <section className="space-y-3">
          <h2 className="text-[15px] font-bold tracking-tight text-[#1D1D1F]">
            Últimas compras de stock
          </h2>

          {recentPurchases.length === 0 ? (
            <div className="rounded-2xl border border-black/[0.05] bg-white p-6 text-center shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
              <p className="text-xs font-medium text-[#6E6E73]">
                Aún no hay compras registradas para Logística.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentPurchases.map((m) => (
                <div
                  key={m.id}
                  className="min-w-0 rounded-2xl border border-black/[0.05] bg-white px-4 py-3.5 shadow-[0_2px_8px_rgba(0,0,0,0.03)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-[#1D1D1F]">
                      {m.title}
                    </p>
                    <span className="shrink-0 text-sm font-bold text-[#0066CC] tabular-nums">
                      {formatCLP(m.amount)}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6E6E73]">
                      <span className="rounded-full bg-[#007AFF]/12 px-2.5 py-0.5 font-semibold text-[#0066CC]">
                        {m.badgeLabel}
                      </span>
                      {m.detailText && <span>{m.detailText}</span>}
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {formatDateNumericCL(m.date)}
                      </span>
                    </div>

                    {m.receiptPath && (
                      <button
                        type="button"
                        onClick={() => setViewerMovement(m)}
                        className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-black/[0.03] px-2 py-1 text-[11px] font-medium text-[#1D1D1F] transition hover:bg-black/[0.07]"
                        title="Ver comprobante"
                      >
                        <Image className="h-3.5 w-3.5" />
                        <span>Foto</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <ReceiptViewerModal
          open={Boolean(viewerMovement)}
          title={viewerMovement?.title ?? 'Comprobante'}
          subtitle={
            viewerMovement
              ? `${viewerMovement.badgeLabel} · ${formatDateNumericCL(viewerMovement.date)}`
              : undefined
          }
          receiptPath={viewerMovement?.receiptPath ?? ''}
          onClose={() => setViewerMovement(null)}
        />
      </div>
    );
  }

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
  const recentMovements = buildRecentMovements(projectExpenses, projectAdvances, 10);
  const isAdmin = currentUser.role === 'admin';
  const negativeBalance = summary.balance < 0;

  const progressColorClass =
    summary.usagePercent > 100 || negativeBalance
      ? 'bg-[#FF453A]'
      : summary.usagePercent >= 80
        ? 'bg-[#FF9F0A]'
        : 'bg-[#30D158]';

  return (
    <div className="space-y-5">
      {/* Tarjeta oscura principal (Balance disponible) */}
      <section className="rounded-[24px] bg-[#1C1C1E] p-5 text-white shadow-[0_14px_32px_rgba(0,0,0,0.16)]">
        <p className="text-xs font-medium text-[#A1A1A6]">Balance disponible</p>
        <p
          className={`mt-1 break-words text-3xl font-bold leading-tight tracking-tight tabular-nums sm:text-[34px] ${
            negativeBalance ? 'text-[#FF6961]' : 'text-white'
          }`}
        >
          {formatCLP(summary.balance)}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="min-w-0 rounded-2xl border border-white/[0.08] bg-white/[0.06] px-3.5 py-3">
            <p className="text-[11px] font-medium text-[#A1A1A6]">Abonos (Finanzas)</p>
            <p className="mt-1 truncate text-base font-bold tracking-tight text-white tabular-nums sm:text-lg">
              {formatCLP(summary.totalAdvances)}
            </p>
          </div>
          <div className="min-w-0 rounded-2xl border border-white/[0.08] bg-white/[0.06] px-3.5 py-3">
            <p className="text-[11px] font-medium text-[#A1A1A6]">Total Gastos</p>
            <p className="mt-1 truncate text-base font-bold tracking-tight text-white tabular-nums sm:text-lg">
              {formatCLP(summary.totalSpent)}
            </p>
          </div>
        </div>

        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.12]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${progressColorClass}`}
            style={{ width: `${Math.min(100, Math.max(0, summary.usagePercent))}%` }}
          />
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-[#A1A1A6]">
          <span>{summary.usagePercent}% de abonos gastados</span>
          <span>
            {projectAdvances.length} {projectAdvances.length === 1 ? 'abono' : 'abonos'} ·{' '}
            {projectExpenses.length} {projectExpenses.length === 1 ? 'gasto' : 'gastos'}
          </span>
        </div>
      </section>

      {/* Acciones rápidas */}
      <section className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onOpenManual}
          className="flex min-w-0 flex-col items-center justify-center gap-2.5 rounded-2xl border border-black/[0.06] bg-white px-2 py-4 text-center shadow-[0_2px_8px_rgba(0,0,0,0.04)] transition hover:bg-black/[0.02] active:scale-[0.98]"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-black/[0.05] text-[#1D1D1F]">
            <PlusSquare className="h-5 w-5" />
          </span>
          <span className="text-xs font-semibold leading-tight text-[#1D1D1F]">Gasto Manual</span>
        </button>

        <button
          type="button"
          onClick={onOpenScanner}
          className="flex min-w-0 flex-col items-center justify-center gap-2.5 rounded-2xl border border-[#007AFF]/25 bg-[#007AFF]/[0.08] px-2 py-4 text-center shadow-[0_2px_8px_rgba(0,122,255,0.08)] transition hover:bg-[#007AFF]/[0.12] active:scale-[0.98]"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#007AFF] text-white shadow-sm">
            <ScanLine className="h-5 w-5" />
          </span>
          <span className="text-xs font-semibold leading-tight text-[#007AFF]">Escanear Boleta</span>
        </button>
      </section>

      {/* Últimos movimientos */}
      <section className="space-y-3">
        <h2 className="text-[15px] font-bold tracking-tight text-[#1D1D1F]">Últimos movimientos</h2>

        {recentMovements.length === 0 ? (
          <div className="rounded-2xl border border-black/[0.05] bg-white p-6 text-center shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
            <p className="text-xs font-medium text-[#6E6E73]">
              Aún no hay abonos ni gastos registrados en este proyecto.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {recentMovements.map((m) => {
              const isAdvance = m.kind === 'advance';
              return (
                <div
                  key={m.id}
                  className="min-w-0 rounded-2xl border border-black/[0.05] bg-white px-4 py-3.5 shadow-[0_2px_8px_rgba(0,0,0,0.03)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-[#1D1D1F]">
                      {m.title}
                    </p>
                    <span
                      className={`shrink-0 text-sm font-bold tabular-nums ${
                        isAdvance ? 'text-[#1E8E3E]' : 'text-[#D93025]'
                      }`}
                    >
                      {isAdvance ? '+' : '-'}
                      {formatCLP(m.amount)}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6E6E73]">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${
                          isAdvance
                            ? 'bg-[#34C759]/15 text-[#1E7E34]'
                            : 'bg-black/[0.06] text-[#3A3A3C]'
                        }`}
                      >
                        {m.badgeLabel}
                      </span>
                      {m.detailText && <span>{m.detailText}</span>}
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {formatDateNumericCL(m.date)}
                      </span>
                    </div>

                    {m.receiptPath && (
                      <button
                        type="button"
                        onClick={() => setViewerMovement(m)}
                        className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-black/[0.03] px-2 py-1 text-[11px] font-medium text-[#1D1D1F] transition hover:bg-black/[0.07]"
                        title="Ver comprobante"
                      >
                        <Image className="h-3.5 w-3.5" />
                        <span>Foto</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Presupuesto WorkDesk (solo Admin con estimados o gastos registrados) */}
      {(() => {
        const showMaterialsCard =
          summary.materialsEstimated !== null || summary.materialsSpent > 0;
        const showMachineryCard =
          summary.machineryEstimated !== null || summary.machinerySpent > 0;
        if (!isAdmin || (!showMaterialsCard && !showMachineryCard)) return null;

        return (
          <section className="space-y-2.5 pt-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6E73]">
              Presupuesto WorkDesk (Solo Admin)
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {showMaterialsCard && (
                <div className="rounded-2xl border border-black/[0.05] bg-white p-4 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E]">
                      <Package className="h-4 w-4" />
                      Materiales
                    </span>
                    {summary.materialsUsagePercent !== null && (
                      <span className="text-xs font-semibold text-[#6E6E73]">
                        {summary.materialsUsagePercent}%
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-base font-bold text-[#1D1D1F]">
                    {formatCLP(summary.materialsSpent)}
                  </p>
                  {summary.materialsEstimated !== null ? (
                    <>
                      <p className="text-[11px] text-[#6E6E73]">
                        Estimado: <strong>{formatCLP(summary.materialsEstimated)}</strong>
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/[0.07]">
                        <div
                          className={`h-full rounded-full ${
                            (summary.materialsUsagePercent ?? 0) > 100
                              ? 'bg-[#FF3B30]'
                              : 'bg-[#0D9488]'
                          }`}
                          style={{
                            width: `${Math.min(100, summary.materialsUsagePercent ?? 0)}%`,
                          }}
                        />
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-[#8E8E93]">Sin estimado definido</p>
                  )}
                </div>
              )}

              {showMachineryCard && (
                <div className="rounded-2xl border border-black/[0.05] bg-white p-4 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C66E00]">
                      <Hammer className="h-4 w-4" />
                      Maq. y herramientas
                    </span>
                    {summary.machineryUsagePercent !== null && (
                      <span className="text-xs font-semibold text-[#6E6E73]">
                        {summary.machineryUsagePercent}%
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-base font-bold text-[#1D1D1F]">
                    {formatCLP(summary.machinerySpent)}
                  </p>
                  {summary.machineryEstimated !== null ? (
                    <>
                      <p className="text-[11px] text-[#6E6E73]">
                        Estimado: <strong>{formatCLP(summary.machineryEstimated)}</strong>
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/[0.07]">
                        <div
                          className={`h-full rounded-full ${
                            (summary.machineryUsagePercent ?? 0) > 100
                              ? 'bg-[#FF3B30]'
                              : 'bg-[#FF9500]'
                          }`}
                          style={{
                            width: `${Math.min(100, summary.machineryUsagePercent ?? 0)}%`,
                          }}
                        />
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-[#8E8E93]">Sin estimado definido</p>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })()}

      <ReceiptViewerModal
        open={Boolean(viewerMovement)}
        title={viewerMovement?.title ?? 'Comprobante'}
        subtitle={
          viewerMovement
            ? `${viewerMovement.badgeLabel} · ${formatDateNumericCL(viewerMovement.date)}`
            : undefined
        }
        receiptPath={viewerMovement?.receiptPath ?? ''}
        onClose={() => setViewerMovement(null)}
      />
    </div>
  );
};
