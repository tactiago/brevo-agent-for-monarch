import type { Metadata } from "next";
import { Suspense } from "react";
import { Setup } from "@/components/connect/Setup.tsx";

export const metadata: Metadata = { title: "Set up" };

export default function StartPage() {
  return <Suspense><Setup /></Suspense>;
}
