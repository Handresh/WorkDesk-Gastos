import React from 'react';
import { RefreshCw } from 'lucide-react';
import { LOGISTICS_TARGET_ID, type RealtimeStatus } from '@/domain/types';
import { useGastos } from '@/state/GastosContext';

const REALTIME_STATUS_UI: Record<
  RealtimeStatus,
  { badgeClass: string; dotClass: string; label: string; title: string }
> = {
  live: {
    badgeClass: 'border-[#34C759]/30 bg-[#34C759]/10 text-[#1E7E34]',
    dotClass: 'animate-pulse bg-[#34C759]',
    label: 'En vivo',
    title: 'Sincronización en tiempo real activa',
  },
  syncing: {
    badgeClass: 'border-[#FF9500]/30 bg-[#FF9500]/10 text-[#B25E00]',
    dotClass: 'animate-ping bg-[#FF9500]',
    label: 'Sincronizando',
    title: 'Sincronizando cambios con el servidor',
  },
  offline: {
    badgeClass: 'border-[#FF3B30]/30 bg-[#FF3B30]/10 text-[#C92A2A]',
    dotClass: 'bg-[#FF3B30]',
    label: 'Sin conexión',
    title: 'Sin conexión a internet o error al sincronizar',
  },
};

export const AppHeader: React.FC = () => {
  const {
    environment,
    realtimeStatus,
    currentUser,
    snapshot,
    activeProjectId,
    setActiveProjectId,
    refreshData,
  } = useGastos();

  if (!currentUser || !snapshot) return null;

  const statusUi = REALTIME_STATUS_UI[realtimeStatus];

  return (
    <header className="sticky top-0 z-30 w-full border-b border-black/[0.06] bg-[#F5F5F7]/90 px-4 pt-3 pb-3 backdrop-blur-lg sm:px-6">
      <div className="mx-auto min-w-0 max-w-2xl space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6E73]">
            CONTROL DE GASTOS
          </span>
          <div className="flex items-center gap-1.5">
            {environment === 'demo' && (
              <span className="rounded-full bg-[#FF9500]/15 px-2 py-0.5 text-[10px] font-semibold text-[#B25E00]">
                PRUEBA
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusUi.badgeClass}`}
              title={statusUi.title}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusUi.dotClass}`} />
              {statusUi.label}
            </span>
          </div>
        </div>

        <div className="flex w-full min-w-0 items-center gap-2">
          <select
            aria-label="Destino activo"
            value={activeProjectId}
            onChange={(e) => setActiveProjectId(e.target.value)}
            className="min-w-0 w-full flex-1 truncate rounded-xl border border-transparent bg-black/[0.05] px-3.5 py-2.5 text-sm font-semibold text-[#1D1D1F] outline-none transition focus:border-[#007AFF] focus:bg-white"
          >
            <optgroup label="Bodega">
              <option value={LOGISTICS_TARGET_ID}>Logística - Compras</option>
            </optgroup>
            <optgroup label="Proyectos">
              {snapshot.projects.length === 0 ? (
                <option value="" disabled>
                  Sin proyectos asignados
                </option>
              ) : (
                snapshot.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectNumber} — {p.title}
                  </option>
                ))
              )}
            </optgroup>
          </select>
          <button
            type="button"
            onClick={() => void refreshData(false)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-black/[0.08] bg-black/[0.04] text-[#1D1D1F] transition hover:bg-black/[0.08]"
            title="Sincronizar ahora"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
