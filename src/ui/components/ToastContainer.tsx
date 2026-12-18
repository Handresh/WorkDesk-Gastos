import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useGastos } from '@/state/GastosContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useGastos();
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-3 top-16 z-50 flex w-full max-w-[calc(100vw-1.5rem)] flex-col gap-2 sm:max-w-xs">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border border-black/10 bg-white/95 px-3.5 py-2.5 text-xs font-medium shadow-mac backdrop-blur-md"
        >
          <div className="flex items-center gap-2">
            {toast.tone === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34C759]" />}
            {toast.tone === 'error' && <AlertCircle className="h-4 w-4 shrink-0 text-[#FF3B30]" />}
            {toast.tone === 'info' && <Info className="h-4 w-4 shrink-0 text-[#0D9488]" />}
            <span className="text-[#1D1D1F]">{toast.title}</span>
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="rounded p-0.5 text-[#8E8E93] hover:text-[#1D1D1F]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
