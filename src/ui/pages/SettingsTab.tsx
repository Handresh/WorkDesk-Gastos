import React, { useState } from 'react';
import { CheckCircle2, Download, KeyRound, LogOut, RotateCcw, Sparkles } from 'lucide-react';
import { buildLogisticsCsv, buildProjectCsv } from '@/domain/csvExporter';
import {
  getLocalGeminiApiKey,
  setLocalGeminiApiKey,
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

  const [apiKey, setApiKey] = useState(() => getLocalGeminiApiKey());
  const [testing, setTesting] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<string | null>(null);

  if (!currentUser || !snapshot) return null;

  const handleSaveKey = () => {
    setLocalGeminiApiKey(apiKey);
    notify('Clave Gemini local guardada', 'success');
  };

  const handleTestAi = async () => {
    setTesting(true);
    setConnectionStatus(null);
    try {
      const res = await testAiConnection();
      const label =
        res.source === 'supabase'
          ? `Conectado vía servidor Supabase (${res.model})`
          : `Conectado vía clave local (${res.model})`;
      setConnectionStatus(label);
      notify(label, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error probando conexión IA';
      setConnectionStatus(msg);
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
      {/* Motor IA híbrido */}
      <div className="mac-surface space-y-3 p-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#0D9488]" />
          <div>
            <h3 className="text-xs font-semibold text-[#1D1D1F]">
              Motor de Escaneo IA (Híbrido)
            </h3>
            <p className="text-[11px] text-[#6E6E73]">
              {mode === 'supabase'
                ? 'Usa automáticamente la Edge Function segura en Supabase y, si falta, tu clave local de respaldo.'
                : 'En modo Prueba usa la Gemini API Key guardada en este navegador.'}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-[11px] font-medium text-[#48484A]">
            Gemini API Key de respaldo (opcional en Producción)
          </label>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-0 w-full flex-1 sm:min-w-[200px]">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8E8E93]" />
              <input
                type="password"
                className="mac-input pl-8 text-xs"
                placeholder="AIza..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>
            <button type="button" onClick={handleSaveKey} className="mac-btn-secondary text-xs">
              Guardar clave
            </button>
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
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#0F766E]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{connectionStatus}</span>
            </p>
          )}
        </div>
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
