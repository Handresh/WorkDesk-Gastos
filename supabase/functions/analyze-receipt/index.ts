import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://handresh.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5174",
]);

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MAX_BASE64_CHARS = 8 * 1024 * 1024; // ~6 MB binarios
const MAX_REQUEST_BYTES = MAX_BASE64_CHARS + 64 * 1024;

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://handresh.github.io";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const MODELS = [
  "gemini-helium",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
];

function isModelUnavailableError(status: number, message: string): boolean {
  return (
    status === 404 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /no longer available|not found|deprecated|not supported|high demand|overloaded|unavailable|try again later|temporarily|resource exhausted/i.test(
      message,
    )
  );
}

function isTransientOverload(status: number, message: string): boolean {
  return (
    status === 503 ||
    status === 504 ||
    status === 429 ||
    /high demand|overloaded|unavailable|try again later|temporarily|resource exhausted|tiempo de espera/i.test(
      message,
    )
  );
}

function buildThinkingConfig(model: string): Record<string, unknown> | undefined {
  const id = model.trim().toLowerCase();
  if (id === "gemini-helium" || /^gemini-(?:3(?:\.\d+)?|4)-/.test(id)) {
    return { thinkingLevel: "MINIMAL" };
  }
  if (/^gemini-2\.5-/.test(id)) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function discoverFlashModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models", {
      headers: { "x-goog-api-key": apiKey },
    });
    if (!res.ok) return [];
    const payload = (await res.json().catch(() => null)) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    } | null;
    const rawModels = Array.isArray(payload?.models) ? payload.models : [];

    const candidates = rawModels
      .filter((m) => {
        const name = (m.name ?? "").toLowerCase();
        const methods = m.supportedGenerationMethods ?? [];
        return (
          name.includes("gemini") &&
          (name.includes("flash") || name.includes("helium")) &&
          !/gemini-1\.|gemini-2\.0|tts|image|audio|embedding|live/i.test(name) &&
          methods.includes("generateContent")
        );
      })
      .map((m) => String(m.name).replace(/^models\//, ""));

    const scoreModel = (id: string) => {
      const verMatch = /gemini-(\d+(?:\.\d+)?)/.exec(id);
      const ver = verMatch ? parseFloat(verMatch[1]) : 0;
      const liteBonus = id.includes("flash-lite") ? 0.05 : 0;
      return ver + liteBonus;
    };

    return Array.from(new Set(candidates)).sort((a, b) => scoreModel(b) - scoreModel(a));
  } catch {
    return [];
  }
}

const RECEIPT_SCHEMA = {
  type: "OBJECT",
  properties: {
    tipoDocumento: {
      type: "STRING",
      enum: ["boleta", "factura"],
      description:
        'Usa "factura" si es Factura o Factura Electrónica (desglosa Neto + IVA 19%); usa "boleta" si es Boleta, Ticket o Recibo con IVA incluido.',
    },
    fecha: {
      type: "STRING",
      nullable: true,
      description: "Fecha de compra en formato YYYY-MM-DD si aparece en el documento, o null.",
    },
    comercio: {
      type: "STRING",
      description: "Nombre de la ferretería, tienda, empresa de arriendo o proveedor.",
    },
    numeroBoleta: {
      type: "STRING",
      description: "Número de boleta o folio de factura si aparece, o cadena vacía.",
    },
    descuentoGlobal: {
      type: "STRING",
      description:
        'Porcentaje de descuento global al pie entre 0 y 100 (ej. "10" o "0"). Si aparece en pesos, conviértelo a porcentaje del subtotal.',
    },
    items: {
      type: "ARRAY",
      description: "Lista de materiales o arriendos de maquinarias/herramientas.",
      items: {
        type: "OBJECT",
        properties: {
          categoria: {
            type: "STRING",
            enum: ["materiales", "maquinarias_herramientas"],
            description:
              'Usa "maquinarias_herramientas" si corresponde a arriendo o compra de maquinaria/herramienta/equipo; usa "materiales" para insumos o materiales de obra.',
          },
          nombre: {
            type: "STRING",
            description: "Nombre limpio y claro del material o maquinaria/herramienta.",
          },
          cantidad: {
            type: "STRING",
            description: 'Cantidad comprada/arrendada como texto (ej. "1", "10", "1,5").',
          },
          unidad: {
            type: "STRING",
            description:
              "Unidad normalizada: Unid, ml, m², m³, Kg, Lt, GL, hr, día, saco, caja, paquete, rollo, plancha.",
          },
          valorUnitario: {
            type: "STRING",
            description:
              "Precio unitario en CLP antes de descuento de línea. En boleta: con IVA incluido. En factura: valor NETO (sin IVA). El punto separa miles.",
          },
          descuento: {
            type: "STRING",
            description: 'Porcentaje de descuento de línea entre 0 y 100 (ej. "0").',
          },
          total: {
            type: "STRING",
            description:
              "Subtotal de la línea en CLP ya descontado (en factura es NETO). El punto separa miles.",
          },
        },
        required: [
          "categoria",
          "nombre",
          "cantidad",
          "unidad",
          "valorUnitario",
          "descuento",
          "total",
        ],
      },
    },
  },
  required: ["tipoDocumento", "comercio", "numeroBoleta", "descuentoGlobal", "items"],
};

