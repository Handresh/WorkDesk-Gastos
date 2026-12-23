import { parseLocalizedNumber } from '@/domain/currency';
import type { ScannedReceipt, ScannedReceiptItem, ScannedTransfer } from '@/domain/types';
import { getAppConfig } from '@/infrastructure/config';
import { getSupabaseClient } from '@/infrastructure/supabase/client';

const LOCAL_KEY_STORAGE = 'workdesk_gastos_gemini_key_v1';
export const DEFAULT_AI_MODEL = 'gemini-helium';
export const DIRECT_MODELS = [
  DEFAULT_AI_MODEL,
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];

function isModelUnavailableError(status: number, message: string): boolean {
  return (
    status === 404 ||
    status === 429 ||
    /no longer available|not found|deprecated|not supported/i.test(message)
  );
}

async function discoverFlashModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': apiKey },
    });
    if (!res.ok) return [];
    const payload = (await res.json().catch(() => null)) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    } | null;
    const rawModels = Array.isArray(payload?.models) ? payload.models : [];

    const candidates = rawModels
      .filter((m) => {
        const name = (m.name ?? '').toLowerCase();
        const methods = m.supportedGenerationMethods ?? [];
        return (
          name.includes('gemini') &&
          (name.includes('helium') || name.includes('flash')) &&
          !/tts|image|audio|embedding|live/i.test(name) &&
          methods.includes('generateContent')
        );
      })
      .map((m) => String(m.name).replace(/^models\//, ''));

    const scoreModel = (id: string) => {
      if (id.includes('helium')) return 100;
      const verMatch = /gemini-(\d+(?:\.\d+)?)/.exec(id);
      const ver = verMatch ? parseFloat(verMatch[1]) : 0;
      const liteBonus = id.includes('flash-lite') ? 0.05 : 0;
      return ver + liteBonus;
    };

    return Array.from(new Set(candidates)).sort((a, b) => scoreModel(b) - scoreModel(a));
  } catch {
    return [];
  }
}

export function getLocalGeminiApiKey(): string {
  if (typeof localStorage === 'undefined') return '';
  return (localStorage.getItem(LOCAL_KEY_STORAGE) ?? '').trim();
}

export function setLocalGeminiApiKey(key: string): void {
  if (typeof localStorage === 'undefined') return;
  const clean = key.trim();
  if (clean) {
    localStorage.setItem(LOCAL_KEY_STORAGE, clean);
  } else {
    localStorage.removeItem(LOCAL_KEY_STORAGE);
  }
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

const RECEIPT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    tipoDocumento: { type: 'STRING', enum: ['boleta', 'factura'] },
    fecha: { type: 'STRING', nullable: true },
    comercio: { type: 'STRING' },
    numeroBoleta: { type: 'STRING' },
    descuentoGlobal: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          categoria: { type: 'STRING', enum: ['materiales', 'maquinarias_herramientas'] },
          nombre: { type: 'STRING' },
          cantidad: { type: 'STRING' },
          unidad: { type: 'STRING' },
          valorUnitario: { type: 'STRING' },
          descuento: { type: 'STRING' },
          total: { type: 'STRING' },
        },
        required: [
          'categoria',
          'nombre',
          'cantidad',
          'unidad',
          'valorUnitario',
          'descuento',
          'total',
        ],
      },
    },
  },
  required: ['tipoDocumento', 'comercio', 'numeroBoleta', 'descuentoGlobal', 'items'],
};

const TRANSFER_SCHEMA = {
  type: 'OBJECT',
  properties: {
    monto: { type: 'STRING' },
    fecha: { type: 'STRING', nullable: true },
    banco: { type: 'STRING' },
    remitente: { type: 'STRING' },
    numeroOperacion: { type: 'STRING' },
  },
  required: ['monto', 'banco', 'remitente', 'numeroOperacion'],
};

async function callDirectGemini(
  apiKey: string,
  parts: unknown[],
  responseSchema?: unknown,
): Promise<{ text: string; model: string }> {
  let lastError = 'No se pudo contactar a Gemini API.';
  const tried = new Set<string>();

  const tryModels = async (models: string[]): Promise<{ text: string; model: string } | null> => {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const body: Record<string, unknown> = { contents: [{ role: 'user', parts }] };
      if (responseSchema) {
        body.generationConfig = { responseMimeType: 'application/json', responseSchema };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
      });

      const payload = await res.json().catch(() => null);
      if (res.ok) {
        const text = payload?.candidates?.[0]?.content?.parts
          ?.filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === 'string')
          .map((p: { text: string }) => p.text)
          .join('');
        return { text: text || '', model };
      }

      lastError = payload?.error?.message || `Error Gemini (${res.status})`;
      if (!isModelUnavailableError(res.status, lastError)) {
        throw new Error(lastError);
      }
    }
    return null;
  };

  const directResult = await tryModels(DIRECT_MODELS);
  if (directResult) return directResult;

  const discovered = (await discoverFlashModels(apiKey)).filter((m) => !tried.has(m)).slice(0, 3);
  if (discovered.length > 0) {
    const discoveredResult = await tryModels(discovered);
    if (discoveredResult) return discoveredResult;
  }

  throw new Error(lastError);
}

