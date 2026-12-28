import React, { useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useAppUpdate } from '@/infrastructure/pwa/updateManager';
import { Modal } from './Modal';

export const UpdateBanner: React.FC = () => {
  const { updateAvailable, isUpdating, applyUpdate } = useAppUpdate();
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (!updateAvailable) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirmOpen(true)}
        className="fixed bottom-20 right-4 z-50 flex items-center gap-2 rounded-full bg-[#FF9500] px-4 py-2 text-xs font-semibold text-white shadow-lg transition hover:bg-[#E08600] md:bottom-5"
      >
        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        <span>Nueva actualización disponible</span>
      </button>

      <Modal
        open={confirmOpen}
        onClose={() => !isUpdating && setConfirmOpen(false)}
        title="Actualizar WorkDesk Gastos"
        maxWidthClass="max-w-md"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => setConfirmOpen(false)}
              className="mac-btn-secondary"
            >
              Más tarde
            </button>
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => void applyUpdate()}
              className="mac-btn-primary"
            >
              {isUpdating ? 'Actualizando…' : 'Actualizar ahora'}
            </button>
          </div>
        }
      >
        <div className="flex items-start gap-3 text-xs text-[#48484A]">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF9500]" />
          <p>
            Antes de refrescar para aplicar la actualización, asegúrate de haber guardado cualquier
            boleta o abono que estés editando.
          </p>
        </div>
      </Modal>
    </>
  );
};
