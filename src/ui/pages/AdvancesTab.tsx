import React, { useMemo, useState } from 'react';
import { Banknote, Image, Info } from 'lucide-react';
import { formatCLP, formatDateCL } from '@/domain/currency';
import { calculateProjectFieldSummary, formatAdvanceMethod } from '@/domain/receiptCalculator';
import { useGastos } from '@/state/GastosContext';
import { ReceiptViewerModal } from '@/ui/components/ReceiptViewerModal';

export const AdvancesTab: React.FC = () => {
  const { currentUser, snapshot, activeProject } = useGastos();
  const [viewer, setViewer] = useState<{ title: string; subtitle?: string; path: string } | null>(
    null,
  );

  const advances = useMemo(() => {
    if (!snapshot || !activeProject) return [];
    return snapshot.advances.filter((a) => a.projectId === activeProject.id);
  }, [activeProject, snapshot]);

  const projectExpenses = useMemo(() => {
    if (!snapshot || !activeProject) return [];
    return snapshot.expenses.filter((e) => e.projectId === activeProject.id);
  }, [activeProject, snapshot]);

  if (!currentUser || !activeProject) return null;

  const summary = calculateProjectFieldSummary(activeProject, projectExpenses, advances);
  const negativeBalance = summary.balance < 0;

  return (
    <div className="space-y-4">
      <div className="mac-surface space-y-3 p-4">
        <div className="grid grid-cols-3 gap-2 text-center sm:gap-3">
          <div className="rounded-xl border border-black/[0.05] bg-[#FAFAFC] px-2 py-2.5">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73]">
              Abonos
            </span>
            <p className="mt-1 truncate text-sm font-bold text-[#1E7E34] tabular-nums sm:text-base">
              {formatCLP(summary.totalAdvances)}
            </p>
          </div>
          <div className="rounded-xl border border-black/[0.05] bg-[#FAFAFC] px-2 py-2.5">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73]">
              Gastado
            </span>
            <p className="mt-1 truncate text-sm font-bold text-[#1D1D1F] tabular-nums sm:text-base">
              {formatCLP(summary.totalSpent)}
            </p>
          </div>
          <div className="rounded-xl border border-black/[0.05] bg-[#FAFAFC] px-2 py-2.5">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73]">
              Saldo restante
            </span>
            <p
              className={`mt-1 truncate text-sm font-bold tabular-nums sm:text-base ${
                negativeBalance ? 'text-[#C1121F]' : 'text-[#1E7E34]'
              }`}
            >
              {formatCLP(summary.balance)}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-[#007AFF]/20 bg-[#007AFF]/[0.06] px-3 py-2 text-[11px] text-[#0055B3]">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            Los abonos se ingresan únicamente desde el módulo <strong>Finanzas</strong> en WorkDesk
            y se sincronizan en tiempo real.
          </p>
        </div>
      </div>

      {advances.length === 0 ? (
        <div className="mac-surface p-8 text-center">
          <Banknote className="mx-auto h-7 w-7 text-[#8E8E93]" />
          <p className="mt-2 text-sm font-semibold text-[#1D1D1F]">
            No hay abonos registrados desde Finanzas para este proyecto.
          </p>
          <p className="mt-1 text-xs text-[#6E6E73]">
            Cuando el Administrador registre un abono vinculado a este proyecto en WorkDesk,
            aparecerá aquí automáticamente.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {advances.map((adv) => {
            const methodLabel = formatAdvanceMethod(adv.method);
            return (
              <div
                key={adv.id}
                className="mac-surface flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {adv.source === 'finanzas' && (
                      <span className="rounded bg-[#34C759]/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#1E7E34]">
                        Finanzas
                      </span>
                    )}
                    <span className="rounded bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#48484A]">
                      {methodLabel}
                    </span>
                    <span className="truncate text-xs font-semibold text-[#1D1D1F]">
                      {adv.description}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#6E6E73]">
                    {formatDateCL(adv.date)}
                    {adv.bank ? ` • ${adv.bank}` : ''}
                    {adv.senderName ? ` • ${adv.senderName}` : ''}
                    {adv.operationNumber ? ` • ${adv.operationNumber}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-sm font-bold text-[#1E7E34] tabular-nums">
                    +{formatCLP(adv.amount)}
                  </span>
                  {adv.receiptPath && (
                    <button
                      type="button"
                      onClick={() =>
                        setViewer({
                          title: adv.description,
                          subtitle: `${formatDateCL(adv.date)}${adv.bank ? ` • ${adv.bank}` : ''}`,
                          path: adv.receiptPath,
                        })
                      }
                      className="rounded-lg p-1.5 text-[#0D9488] hover:bg-[#0D9488]/10"
                      title="Ver comprobante"
                    >
                      <Image className="h-4 w-4" />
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
