/** Starts the built app on its own port with an empty, temporary data folder. */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });

export async function startApp(anthropicUrl: string, dataDir = mkdtempSync(join(tmpdir(), "brevo-agent-"))) {
  const port = await freePort();
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    env: { ...process.env, NODE_ENV: "production", BREVO_AGENT_DATA_DIR: dataDir, BREVO_AGENT_TEST_ANTHROPIC_URL: anthropicUrl, COPILOTKIT_TELEMETRY_DISABLED: "true", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (chunk) => (log += chunk));
  child.stderr.on("data", (chunk) => (log += chunk));
  const url = `http://127.0.0.1:${port}`;
  for (let tries = 0; ; tries++) {
    if (await fetch(`${url}/api/state`).then((r) => r.ok, () => false)) break;
    if (tries > 100 || child.exitCode !== null) throw new Error(`The app did not start:\n${log}`);
    await new Promise((done) => setTimeout(done, 150));
  }
  return {
    url, dataDir, log: () => log,
    close: () => { child.kill(); rmSync(dataDir, { recursive: true, force: true }); },
  };
}
