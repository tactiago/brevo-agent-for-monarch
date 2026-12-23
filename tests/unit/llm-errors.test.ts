import { expect, it } from "vitest";
import { isSpendLimit } from "../../src/lib/llm-errors.ts";

it("tells a spend limit from other provider errors", () => {
  for (const text of ["api_key_spend_limit_exceeded", "You have reached your specified workspace API usage limits.", "Monthly spend limit reached"]) expect(isSpendLimit(text)).toBe(true);
  for (const text of ["Rate limit reached for requests", "Your account was suspended", "Overloaded"]) expect(isSpendLimit(text)).toBe(false);
});
