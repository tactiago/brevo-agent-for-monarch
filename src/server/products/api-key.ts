import { KeyError } from "../llm/providers.ts";
import { saveSecret } from "../vault/vault.ts";
import type { ProductProfile } from "./types.ts";

/** Checks the key with a harmless read before it is stored. */
export async function connectApiKey(product: ProductProfile, key: string): Promise<void> {
  const config = product.apiKey;
  if (!config) throw new KeyError(`${product.name} has no API key option.`);
  if (/^xsmtpsib-/.test(key)) throw new KeyError("That is a Brevo SMTP key. Create an API key (v3) instead.");
  if (!config.pattern.test(key)) throw new KeyError(`This does not look like a ${config.label}.`);
  let response: Response;
  try {
    response = await fetch(config.checkUrl, {
      headers: { [config.header]: key, accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new KeyError(`We couldn't reach ${product.name}. Check your connection.`);
  }
  if (response.status === 401) {
    const { message = "" } = (await response.json().catch(() => ({}))) as { message?: string };
    throw new KeyError(
      /ip/i.test(message)
        ? `${product.name} blocked this computer's IP address. Allow it in Security, Authorized IPs, then try again.`
        : `${product.name} rejected this key. Check it and paste it again.`,
    );
  }
  if (!response.ok) throw new KeyError(`${product.name} answered ${response.status}. Try again in a minute.`);
  const account = (await response.json()) as { companyName?: string };
  saveSecret("product_api_key", key, { account: account.companyName ?? null });
}
