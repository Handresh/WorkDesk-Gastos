import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, LogOut, RotateCcw, Sparkles } from 'lucide-react';
import { buildLogisticsCsv, buildProjectCsv } from '@/domain/csvExporter';
import {
  clearLegacyLocalGeminiApiKey,
  testAiConnection,
} from '@/infrastructure/ai/geminiScanner';
import { useGastos } from '@/state/GastosContext';

export const SettingsTab: React.FC = () => {
  const {
    environment,
    mode,
    currentUser,
    snapshot,
    activeProject,
    isLogisticsMode,
    switchDemoUser,
    resetDemoData,
    signOut,
    notify,
  } = useGastos();

  const [testing, setTesting] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  useEffect(() => {
    clearLegacyLocalGeminiApiKey();
  }, []);

  if (!currentUser || !snapshot) return null;

  const handleTestAi = async () => {
    setTesting(true);
    setConnectionStatus(null);
    try {
      const res = await testAiConnection();
      const label = `Conectado vía servidor Supabase (${res.model})`;
      setConnectionStatus({ ok: true, text: label });
      notify(label, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error probando conexión IA';
      setConnectionStatus({ ok: false, text: msg });
      notify(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleExportCsv = () => {
    if (isLogisticsMode) {
      const csv = buildLogisticsCsv(snapshot.logisticsPurchases);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Compras-Logistica.csv';
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    if (!activeProject) return;
    const projectExpenses = snapshot.expenses.filter((e) => e.projectId === activeProject.id);
    const projectAdvances = snapshot.advances.filter((a) => a.projectId === activeProject.id);
    const csv = buildProjectCsv(activeProject, projectExpenses, projectAdvances);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Gastos-${activeProject.projectNumber}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Motor IA seguro en Supabase */}
      <div className="mac-surface space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#0D9488]" />
            <div>
              <h3 className="text-xs font-semibold text-[#1D1D1F]">
                Motor de Escaneo IA (Supabase)
              </h3>
              <p className="text-[11px] text-[#6E6E73]">
                La clave de Gemini se gestiona de forma segura en el servidor (Supabase Secrets) y
                nunca se guarda en el navegador.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTestAi()}
            className="mac-btn-primary text-xs"
          >
            {testing ? 'Probando…' : 'Probar IA'}
          </button>
        </div>

        {connectionStatus && (
          <p
            className={`flex items-center gap-1.5 text-[11px] font-medium ${
              connectionStatus.ok ? 'text-[#0F766E]' : 'text-[#C92A22]'
            }`}
          >
            {connectionStatus.ok ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{connectionStatus.text}</span>
          </p>
        )}
      </div>

      {/* Exportación Excel */}
      {(isLogisticsMode || activeProject) && (
        <div className="mac-surface flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h3 className="text-xs font-semibold text-[#1D1D1F]">
              {isLogisticsMode
                ? 'Exportar reporte de Logística'
                : 'Exportar reporte del proyecto'}
            </h3>
            <p className="text-[11px] text-[#6E6E73]">
              {isLogisticsMode
                ? 'Descarga las compras de stock en formato CSV compatible con Excel.'
                : `Descarga ${activeProject?.projectNumber} en formato CSV compatible con Excel.`}
            </p>
          </div>
          <button type="button" onClick={handleExportCsv} className="mac-btn-secondary text-xs">
            <Download className="h-3.5 w-3.5" />
            <span>Descargar Excel (.csv)</span>
          </button>
        </div>
      )}

      {/* Cuenta / Entorno */}
      <div className="mac-surface space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-[#1D1D1F]">{currentUser.fullName}</h3>
            <p className="text-[11px] text-[#6E6E73]">
              {currentUser.email} • {currentUser.role === 'admin' ? 'Administrador' : 'Empleado'}
            </p>
          </div>
          {mode === 'supabase' && (
            <button
              type="button"
              onClick={() => void signOut()}
              className="mac-btn-secondary text-xs text-[#FF3B30]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Cerrar sesión</span>
            </button>
          )}
        </div>

        {environment === 'demo' && mode === 'local' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-3">
            <select
              aria-label="Cambiar cuenta demo"
              value={currentUser.id}
              onChange={(e) => void switchDemoUser(e.target.value)}
              className="mac-input min-w-0 w-full max-w-full text-xs sm:max-w-xs"
            >
              {snapshot.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} ({p.role === 'admin' ? 'Admin' : 'Empleado'})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void resetDemoData()}
              className="mac-btn-secondary text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reiniciar datos Demo</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
