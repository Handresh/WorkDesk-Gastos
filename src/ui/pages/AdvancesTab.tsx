import React, { useMemo, useState } from 'react';
import { Banknote, Image, Plus, Trash2 } from 'lucide-react';
import { formatCLP, formatDateCL } from '@/domain/currency';
import { useGastos } from '@/state/GastosContext';
import { ReceiptViewerModal } from '@/ui/components/ReceiptViewerModal';

interface AdvancesTabProps {
  onOpenAdvance: () => void;
}

export const AdvancesTab: React.FC<AdvancesTabProps> = ({ onOpenAdvance }) => {
  const { currentUser, snapshot, activeProject, deleteAdvance } = useGastos();
  const [viewer, setViewer] = useState<{ title: string; subtitle?: string; path: string } | null>(
    null,
  );

  const advances = useMemo(() => {
    if (!snapshot || !activeProject) return [];
    return snapshot.advances.filter((a) => a.projectId === activeProject.id);
  }, [activeProject, snapshot]);

  if (!currentUser || !activeProject) return null;

  const isAdmin = currentUser.role === 'admin';
  const total = advances.reduce((acc, a) => acc + a.amount, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-xs text-[#6E6E73]">Total abonos en este proyecto</span>
          <p className="text-lg font-bold text-[#1E7E34]">{formatCLP(total)}</p>
        </div>
        <button type="button" onClick={onOpenAdvance} className="mac-btn-primary !px-3.5 !py-2 text-xs">
          <Plus className="h-4 w-4" />
          <span>Nuevo Abono</span>
        </button>
      </div>

      {advances.length === 0 ? (
        <div className="mac-surface p-8 text-center">
          <Banknote className="mx-auto h-7 w-7 text-[#8E8E93]" />
          <p className="mt-2 text-sm font-semibold text-[#1D1D1F]">No hay abonos registrados</p>
          <p className="mt-1 text-xs text-[#6E6E73]">
            Registra entregas en efectivo o transferencias escaneando el comprobante con IA.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {advances.map((adv) => {
            const canDelete = isAdmin || adv.createdBy === currentUser.id;
            return (
              <div
                key={adv.id}
                className="mac-surface flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#48484A]">
                      {adv.method === 'transferencia' ? 'Transferencia' : 'Efectivo'}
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
                  <span className="text-sm font-bold text-[#1E7E34]">{formatCLP(adv.amount)}</span>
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
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`¿Eliminar abono "${adv.description}" (${formatCLP(adv.amount)})?`)) {
                          void deleteAdvance(adv.id);
                        }
                      }}
                      className="rounded-lg p-1.5 text-[#8E8E93] hover:bg-black/5 hover:text-[#FF3B30]"
                      title="Eliminar abono"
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
