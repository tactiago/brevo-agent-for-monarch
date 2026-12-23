import type { Metadata } from "next";
import { Architecture } from "@/components/architecture/Architecture.tsx";

export const metadata: Metadata = { title: "Architecture" };
export default function ArchitecturePage() {
  return <Architecture />;
}
