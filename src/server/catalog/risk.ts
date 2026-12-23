import type { CatalogAction, Risk } from "./schema.ts";

const SENDS =
  /\bsend(s|ing|now|test|report)?\b|\binvit(e|ation)|\bresend|\bpublish|\bphone call|double opt|\bdoi\b|broadcast/i;
const DESTRUCTIVE =
  /\b(delet|remov|revok|unlink|dissociat|cancel|eras|purg|archiv|deactivat|clear|reset)/i;
const BILLING =
  /\b(billing|payment|purchas|subscri(be|ption) plan|upgrade|checkout|invoice|buy|credits?|plan)\b/i;

const ACCESS =
  /\b(permissions?|roles?|sso|api key|sub ?account key|webhooks?|sub accounts?|tokens?|passwords?|2fa|authorized ip)\b/i;

/** Splits camelCase, kebab-case and paths so the word patterns can match. */
function words(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[/_{}-]+/g, " ");
}

/**
 * Conservative by design: when a write is ambiguous it lands in the riskier
 * bucket, which costs one confirmation click instead of a real side effect.
 */
export function classifyRisk(input: {
  method: string;
  path: string;
  title: string;
}): Risk {
  if (input.method === "GET") return "read";
  const text = words(`${input.path} ${input.title}`);
  if (input.method === "DELETE" || DESTRUCTIVE.test(text)) return "destructive";
  if (SENDS.test(text) || /\bstatus\b/i.test(words(input.path))) return "sends";
  // A new sender gets a verification email right away.
  if (input.method === "POST" && /\/senders\/?$/i.test(input.path)) return "sends";
  if (/^\/(smtp\/email|transactionalSMS|whatsapp)\b/i.test(input.path))
    return "sends";
  if (BILLING.test(text)) return "billing";
  if (ACCESS.test(text)) return "access";
  return "write";
}

const TRIGGER_FIELDS = /^(scheduledAt|sendAt|sendNow|send_now|scheduled_at)$/;

function hasTrigger(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasTrigger);
  if (value && typeof value === "object") {
    return Object.entries(value).some(
      ([key, inner]) =>
        (TRIGGER_FIELDS.test(key) && inner !== null && inner !== false) ||
        hasTrigger(inner),
    );
  }
  return false;
}

/** The input can make a harmless write risky, e.g. a campaign with a send date. */
export function confirmationReason(
  action: Pick<CatalogAction, "risk">,
  input: unknown,
): string | null {
  switch (action.risk) {
    case "destructive":
      return "This removes or disables data.";
    case "sends":
      return "This can send messages or change what gets sent.";
    case "billing":
      return "This can change billing or spend credits.";
    case "access":
      return "This changes who or what can access the account.";
    default:
      return action.risk !== "read" && hasTrigger(input)
        ? "This input schedules a send."
        : null;
  }
}
