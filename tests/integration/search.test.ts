import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { CASES } from "../../evals/cases.ts";

process.env.BREVO_AGENT_DATA_DIR = mkdtempSync(join(tmpdir(), "brevo-search-"));
const { searchActions } = await import("../../src/server/catalog/store.ts");

it("finds the needed action from a person's raw words", () => {
  const needed = CASES.flatMap((c) => c.expect.map((group) => ({ ask: c.ask, group })));
  const missed = needed.filter(({ ask, group }) => !searchActions(ask, { limit: 8 }).some((a) => group.includes(a.id)));
  // The agent rewrites the request first, so this is a lower bound. Known
  // misses: an implied step, another language and "plan" versus "account".
  expect(missed.map((m) => m.group[0]).sort()).toEqual(["account.get_account", "contacts.get_lists", "contacts.update_list"]);
});
