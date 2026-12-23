/**
 * Replays catalog actions with a fresh agent each and marks what passed.
 *   pnpm replay --visibility private --limit 20 --max-tokens 500000
 *   pnpm replay --only lists.create_list
 *   pnpm replay --clean   also tests deletes, only on items it created
 * Skips what already passed (use --again). Never sends, buys or changes
 * access: those stay "untested" here.
 */
import { parseArgs } from "node:util";
import { listActions } from "../src/server/catalog/store.ts";
import { currentProduct } from "../src/server/products/index.ts";
import { ReplaySession, replayOrder } from "../src/server/replay/replay.ts";

const { values } = parseArgs({
  options: {
    visibility: { type: "string" }, only: { type: "string", multiple: true }, limit: { type: "string", default: "400" },
    "max-tokens": { type: "string", default: "2000000" }, again: { type: "boolean", default: false }, clean: { type: "boolean", default: false },
  },
});
const product = currentProduct();
const all = listActions(product.id);
const queue = replayOrder(all, values.clean)
  .filter((a) => !values.visibility || a.visibility === values.visibility)
  .filter((a) => (values.only ? values.only.includes(a.id) : values.again || a.replay.status !== "passed"))
  .slice(0, Number(values.limit));

const session = new ReplaySession(product, { clean: values.clean });
console.log(`${queue.length} actions to replay. Test items are named ${session.marker}.`);
const tally = { passed: 0, failed: 0, untested: 0 };
let tokens = 0;
for (const [index, action] of queue.entries()) {
  const record = await session.replay(action);
  tally[record.status]++;
  tokens += record.tokens;
  console.log(`${index + 1}/${queue.length} ${record.status.padEnd(8)} ${action.id}  ${record.note}`);
  if (tokens > Number(values["max-tokens"])) {
    console.log("Stopped at the token limit.");
    break;
  }
  await new Promise((done) => setTimeout(done, 500));
}
console.log({ ...tally, tokens });
if (values.clean) await session.cleanUp();
if (session.testItems.length) console.log("Test items left in the account:", session.testItems);
