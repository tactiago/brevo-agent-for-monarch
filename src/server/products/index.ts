import { getSetting, setSetting } from "../db.ts";
import { deleteSecret, secretStatus } from "../vault/vault.ts";
import { brevo } from "./brevo.ts";
import type { ProductProfile } from "./types.ts";

export class ProductError extends Error {}

const known = [brevo];

/** Suffixes where the registrable domain has three labels, e.g. shop.co.uk. */
const TWO_PART_SUFFIX = /\.(co|com|org|net|gov|edu|ac)\.[a-z]{2}$/;

export function parseProductUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    throw new ProductError("Enter a web address, for example brevo.com.");
  }
  const host = url.hostname;
  // Keeps the browser away from the reviewer's own network.
  if (!host.includes(".") || /^[\d.]+$|:|\.(local|internal|localhost|lan|home|test)$/.test(host)) {
    throw new ProductError("Enter the public web address of a product, for example brevo.com.");
  }
  return new URL(`https://${host}${url.pathname}`);
}

/** Known products get a tuned profile; any other gets safe defaults. */
export function profileFor(url: URL): ProductProfile {
  const match = known.find((p) => p.hosts.test(url.hostname));
  if (match) return match;
  const labels = url.hostname.split(".");
  const domain = labels.slice(TWO_PART_SUFFIX.test(url.hostname) ? -3 : -2).join(".");
  const name = domain.split(".")[0]!;
  return {
    id: domain.replace(/[^a-z0-9]+/g, "_"),
    name: name.charAt(0).toUpperCase() + name.slice(1),
    hosts: new RegExp(`(^|\\.)${domain.replace(/\./g, "\\.")}$`),
    appUrl: url.href,
    loginUrl: url.href,
    openApiUrl: null,
    apiKey: null,
    ignoredHosts: /^(login|auth|accounts?|sso|telemetry|analytics|tracking|stats|sentry)\./,
    helpCenterApi: null,
  };
}

const DEFAULT_URL = "https://brevo.com/";

export const currentProduct = (): ProductProfile => profileFor(new URL(getSetting("product_url") ?? DEFAULT_URL));

/** The address as the person knows it, and whether they have confirmed it. */
export function productAddress(): { address: string; chosen: boolean } {
  const chosen = getSetting("product_url");
  const url = new URL(chosen ?? DEFAULT_URL);
  return { address: url.hostname + url.pathname.replace(/\/$/, ""), chosen: chosen !== null };
}

/** The keys the app cannot work without. Signing in is optional. */
export const isSetUp = (): boolean => secretStatus("llm").saved && (!currentProduct().apiKey || secretStatus("product_api_key").saved);

export function selectProduct(url: URL): ProductProfile {
  const previous = currentProduct();
  const next = profileFor(url);
  // Credentials must never be offered to a different product.
  if (previous.id !== next.id) {
    deleteSecret("product_api_key");
    deleteSecret("product_session");
  }
  setSetting("product_url", url.href);
  return next;
}