async function invokeHybridAi(
  mode: 'ping' | 'receipt' | 'transfer',
  payload?: { base64Data?: string; mimeType?: string },
): Promise<{ raw: unknown; source: 'supabase' | 'local'; model: string }> {
  const { mode: dataMode, environment } = getAppConfig();
  const localKey = getLocalGeminiApiKey();

  if (environment === 'demo' && localKey) {
    return runLocalFallback(localKey, mode, payload);
  }

  if (dataMode === 'supabase') {
    const client = getSupabaseClient();
    const { data, error } = await client.functions.invoke('analyze-receipt', {
      body: { mode, ...payload },
    });

    if (!error && data?.ok) {
      return { raw: data.data ?? data, source: 'supabase', model: data.model || 'gemini' };
    }

    // Si el servidor no tiene GEMINI_API_KEY aún, usar la clave local de respaldo si existe
    if (localKey) {
      return runLocalFallback(localKey, mode, payload);
    }

    const msg =
      (data as { error?: string } | null)?.error ||
      error?.message ||
      'No se encontró API Key de Gemini en el servidor ni en Ajustes.';
    throw new Error(msg);
  }

  if (!localKey) {
    throw new Error('Configura tu Gemini API Key en Ajustes para usar el escaneo con IA.');
  }
  return runLocalFallback(localKey, mode, payload);
}

async function runLocalFallback(
  apiKey: string,
  mode: 'ping' | 'receipt' | 'transfer',
  payload?: { base64Data?: string; mimeType?: string },
): Promise<{ raw: unknown; source: 'local'; model: string }> {
  if (mode === 'ping') {
    const res = await callDirectGemini(apiKey, [{ text: 'Responde solo OK.' }]);
    return { raw: { ok: true }, source: 'local', model: res.model };
  }

  const base64Data = payload?.base64Data ?? '';
  const mimeType = payload?.mimeType ?? 'image/jpeg';

  if (mode === 'receipt') {
    const prompt = [
      'Analiza esta fotografía de una boleta, recibo o factura chilena de materiales de construcción, ferretería o arriendo de maquinarias y herramientas.',
      'Identifica si es BOLETA ("boleta") o FACTURA ("factura": desglosa Neto + IVA 19%).',
      'Los montos están en Pesos Chilenos (CLP). El punto (.) es SIEMPRE separador de miles, NUNCA decimal.',
      'Si es FACTURA extrae valorUnitario y total en valor NETO (sin IVA). Si es BOLETA usa precios finales con IVA incluido.',
      'Clasifica cada ítem en "materiales" o "maquinarias_herramientas".',
    ].join('\n');
    const res = await callDirectGemini(
      apiKey,
      [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }],
      RECEIPT_SCHEMA,
    );
    return { raw: JSON.parse(res.text), source: 'local', model: res.model };
  }

  const prompt = [
    'Analiza este comprobante de transferencia bancaria o pago electrónico en Chile (CLP).',
    'Extrae monto en CLP (el punto separa miles, nunca decimales), fecha (YYYY-MM-DD), banco, remitente y número de operación.',
  ].join('\n');
  const res = await callDirectGemini(
    apiKey,
    [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }],
    TRANSFER_SCHEMA,
  );
  return { raw: JSON.parse(res.text), source: 'local', model: res.model };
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
  const { raw } = await invokeHybridAi('receipt', { base64Data, mimeType });
  return normalizeScannedReceipt((raw ?? {}) as Record<string, unknown>);
}

export async function analyzeTransfer(
  base64Data: string,
  mimeType = 'image/jpeg',
): Promise<ScannedTransfer> {
  const { raw } = await invokeHybridAi('transfer', { base64Data, mimeType });
  const parsed = (raw ?? {}) as Record<string, unknown>;

  const monto = parseLocalizedNumber(parsed.monto, { isMoney: true });
  if (!Number.isFinite(monto) || monto <= 0) {
    throw new Error('No se pudo detectar el monto transferido. Intenta con otra imagen o ingrésalo manual.');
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

export async function testAiConnection(): Promise<{ source: 'supabase' | 'local'; model: string }> {
  const res = await invokeHybridAi('ping');
  return { source: res.source, model: res.model };
}
