import type { ProductProfile } from "../products/types.ts";
import { BrowserError, connectSession } from "./session.ts";

type SignIn = {
  status: "waiting" | "checking" | "failed" | "done";
  error: string | null;
  /** Called when the person says they are done. */
  done: () => void;
  canceled: AbortController;
  ended: Promise<void>;
};
const store = globalThis as unknown as { __signIn?: SignIn };
const TIMEOUT_MS = 15 * 60_000;

/** The window can stay open for minutes, so this runs outside the request. */
export function startSignIn(product: ProductProfile): void {
  if (store.__signIn?.status === "waiting" || store.__signIn?.status === "checking") return;
  const current: SignIn = { status: "waiting", error: null, done: () => undefined, canceled: new AbortController(), ended: Promise.resolve() };
  store.__signIn = current;
  const timer = setTimeout(() => current.canceled.abort(), TIMEOUT_MS);
  current.ended = connectSession(product, {
    done: () => new Promise<void>((resolve) => { current.done = resolve; }),
    canceled: current.canceled.signal,
    onStatus: (status, note) => { current.status = status; current.error = note; },
  })
    .then(() => { current.status = "done"; current.error = null; })
    .catch((error: Error) => {
      current.status = "failed";
      current.error = error instanceof BrowserError ? error.message : "The sign-in window failed. Try again.";
    })
    .finally(() => clearTimeout(timer));
}

/** The person says they are signed in; the check that follows confirms it. */
export const finishSignIn = () => store.__signIn?.done();
export const cancelSignIn = () => store.__signIn?.canceled.abort();
/** Cancels, waits until the window is gone and forgets it was ever open. */
export async function discardSignIn(): Promise<void> {
  const current = store.__signIn;
  current?.canceled.abort();
  await current?.ended;
  store.__signIn = undefined;
}
export const signInState = () => ({
  status: store.__signIn?.status ?? "idle",
  error: store.__signIn?.error ?? null,
});
