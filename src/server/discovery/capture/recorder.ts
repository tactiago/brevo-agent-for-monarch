import type { BrowserContext, Request, Route } from "playwright";
import type { DiscoveryGuard } from "../explorer/guard.ts";

/** Raw exchange. Lives in memory during a run; never logged, sent or saved. */
export type Exchange = {
  at: string;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  status: number | null;
  responseType: string;
  responseBody: unknown;
  blocked: string | null;
  /** What the explorer was doing, for naming the action later. */
  screen: string;
  trigger: string | null;
};

const MAX_BODY = 2_000_000;

export class Recorder {
  readonly exchanges: Exchange[] = [];
  screen = "";
  trigger: string | null = null;
  onBlocked: (message: string) => void = () => undefined;
  private pending = new Set<Promise<void>>();
  private readonly guard: DiscoveryGuard;

  constructor(guard: DiscoveryGuard) {
    this.guard = guard;
  }

  async attach(context: BrowserContext): Promise<void> {
    await context.route("**/*", (route) => this.intercept(route));
    context.on("requestfinished", (request) => {
      const job = this.record(request).catch(() => undefined);
      this.pending.add(job);
      void job.finally(() => this.pending.delete(job));
    });
  }

  async settle(): Promise<void> {
    await Promise.all([...this.pending]);
  }

  private async intercept(route: Route): Promise<void> {
    const request = route.request();
    if (!/^https?:/.test(request.url())) return route.continue();
    const target = { method: request.method(), url: request.url(), body: request.postData() };
    const verdict = this.guard.check(target);
    if (verdict.allow) return route.continue();
    if (verdict.record) {
      this.exchanges.push({
        at: new Date().toISOString(),
        method: target.method,
        url: target.url,
        requestHeaders: request.headers(),
        requestBody: target.body,
        status: null,
        responseType: "",
        responseBody: null,
        blocked: verdict.reason,
        screen: this.screen,
        trigger: this.trigger,
      });
      this.onBlocked(`Blocked ${target.method} ${new URL(target.url).pathname}: ${verdict.reason}`);
    }
    return route.abort("blockedbyclient");
  }

  private async record(request: Request): Promise<void> {
    if (!["xhr", "fetch"].includes(request.resourceType())) return;
    // Read before awaiting: by the time the body arrives the screen may differ.
    const { screen, trigger } = this;
    const target = { method: request.method(), url: request.url(), body: request.postData() };
    if (!this.guard.check(target).record) return;
    if (/"?(password|otp|passwd)"?\s*[:=]/i.test(target.body ?? "")) return;
    const response = await request.response();
    if (!response) return;
    const responseType = response.headers()["content-type"] ?? "";
    if (request.method() === "GET" && !responseType.includes("json")) return;
    const text = await response.text().catch(() => "");
    let responseBody: unknown = null;
    if (text && text.length < MAX_BODY) {
      try {
        responseBody = JSON.parse(text);
      } catch {
        responseBody = null;
      }
    }
    this.guard.learn(target, response.status(), responseBody);
    this.exchanges.push({
      at: new Date().toISOString(),
      method: target.method,
      url: target.url,
      requestHeaders: await request.allHeaders(),
      requestBody: target.body,
      status: response.status(),
      responseType,
      responseBody,
      blocked: null,
      screen,
      trigger,
    });
  }
}
