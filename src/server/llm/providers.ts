import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

export type Provider = "anthropic" | "openai" | "google";

export const PROVIDER_LABEL: Record<Provider, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
};

export class KeyError extends Error {}

/** Order matters: Anthropic keys also start with "sk-". */
export function detectProvider(key: string): Provider {
  const value = key.trim();
  if (/^xkeysib-|^xsmtpsib-/.test(value)) {
    throw new KeyError("That is a Brevo key. Paste it in the Brevo field instead.");
  }
  if (value.startsWith("sk-or-")) {
    throw new KeyError("OpenRouter keys are not supported. Use an Anthropic, OpenAI or Google key.");
  }
  if (value.startsWith("sk-ant-admin")) {
    throw new KeyError("That is an Anthropic admin key. Create a regular API key instead.");
  }
  if (value.startsWith("sk-ant-")) return "anthropic";
  if (value.startsWith("AIza") || value.startsWith("AQ.")) return "google";
  if (value.startsWith("sk-")) return "openai";
  throw new KeyError("We don't recognize this key. Use an Anthropic, OpenAI or Google key.");
}

// Explicit, so an ANTHROPIC_BASE_URL left in the shell cannot redirect the key.
// Tests point it at a local fake.
const ANTHROPIC_URL = process.env.BREVO_AGENT_TEST_ANTHROPIC_URL ?? "https://api.anthropic.com/v1";

const LIST_MODELS: Record<Provider, (key: string) => [string, Record<string, string>]> = {
  anthropic: (key) => [
    `${ANTHROPIC_URL}/models?limit=100`,
    { "x-api-key": key, "anthropic-version": "2023-06-01" },
  ],
  openai: (key) => ["https://api.openai.com/v1/models", { authorization: `Bearer ${key}` }],
  google: (key) => [
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
    { "x-goog-api-key": key },
  ],
};

type RawModel = {
  id?: string;
  name?: string;
  created?: number;
  created_at?: string;
  supportedGenerationMethods?: string[];
};

const version = (id: string) =>
  (id.match(/\d+(?:[.-]\d{1,2})?(?!\d)/)?.[0] ?? "0").replace("-", ".");

/**
 * Picks chat models from the provider's live list instead of hardcoding names,
 * so the app keeps working when models are renamed or retired.
 */
export function rankModels(provider: Provider, raw: RawModel[]): string[] {
  const usable = {
    anthropic: /^claude-/,
    openai: /^gpt-\d(?!.*(audio|realtime|image|transcribe|tts|search|instruct|codex))/,
    google: /^gemini-\d(?!.*(image|tts|live|audio|embedding|robotics|computer))/,
  }[provider];
  // Balanced tier first: capable with tools, without the top-tier price.
  const preferred = {
    anthropic: /sonnet/,
    openai: /^gpt-\d+(\.\d+)?$/,
    google: /flash(?!.*lite)/,
  }[provider];
  return raw
    .filter(
      (m) =>
        !m.supportedGenerationMethods ||
        m.supportedGenerationMethods.includes("generateContent"),
    )
    .map((m) => ({
      id: (m.id ?? m.name ?? "").replace(/^models\//, ""),
      created: m.created ?? (m.created_at ? Date.parse(m.created_at) / 1000 : 0),
    }))
    .filter((m) => usable.test(m.id))
    .sort(
      (a, b) =>
        Number(preferred.test(b.id)) - Number(preferred.test(a.id)) ||
        b.created - a.created ||
        Number(version(b.id)) - Number(version(a.id)) ||
        a.id.length - b.id.length,
    )
    .map((m) => m.id);
}

/** Verifies the key with the provider and returns the models it can use. */
export async function verifyKey(
  key: string,
): Promise<{ provider: Provider; models: string[] }> {
  const provider = detectProvider(key);
  const [url, headers] = LIST_MODELS[provider](key.trim());
  let response: Response;
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new KeyError(`We couldn't reach ${PROVIDER_LABEL[provider]}. Check your connection.`);
  }
  if ([400, 401, 403].includes(response.status)) {
    throw new KeyError(`${PROVIDER_LABEL[provider]} rejected this key. Check it and paste it again.`);
  }
  if (!response.ok) {
    throw new KeyError(`${PROVIDER_LABEL[provider]} answered ${response.status}. Try again in a minute.`);
  }
  const body = (await response.json()) as { data?: RawModel[]; models?: RawModel[] };
  const models = rankModels(provider, body.data ?? body.models ?? []);
  if (!models.length) {
    throw new KeyError(`This ${PROVIDER_LABEL[provider]} key has no chat models available.`);
  }
  return { provider, models };
}

export function createModel(provider: Provider, model: string, apiKey: string): LanguageModel {
  switch (provider) {
    case "anthropic":
      return createAnthropic({ apiKey, baseURL: ANTHROPIC_URL })(model);
    case "openai":
      return createOpenAI({ apiKey, baseURL: "https://api.openai.com/v1" })(model);
    case "google":
      return createGoogleGenerativeAI({ apiKey })(model);
  }
}
