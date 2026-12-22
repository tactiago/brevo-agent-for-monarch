import { z } from "zod";
import { handle } from "@/server/http/respond.ts";
import { detectAuthMethods } from "@/server/products/auth-methods.ts";
import { parseProductUrl, ProductError, selectProduct } from "@/server/products/index.ts";

export const POST = handle(async (request: Request) => {
  const { url } = z.object({ url: z.string().min(1, "Enter a web address, for example brevo.com.") }).parse(await request.json());
  const product = selectProduct(parseProductUrl(url));
  try {
    return { product: { id: product.id, name: product.name }, methods: await detectAuthMethods(product) };
  } catch (error) {
    if ((error as Error).name === "BrowserError") throw error;
    throw new ProductError("We couldn't open this address. Check it and try again.");
  }
});
