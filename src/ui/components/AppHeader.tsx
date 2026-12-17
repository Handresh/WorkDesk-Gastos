import React from 'react';
import { RefreshCw, Receipt } from 'lucide-react';
import { useGastos } from '@/state/GastosContext';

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

  return (
    <header className="mac-topbar sticky top-0 z-30 border-b border-black/[0.07] px-3 py-2.5 sm:px-6">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white shadow-sm">
            <Receipt className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tracking-tight text-[#1D1D1F]">
                WorkDesk Gastos
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#34C759]/30 bg-[#34C759]/10 px-2 py-0.5 text-[10px] font-medium text-[#1E7E34]">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    realtimeStatus === 'syncing'
                      ? 'animate-ping bg-[#FF9500]'
                      : 'animate-pulse bg-[#34C759]'
                  }`}
                />
                {realtimeStatus === 'syncing' ? 'Sincronizando' : 'En vivo'}
              </span>
              {environment === 'demo' && (
                <span className="rounded-full bg-[#FF9500]/15 px-2 py-0.5 text-[10px] font-semibold text-[#B25E00]">
                  PRUEBA
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#6E6E73]">{currentUser.fullName}</p>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-none">
          <select
            aria-label="Proyecto activo"
            value={activeProjectId}
            onChange={(e) => setActiveProjectId(e.target.value)}
            className="mac-input max-w-[240px] !py-1.5 text-xs font-medium sm:max-w-xs"
          >
            {snapshot.projects.length === 0 ? (
              <option value="">Sin proyectos asignados</option>
            ) : (
              snapshot.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectNumber} — {p.title}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            onClick={() => void refreshData(false)}
            className="mac-btn-secondary shrink-0 !p-2"
            title="Sincronizar ahora"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
