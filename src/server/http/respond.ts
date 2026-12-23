import { ZodError } from "zod";
import { SetupError } from "../agent/run.ts";
import { BusyError } from "../discovery/engine.ts";
import { BrowserError } from "../discovery/session.ts";
import { KeyError } from "../llm/providers.ts";
import { ProductError } from "../products/index.ts";

/** Wraps a handler so expected problems read well and the rest stay private. */
export function handle<A extends unknown[]>(work: (...args: A) => Promise<unknown> | unknown) {
  return async (...args: A): Promise<Response> => {
    try {
      const result = await work(...args);
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (error) {
      if (error instanceof ZodError) return fail(400, error.issues[0]?.message ?? "Check the fields.");
      if (error instanceof NotFound) return fail(404, error.message);
      if (error instanceof BusyError) return fail(409, error.message);
      if (error instanceof KeyError || error instanceof SetupError || error instanceof BrowserError || error instanceof ProductError) {
        return fail(400, error.message);
      }
      // The message only: error objects from HTTP clients can carry headers.
      console.error("[api]", error instanceof Error ? `${error.name}: ${error.message}` : "Unknown error");
      return fail(500, "Something went wrong on our side. Try again.");
    }
  };
}

export class NotFound extends Error {}
const fail = (status: number, error: string) => Response.json({ error }, { status });
