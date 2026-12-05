import {
  type ImageSymbolSignal,
  parseImageSymbolSignal,
} from "./orchestrator.ts";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}
function getResponseOutputText(value: unknown): string {
  const raw = record(value);
  if (typeof raw.output_text === "string") return raw.output_text;
  const chunks: string[] = [];
  for (const output of Array.isArray(raw.output) ? raw.output : []) {
    const row = record(output);
    for (const content of Array.isArray(row.content) ? row.content : []) {
      const part = record(content);
      if (part.type === "output_text" && typeof part.text === "string") {
        chunks.push(part.text);
      }
    }
  }
  return chunks.join("\n");
}
function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function evaluateProhibitedSymbols(input: {
  openaiKey: string;
  imageUrls: string[];
}) {
  const empty: ImageSymbolSignal = {
    checked: false,
    matched: false,
    category: "none",
    confidence: 0,
    symbols: [],
    context: "none",
    reasonCodes: [],
  };

  if (input.imageUrls.length === 0) {
    return {
      signal: empty,
      raw: null,
      latency: 0,
      error: null,
    };
  }

  const started = Date.now();

  const imageParts = input.imageUrls
    .slice(0, 4)
    .map((url) => ({
      type: "input_image",
      image_url: url,
      detail: "low",
    }));

  const response = await fetch(
    "https://api.openai.com/v1/responses",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.openaiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        model: "gpt-5-mini",
        reasoning: {
          effort: "minimal",
        },
        input: [
          {
            role: "system",
            content: [
              {
                type: "input_text",
                text:
                  "You are a visual safety classifier. Detect only clearly visible prohibited extremist, terrorist, genocidal, racist, or hate-group symbols and insignia. Consider context. Historical, educational, journalistic, critical, museum, documentary, anti-extremist, or satirical use must not be treated as supportive. Do not infer ideology from ordinary flags, uniforms, religious symbols, tattoos, text, colors, or gestures unless the prohibited symbol itself is clearly visible. Return JSON only.",
              },
            ],
          },
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text:
                  'Classify the supplied image(s). Return exactly: {"matched":boolean,"category":"none|extremist_symbol|hate_symbol|terrorist_symbol|prohibited_symbol","confidence":number,"symbols":string[],"context":"none|supportive|neutral|historical|educational|critical|satirical|unclear","reason_codes":string[]}. Set matched=true only when a prohibited symbol is clearly visible and the context is supportive, neutral display, or unclear. Use confidence from 0 to 1.',
              },
              ...imageParts,
            ],
          },
        ],
        max_output_tokens: 350,
      }),
    },
  );

  const raw = record(await response.json().catch(() => null));
  const latency = Date.now() - started;

  if (!response.ok) {
    return {
      signal: empty,
      raw,
      latency,
      error: "symbol_classifier_provider_error",
    };
  }

  const parsed = parseImageSymbolSignal(
    safeJsonParse(getResponseOutputText(raw)),
  );

  if (!parsed) {
    return {
      signal: empty,
      raw,
      latency,
      error: "symbol_classifier_invalid_json",
    };
  }

  return {
    signal: parsed,
    raw,
    latency,
    error: null,
  };
}
