import { brevo } from "./brevo.ts";
import type { ProductProfile } from "./types.ts";

const products: ProductProfile[] = [brevo];

/** The product this workspace is connected to. */
export const currentProduct = (): ProductProfile => products[0]!;
