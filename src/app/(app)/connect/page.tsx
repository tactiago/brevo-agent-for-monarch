import type { Metadata } from "next";
import { Connect } from "@/components/connect/Connect.tsx";

export const metadata: Metadata = { title: "Vault" };
export default function ConnectPage() {
  return <Connect />;
}
