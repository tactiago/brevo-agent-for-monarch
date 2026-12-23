import { cancelSignIn, finishSignIn, signInState, startSignIn } from "@/server/discovery/sign-in.ts";
import { handle } from "@/server/http/respond.ts";
import { currentProduct } from "@/server/products/index.ts";

export const POST = handle(() => {
  startSignIn(currentProduct());
  return signInState();
});
export const PATCH = handle(() => finishSignIn());
export const DELETE = handle(() => cancelSignIn());
