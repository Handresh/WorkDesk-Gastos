import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODELS = [
  "gemini-helium",
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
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
          (name.includes("helium") || name.includes("flash")) &&
          !/tts|image|audio|embedding|live/i.test(name) &&
          methods.includes("generateContent")
        );
      })
      .map((m) => String(m.name).replace(/^models\//, ""));

    const scoreModel = (id: string) => {
      if (id.includes("helium")) return 100;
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

const TRANSFER_SCHEMA = {
  type: "OBJECT",
  properties: {
    monto: {
      type: "STRING",
      description:
        'Monto transferido en CLP como texto (ej. "150000"). El punto separa miles, NO decimales.',
    },
    fecha: {
      type: "STRING",
      nullable: true,
      description: "Fecha de transferencia YYYY-MM-DD si aparece, o null.",
    },
    banco: {
      type: "STRING",
      description: "Nombre del banco o plataforma, o cadena vacía.",
    },
    remitente: {
      type: "STRING",
      description: "Nombre de quien transfiere si aparece, o cadena vacía.",
    },
    numeroOperacion: {
      type: "STRING",
      description: "Número de operación o comprobante si aparece, o cadena vacía.",
    },
  },
  required: ["monto", "banco", "remitente", "numeroOperacion"],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

async function callGemini(apiKey: string, parts: unknown[], responseSchema?: unknown) {
  let lastError = "No se pudo contactar a Gemini.";
  let lastStatus = 500;
  const tried = new Set<string>();

  const tryModels = async (models: string[]) => {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const requestBody: Record<string, unknown> = {
        contents: [{ role: "user", parts }],
      };
      if (responseSchema) {
        requestBody.generationConfig = {
          responseMimeType: "application/json",
          responseSchema,
        };
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(requestBody),
      });

      const payload = await res.json().catch(() => null);
      if (res.ok) {
        const text = payload?.candidates?.[0]?.content?.parts
          ?.filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === "string")
          .map((p: { text: string }) => p.text)
          .join("");
        return { ok: true as const, model, text: text || "" };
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

  return { ok: false as const, status: lastStatus, error: lastError };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  const apiKey = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  if (!apiKey) {
    return jsonResponse(
      {
        code: "MISSING_SERVER_API_KEY",
        error: "GEMINI_API_KEY no configurada en Supabase Secrets.",
      },
      503,
    );
  }

  try {
    const body = await req.json();
    const mode = body?.mode;

    if (mode === "ping") {
      const result = await callGemini(apiKey, [{ text: "Responde solo OK." }]);
      if (!result.ok) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse({ ok: true, model: result.model });
    }

    const base64Data = String(body?.base64Data || "");
    const mimeType = String(body?.mimeType || "image/jpeg");
    if (!base64Data) {
      return jsonResponse({ error: "Falta la imagen en base64." }, 400);
    }

    if (mode === "receipt") {
      const prompt = [
        "Analiza esta fotografía de una boleta, recibo o factura chilena de materiales de construcción, ferretería o arriendo de maquinarias y herramientas.",
        'Identifica si es BOLETA ("boleta") o FACTURA ("factura": en Chile desglosan Neto + IVA 19% + Total).',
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
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse({ ok: true, model: result.model, data: JSON.parse(result.text) });
    }

    if (mode === "transfer") {
      const prompt = [
        "Analiza este comprobante de transferencia bancaria o pago electrónico en Chile (CLP).",
        "Extrae monto en CLP (el punto separa miles, nunca decimales), fecha (YYYY-MM-DD), banco, remitente y número de operación.",
      ].join("\n");

      const result = await callGemini(
        apiKey,
        [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }],
        TRANSFER_SCHEMA,
      );
      if (!result.ok) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return jsonResponse({ ok: true, model: result.model, data: JSON.parse(result.text) });
    }

    return jsonResponse({ error: "Modo no soportado." }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Error interno en analyze-receipt" },
      500,
    );
  }
});
