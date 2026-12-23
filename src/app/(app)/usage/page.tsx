import type { Metadata } from "next";
import { Usage } from "@/components/usage/Usage.tsx";

export const metadata: Metadata = { title: "Usage" };
export default function UsagePage() {
  return <Usage />;
}
