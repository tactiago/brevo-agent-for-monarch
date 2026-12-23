import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./tokens.css";
import "./interaction.css";
import "./app.css";
import { Providers } from "./providers.tsx";

export const metadata: Metadata = {
  title: { default: "Brevo Agent", template: "%s · Brevo Agent" },
  description: "Finds what Brevo can do and lets an agent do it for you.",
};
export const viewport: Viewport = { themeColor: "#131514", colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
