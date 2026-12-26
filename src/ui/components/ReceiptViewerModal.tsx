import React, { useEffect, useState } from 'react';
import { Download, ZoomIn, ZoomOut } from 'lucide-react';
import { useGastos } from '@/state/GastosContext';
import { Modal } from './Modal';

interface ReceiptViewerModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  receiptPath: string;
  onClose: () => void;
}

export const ReceiptViewerModal: React.FC<ReceiptViewerModalProps> = ({
  open,
  title,
  subtitle,
  receiptPath,
  onClose,
}) => {
  const { getReceiptImageUrl } = useGastos();
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!open || !receiptPath) {
      setImageUrl(null);
      setError(null);
      setZoom(1);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setZoom(1);

    getReceiptImageUrl(receiptPath)
      .then((url) => {
        if (!cancelled) setImageUrl(url);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Error cargando imagen.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [getReceiptImageUrl, open, receiptPath]);

  const isPdf =
    /\.pdf(?:$|\?)/i.test(receiptPath) || /^data:application\/pdf/i.test(imageUrl ?? '');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      maxWidthClass="max-w-3xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {!isPdf && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="mac-btn-secondary !px-2.5 !py-1.5 text-xs"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[44px] text-center text-xs font-medium text-[#48484A]">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                  className="mac-btn-secondary !px-2.5 !py-1.5 text-xs"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            {imageUrl && (
              <a
                href={imageUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={isPdf ? 'comprobante.pdf' : 'comprobante.jpg'}
                className="mac-btn-secondary !px-3 !py-1.5 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Descargar</span>
              </a>
            )}
            <button type="button" onClick={onClose} className="mac-btn-primary !px-4 !py-1.5 text-xs">
              Cerrar
            </button>
          </div>
        </div>
      }
    >
      <div className="flex min-h-[280px] items-center justify-center overflow-auto rounded-xl bg-black/5 p-3">
        {loading && <p className="text-xs text-[#6E6E73]">Cargando comprobante…</p>}
        {error && <p className="text-xs text-[#FF3B30]">{error}</p>}
        {!loading && !error && imageUrl && isPdf && (
          <iframe
            src={imageUrl}
            title={title}
            sandbox="allow-scripts allow-same-origin allow-downloads"
            referrerPolicy="no-referrer"
            className="h-[62vh] w-full rounded-lg border border-black/10 bg-white shadow-sm"
          />
        )}
        {!loading && !error && imageUrl && !isPdf && (
          <img
            src={imageUrl}
            alt={title}
            style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}
            className="max-h-[62vh] rounded-lg object-contain shadow-sm transition-transform"
          />
        )}
      </div>
    </Modal>
  );
};
