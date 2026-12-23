/** Runs discovery from the terminal with the keys and session saved in Vault. */
import { parseArgs } from "node:util";
import { startDiscovery } from "../src/server/discovery/engine.ts";
import { getRun, runEvents } from "../src/server/discovery/runs.ts";
import { currentProduct } from "../src/server/products/index.ts";

const { values } = parseArgs({ options: { screens: { type: "string" }, tokens: { type: "string" }, background: { type: "boolean", default: false } } });
const run = startDiscovery(currentProduct(), {
  headless: values.background,
  limits: { ...(values.screens ? { maxScreens: Number(values.screens) } : {}), ...(values.tokens ? { maxTokens: Number(values.tokens) } : {}) },
});
process.on("SIGINT", () => run.controller.abort());
let seen = 0;
for (;;) {
  const { status } = getRun(run.id)!;
  for (const event of runEvents(run.id, seen)) {
    console.log(`${event.kind.padEnd(8)} ${event.message}`);
    seen = event.seq;
  }
  if (status !== "running") break;
  await new Promise((done) => setTimeout(done, 500));
}
console.log(getRun(run.id));
process.exit(0);
