import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Connect } from "@/components/connect/Connect.tsx";
import { isSetUp } from "@/server/products/index.ts";

export const metadata: Metadata = { title: "Vault" };
export const dynamic = "force-dynamic";

export default function ConnectPage() {
  if (!isSetUp()) redirect("/start");
  return <Connect />;
}
