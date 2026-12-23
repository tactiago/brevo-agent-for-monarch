/** A spend limit also arrives as 400 or 429, but waiting a minute won't help. */
export const isSpendLimit = (text: string) => /(\b|_)spend|\busage limits?\b/i.test(text);
export const SPEND_LIMIT_MESSAGE =
  "Your language model key reached its spend limit. Raise the limit with the provider, or replace the key in Vault.";
