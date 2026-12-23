"use client";

import { CopilotKitProvider } from "@copilotkit/react-core/v2";
import { useEffect, type ReactNode } from "react";
import { onErased } from "@/lib/api.ts";

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => onErased(() => window.location.assign("/")), []);
  return (
    <CopilotKitProvider runtimeUrl="/api/copilotkit" enableInspector={false}>
      {children}
    </CopilotKitProvider>
  );
}
