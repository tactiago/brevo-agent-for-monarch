"use client";

import { CopilotKitProvider } from "@copilotkit/react-core/v2";
import { useEffect, type ReactNode } from "react";
import { CHAT_DESIGN_SKILL } from "@/components/chat/design-skill.ts";
import { onErased } from "@/lib/api.ts";

const OPEN_GENERATIVE_UI = { designSkill: CHAT_DESIGN_SKILL };

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => onErased(() => window.location.assign("/")), []);
  return (
    <CopilotKitProvider runtimeUrl="/api/copilotkit" enableInspector={false} openGenerativeUI={OPEN_GENERATIVE_UI}>
      {children}
    </CopilotKitProvider>
  );
}
