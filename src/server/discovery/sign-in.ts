import type { ProductProfile } from "../products/types.ts";
import { BrowserError, connectSession } from "./session.ts";

type SignIn = { status: "waiting" | "failed" | "done"; error: string | null; controller: AbortController };
const store = globalThis as unknown as { __signIn?: SignIn };

/** The window can stay open for minutes, so this runs outside the request. */
export function startSignIn(product: ProductProfile): void {
  if (store.__signIn?.status === "waiting") return;
  const current: SignIn = { status: "waiting", error: null, controller: new AbortController() };
  store.__signIn = current;
  connectSession(product, { signal: current.controller.signal })
    .then(() => { current.status = "done"; })
    .catch((error: Error) => {
      current.status = "failed";
      current.error = error instanceof BrowserError ? error.message : "The sign-in window failed. Try again.";
    });
}

export const cancelSignIn = () => store.__signIn?.controller.abort();
export const signInState = () => ({
  status: store.__signIn?.status ?? "idle",
  error: store.__signIn?.error ?? null,
});
