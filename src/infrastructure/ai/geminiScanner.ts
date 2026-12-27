import { parseLocalizedNumber } from '@/domain/currency';
import type { ScannedReceipt, ScannedReceiptItem, ScannedTransfer } from '@/domain/types';
import { getAppConfig } from '@/infrastructure/config';
import { getSupabaseClient } from '@/infrastructure/supabase/client';

const LEGACY_LOCAL_KEY_STORAGE = 'workdesk_gastos_gemini_key_v1';
export const DEFAULT_AI_MODEL = 'gemini-helium';
export const DIRECT_MODELS = [
  DEFAULT_AI_MODEL,
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];

export function clearLegacyLocalGeminiApiKey(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(LEGACY_LOCAL_KEY_STORAGE);
}

export function compressImageToBase64(
  file: File,
  maxDimension = 1600,
  quality = 0.82,
): Promise<{ base64Data: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No se seleccionó ninguna imagen.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen en este navegador.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64Data = dataUrl.split(',')[1] ?? '';
        resolve({
          base64Data,
          mimeType: 'image/jpeg',
          previewUrl: dataUrl,
        });
      };
      img.src = String(reader.result ?? '');
    };
    reader.readAsDataURL(file);
  });
}

async function invokeEdgeAi(
  mode: 'ping' | 'receipt' | 'transfer',
  payload?: { base64Data?: string; mimeType?: string },
): Promise<{ raw: unknown; source: 'supabase'; model: string }> {
  const { mode: dataMode } = getAppConfig();
  if (dataMode !== 'supabase') {
    throw new Error('El escaneo con IA requiere conexión con el servidor Supabase.');
  }

  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke('analyze-receipt', {
    body: { mode, ...payload },
  });

  if (error) {
    let detailedMessage = error.message;
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      try {
        const body = (await context.json()) as { error?: string } | null;
        if (body?.error) detailedMessage = body.error;
      } catch {
        // Mantener mensaje original si el cuerpo no es JSON
      }
    }
    throw new Error(detailedMessage || 'No se pudo contactar al servicio de escaneo IA.');
  }

  if (!data?.ok) {
    const msg =
      (data as { error?: string } | null)?.error ||
      'No se pudo procesar el documento con IA.';
    throw new Error(msg);
  }

  return { raw: data.data ?? data, source: 'supabase', model: data.model || DEFAULT_AI_MODEL };
}

export function normalizeScannedReceipt(raw: Record<string, unknown>): ScannedReceipt {
  const tipoDocumento = raw.tipoDocumento === 'factura' ? 'factura' : 'boleta';
  const parsedDescGlobal = parseLocalizedNumber(raw.descuentoGlobal, { isMoney: false });
  const descuentoGlobal =
    Number.isFinite(parsedDescGlobal) && parsedDescGlobal > 0
      ? Math.min(100, Math.round(parsedDescGlobal * 100) / 100)
      : 0;

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items: ScannedReceiptItem[] = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .filter((it) => typeof it.nombre === 'string' && it.nombre.trim().length > 0)
    .map((it) => {
      let cantidad = parseLocalizedNumber(it.cantidad, { isMoney: false });
      if (!Number.isFinite(cantidad) || cantidad <= 0) cantidad = 1;

      let valorUnitario = parseLocalizedNumber(it.valorUnitario, { isMoney: true });
      let subtotal = parseLocalizedNumber(it.total, { isMoney: true });
      const parsedDesc = parseLocalizedNumber(it.descuento, { isMoney: false });
      let descuento = Number.isFinite(parsedDesc) && parsedDesc > 0 ? parsedDesc : 0;

      const bruto = Number.isFinite(valorUnitario) ? cantidad * valorUnitario : 0;
      if (descuento > 100 && bruto > 0) {
        descuento = (descuento / bruto) * 100;
      }
      descuento = Math.min(100, Math.max(0, Math.round(descuento * 100) / 100));

      if (!Number.isFinite(subtotal) && Number.isFinite(valorUnitario)) {
        subtotal = Math.max(0, Math.round(cantidad * valorUnitario * (1 - descuento / 100)));
      } else if (!Number.isFinite(valorUnitario) && Number.isFinite(subtotal)) {
        const factor = 1 - descuento / 100;
        valorUnitario =
          factor > 0 ? Math.round((subtotal / (cantidad * factor)) * 100) / 100 : 0;
      } else if (!Number.isFinite(subtotal) && !Number.isFinite(valorUnitario)) {
        subtotal = 0;
        valorUnitario = 0;
      } else if (subtotal === 0 && valorUnitario > 0) {
        subtotal = Math.max(0, Math.round(cantidad * valorUnitario * (1 - descuento / 100)));
      }

      return {
        categoria:
          it.categoria === 'maquinarias_herramientas'
            ? 'maquinarias_herramientas'
            : 'materiales',
        nombre: String(it.nombre).trim(),
        cantidad,
        unidad: typeof it.unidad === 'string' && it.unidad.trim() ? it.unidad.trim() : 'Unid',
        valorUnitario,
        descuento,
        subtotal,
      };
    });

  if (items.length === 0) {
    throw new Error('No se detectaron ítems en el documento. Intenta con una foto más nítida.');
  }

  const validDate =
    typeof raw.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.fecha) ? raw.fecha : null;

  return {
    tipoDocumento,
    fecha: validDate,
    comercio: typeof raw.comercio === 'string' ? raw.comercio.trim() : '',
    numeroBoleta: typeof raw.numeroBoleta === 'string' ? raw.numeroBoleta.trim() : '',
    descuentoGlobal,
    items,
  };
}

export async function analyzeReceipt(
  base64Data: string,
  mimeType = 'image/jpeg',
): Promise<ScannedReceipt> {
  const { raw } = await invokeEdgeAi('receipt', { base64Data, mimeType });
  return normalizeScannedReceipt((raw ?? {}) as Record<string, unknown>);
}

export async function analyzeTransfer(
  base64Data: string,
  mimeType = 'image/jpeg',
): Promise<ScannedTransfer> {
  const { raw } = await invokeEdgeAi('transfer', { base64Data, mimeType });
  const parsed = (raw ?? {}) as Record<string, unknown>;

  const monto = parseLocalizedNumber(parsed.monto, { isMoney: true });
  if (!Number.isFinite(monto) || monto <= 0) {
    throw new Error(
      'No se pudo detectar el monto transferido. Intenta con otra imagen o ingrésalo manual.',
    );
  }

  const validDate =
    typeof parsed.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.fecha)
      ? parsed.fecha
      : null;

  return {
    monto,
    fecha: validDate,
    banco: typeof parsed.banco === 'string' ? parsed.banco.trim() : '',
    remitente: typeof parsed.remitente === 'string' ? parsed.remitente.trim() : '',
    numeroOperacion:
      typeof parsed.numeroOperacion === 'string' ? parsed.numeroOperacion.trim() : '',
  };
}

export async function testAiConnection(): Promise<{ source: 'supabase'; model: string }> {
  const res = await invokeEdgeAi('ping');
  return { source: res.source, model: res.model };
}
