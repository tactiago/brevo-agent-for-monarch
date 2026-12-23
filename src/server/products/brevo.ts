import type { ProductProfile } from "./types.ts";

export const brevo: ProductProfile = {
  id: "brevo",
  name: "Brevo",
  hosts: /(^|\.)(brevo|sendinblue)\.com$/,
  appUrl: "https://app.brevo.com/",
  loginUrl: "https://login.brevo.com/",
  openApiUrl: "https://api.brevo.com/v3/swagger_definition_v3.yml",
  apiKey: {
    header: "api-key",
    host: "api.brevo.com",
    pattern: /^xkeysib-/,
    completePattern: /^xkeysib-[a-f0-9]{64}-[A-Za-z0-9]{16}$/,
    checkUrl: "https://api.brevo.com/v3/account",
    helpUrl: "https://app.brevo.com/settings/keys/api",
    help: "In Brevo, create the key under API Keys & MCP, choose Full access and the 7-day expiry. It starts with xkeysib-. An SMTP or MCP key will not work.",
    label: "Brevo API key (v3)",
  },
  /** Telemetry and sign-in hosts: noise at best, credentials at worst. */
  ignoredHosts: /^(fsrelay|dt|login|auth|account-app|sibautomation|in-automate|tracking)\./,
  helpCenterApi: "https://help.brevo.com/api/v2/help_center/en-us/articles.json",
};