function jsonResponse(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

function safeParseGeminiJson(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function callGemini(apiKey: string, parts: unknown[], responseSchema?: unknown) {
  let lastError = "No se pudo contactar a Gemini.";
  let lastStatus = 500;
  const tried = new Set<string>();

  const tryModels = async (models: string[], forceRetry = false) => {
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      if (!forceRetry && tried.has(model)) continue;
      tried.add(model);

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const requestBody: Record<string, unknown> = {
        contents: [{ role: "user", parts }],
      };
      const thinkingConfig = buildThinkingConfig(model);
      if (responseSchema || thinkingConfig) {
        const generationConfig: Record<string, unknown> = {};
        if (responseSchema) {
          generationConfig.responseMimeType = "application/json";
          generationConfig.responseSchema = responseSchema;
          if (/^gemini-2\.5-/i.test(model.trim())) {
            generationConfig.temperature = 0;
          }
        }
        if (thinkingConfig) {
          generationConfig.thinkingConfig = thinkingConfig;
        }
        requestBody.generationConfig = generationConfig;
      }

      const timeoutMs = !forceRetry && i === 0 && model === MODELS[0] ? 12000 : 15000;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          lastStatus = 504;
          lastError = `Tiempo de espera agotado en el modelo ${model}`;
          continue;
        }
        lastStatus = 502;
        lastError = err instanceof Error ? err.message : "Error de red al contactar Gemini.";
        continue;
      } finally {
        clearTimeout(timeoutId);
      }

      const payload = await res.json().catch(() => null);
      if (res.ok) {
        const text = payload?.candidates?.[0]?.content?.parts
          ?.filter(
            (p: { thought?: boolean; text?: string }) =>
              !p.thought && typeof p.text === "string",
          )
          .map((p: { text: string }) => p.text)
          .join("");
        const cleanText = String(text ?? "").trim();
        if (payload?.promptFeedback?.blockReason || !cleanText) {
          return {
            ok: false as const,
            status: 422,
            error:
              "La IA no pudo leer el documento (respuesta vacía o filtrada). Intenta con una foto más nítida.",
          };
        }
        return { ok: true as const, model, text: cleanText };
      }

      lastStatus = res.status;
      lastError = payload?.error?.message || `Error Gemini (${res.status})`;
      if (!isModelUnavailableError(res.status, lastError)) {
        return { ok: false as const, status: lastStatus, error: lastError };
      }
    }
    return null;
  };

  const direct = await tryModels(MODELS);
  if (direct) return direct;

  const discovered = (await discoverFlashModels(apiKey)).filter((m) => !tried.has(m)).slice(0, 3);
  if (discovered.length > 0) {
    const fallback = await tryModels(discovered);
    if (fallback) return fallback;
  }

  if (isTransientOverload(lastStatus, lastError)) {
    await sleep(900);
    const retry = await tryModels(MODELS, true);
    if (retry) return retry;
    return {
      ok: false as const,
      status: lastStatus,
      error:
        "El servicio de IA de Google tiene alta demanda temporal en este momento. Espera unos segundos e inténtalo nuevamente.",
    };
  }

  return { ok: false as const, status: lastStatus, error: lastError };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: getCorsHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, { error: "Método no permitido." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(req, { error: "Configuración del servidor incompleta." }, 500);
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return jsonResponse(req, { error: "Falta autenticación." }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const {
    data: { user: caller },
    error: callerError,
  } = await adminClient.auth.getUser(token);

  if (callerError || !caller) {
    return jsonResponse(req, { error: "Sesión inválida o expirada." }, 401);
  }

  const { data: callerProfile, error: profileError } = await adminClient
    .from("profiles")
    .select("active")
    .eq("id", caller.id)
    .single();

  if (profileError || !callerProfile?.active) {
    return jsonResponse(
      req,
      { error: "Tu cuenta no está activa para usar el escaneo IA." },
      403,
    );
  }

  const apiKey = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  if (!apiKey) {
    return jsonResponse(
      req,
      {
        code: "MISSING_SERVER_API_KEY",
        error: "GEMINI_API_KEY no configurada en Supabase Secrets.",
      },
      503,
    );
  }

  try {
    const contentLengthHeader = req.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredBytes = Number(contentLengthHeader);
      if (Number.isFinite(declaredBytes) && declaredBytes > MAX_REQUEST_BYTES) {
        return jsonResponse(
          req,
          { error: "La solicitud supera el tamaño máximo permitido (6 MB)." },
          413,
        );
      }
    }

    const rawBody = await req.text();
    if (rawBody.length > MAX_REQUEST_BYTES) {
      return jsonResponse(
        req,
        { error: "La solicitud supera el tamaño máximo permitido (6 MB)." },
        413,
      );
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return jsonResponse(req, { error: "Cuerpo JSON inválido." }, 400);
    }
    const mode = body?.mode;

    if (mode === "ping") {
      const result = await callGemini(apiKey, [{ text: "Responde solo OK." }]);
      if (!result.ok) {
        return jsonResponse(req, { error: result.error }, result.status);
      }
      return jsonResponse(req, { ok: true, model: result.model });
    }

    const base64Data = String(body?.base64Data || "").trim();
    const mimeType = String(body?.mimeType || "image/jpeg").trim().toLowerCase();
    if (!base64Data) {
      return jsonResponse(req, { error: "Falta la imagen en base64." }, 400);
    }
    if (base64Data.length > MAX_BASE64_CHARS) {
      return jsonResponse(
        req,
        { error: "La imagen supera el tamaño máximo permitido (6 MB)." },
        413,
      );
    }
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return jsonResponse(
        req,
        { error: "Formato de imagen no permitido. Usa JPG, PNG o WEBP." },
        400,
      );
    }

    if (mode === "receipt") {
      const todayCL = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Santiago",
      }).format(new Date());
      const prompt = [
        "Analiza esta fotografía de una boleta, recibo o factura chilena de materiales de construcción, ferretería o arriendo de maquinarias y herramientas.",
        'Identifica si es BOLETA ("boleta") o FACTURA ("factura": en Chile desglosan Neto + IVA 19% + Total).',
        `Fecha de referencia de hoy en Chile: ${todayCL}. En Chile las fechas impresas usan formato DD/MM/YYYY o DD-MM-YYYY; lee con precisión los 4 dígitos del año (sin confundir 6 con 3) y devuelve "fecha" en formato YYYY-MM-DD, o null si no es legible.`,
        "Los montos están en Pesos Chilenos (CLP). El punto (.) es SIEMPRE separador de miles, NUNCA decimal.",
        "Si es FACTURA extrae valorUnitario y total en valor NETO (sin IVA). Si es BOLETA usa precios finales con IVA incluido.",
        'Clasifica cada ítem en "materiales" o "maquinarias_herramientas". No incluyas líneas de SUBTOTAL, NETO, IVA, TOTAL o VUELTO.',
      ].join("\n");

      const result = await callGemini(
        apiKey,
        [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }],
        RECEIPT_SCHEMA,
      );
      if (!result.ok) {
        return jsonResponse(req, { error: result.error }, result.status);
      }
      const parsed = safeParseGeminiJson(result.text);
      if (!parsed) {
        return jsonResponse(
          req,
          { error: "La IA devolvió una respuesta incompleta. Intenta nuevamente." },
          422,
        );
      }
      return jsonResponse(req, { ok: true, model: result.model, data: parsed });
    }

    return jsonResponse(req, { error: "Modo no soportado." }, 400);
  } catch (err) {
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : "Error interno en analyze-receipt" },
      500,
    );
  }
});
