import React, { useRef, useState } from 'react';
import { Camera, ImagePlus, Sparkles } from 'lucide-react';
import { getTodayISO } from '@/domain/currency';
import type { AdvanceMethod } from '@/domain/types';
import { analyzeTransfer, compressImageToBase64 } from '@/infrastructure/ai/geminiScanner';
import { useGastos } from '@/state/GastosContext';
import { Modal } from './Modal';

interface AdvanceModalProps {
  open: boolean;
  onClose: () => void;
}

export const AdvanceModal: React.FC<AdvanceModalProps> = ({ open, onClose }) => {
  const { activeProject, addAdvance, uploadReceiptImage, notify } = useGastos();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [method, setMethod] = useState<AdvanceMethod>('transferencia');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(() => getTodayISO());
  const [bank, setBank] = useState('');
  const [senderName, setSenderName] = useState('');
  const [operationNumber, setOperationNumber] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleScanTransfer = async (file: File | undefined) => {
    if (!file) return;
    setScanning(true);
    try {
      const compressed = await compressImageToBase64(file);
      setPreviewUrl(compressed.previewUrl);
      const data = await analyzeTransfer(compressed.base64Data, compressed.mimeType);
      setMethod('transferencia');
      setAmount(String(data.monto));
      if (data.fecha) setDate(data.fecha);
      setBank(data.banco);
      setSenderName(data.remitente);
      setOperationNumber(data.numeroOperacion);
      if (!description.trim()) {
        setDescription(data.banco ? `Transferencia ${data.banco}` : 'Abono transferencia');
      }
      notify('Comprobante leído con IA', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error leyendo comprobante', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) {
      notify('Selecciona un proyecto primero.', 'error');
      return;
    }
    const parsedAmount = Number(amount) || 0;
    if (parsedAmount <= 0) {
      notify('Ingresa un monto mayor a 0.', 'error');
      return;
    }

    setSaving(true);
    try {
      const receiptPath = previewUrl ? await uploadReceiptImage(previewUrl, 'adv') : '';
      await addAdvance({
        projectId: activeProject.id,
        amount: parsedAmount,
        date,
        description: description.trim() || (method === 'transferencia' ? 'Transferencia' : 'Efectivo'),
        method,
        bank,
        senderName,
        operationNumber,
        receiptPath,
      });
      setAmount('');
      setDescription('');
      setBank('');
      setSenderName('');
      setOperationNumber('');
      setPreviewUrl('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar Abono / Dinero a Rendir"
      subtitle={
        activeProject
          ? `Proyecto: ${activeProject.projectNumber} — ${activeProject.title}`
          : undefined
      }
      maxWidthClass="max-w-lg"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="mac-btn-secondary">
            Cancelar
          </button>
          <button
            type="submit"
            form="advance-form"
            disabled={saving || scanning}
            className="mac-btn-primary"
          >
            {saving ? 'Guardando…' : 'Guardar abono'}
          </button>
        </div>
      }
    >
      <form id="advance-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F5F7] p-3">
          <div className="text-xs">
            <p className="font-semibold text-[#1D1D1F]">¿Tienes comprobante de transferencia?</p>
            <p className="text-[11px] text-[#6E6E73]">La IA extrae monto, banco y fecha.</p>
          </div>
          <div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleScanTransfer(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={scanning}
              onClick={() => fileRef.current?.click()}
              className="mac-btn-secondary !px-3 !py-1.5 text-xs"
            >
              {scanning ? (
                <Sparkles className="h-3.5 w-3.5 animate-pulse text-[#0D9488]" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5 text-[#0D9488]" />
              )}
              <span>{scanning ? 'Leyendo…' : 'Escanear comprobante'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Método</label>
            <select
              className="mac-input text-xs"
              value={method}
              onChange={(e) => setMethod(e.target.value as AdvanceMethod)}
            >
              <option value="transferencia">Transferencia</option>
              <option value="efectivo">Efectivo</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Monto CLP *</label>
            <input
              required
              type="number"
              min={1}
              step="1"
              placeholder="0"
              className="mac-input text-right text-xs"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Descripción</label>
            <input
              className="mac-input text-xs"
              placeholder="Ej: Anticipo materiales"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#48484A]">Fecha</label>
            <input
              type="date"
              className="mac-input text-xs"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>

        {method === 'transferencia' && (
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#48484A]">Banco</label>
              <input
                className="mac-input text-xs"
                placeholder="BancoEstado"
                value={bank}
                onChange={(e) => setBank(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#48484A]">Remitente</label>
              <input
                className="mac-input text-xs"
                placeholder="Nombre"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#48484A]">N° Op.</label>
              <input
                className="mac-input text-xs"
                placeholder="OP-123"
                value={operationNumber}
                onChange={(e) => setOperationNumber(e.target.value)}
              />
            </div>
          </div>
        )}

        {previewUrl && (
          <div className="flex items-center gap-2 rounded-xl border border-black/[0.07] bg-[#FAFAFC] p-2 text-xs text-[#48484A]">
            <Camera className="h-4 w-4 text-[#0D9488]" />
            <span>Comprobante adjunto listo para subir.</span>
          </div>
        )}
      </form>
    </Modal>
  );
};
