import { stopAgents } from "./agent/run.ts";
import { seedCatalog } from "./catalog/store.ts";
import { wipeData } from "./db.ts";
import { discardDiscovery } from "./discovery/engine.ts";
import { discardSignIn } from "./discovery/sign-in.ts";

/**
 * Back to the first start: no keys, sign-in, chats, runs or found actions.
 * Running work stops first, so nothing is written after the wipe.
 */
export async function eraseEverything(): Promise<void> {
  stopAgents();
  await Promise.all([discardDiscovery(), discardSignIn()]);
  wipeData();
  // The catalog in the repository is part of the app, not of the person's data.
  seedCatalog();
}
