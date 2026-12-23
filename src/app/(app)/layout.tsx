import type { ReactNode } from "react";
import { Shell } from "@/components/shell/Shell.tsx";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>;
}
