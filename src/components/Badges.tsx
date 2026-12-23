import { Check, CircleDashed, Globe, Lock, TriangleAlert } from "lucide-react";
import type { ActionSummary } from "@/lib/api.ts";

export function VisibilityBadge({ value }: { value: ActionSummary["visibility"] }) {
  if (value === "public") return <span className="badge"><Globe aria-hidden />Public</span>;
  if (value === "private") return <span className="badge badge-accent"><Lock aria-hidden />Private</span>;
  return <span className="badge badge-info"><Globe aria-hidden />Public & private</span>;
}

const RISK: Partial<Record<ActionSummary["risk"], [string, string]>> = {
  sends: ["Sends messages", "badge-warn"],
  billing: ["Affects billing", "badge-warn"],
  access: ["Changes access", "badge-warn"],
  destructive: ["Deletes or disables", "badge-danger"],
};

export function RiskBadge({ value }: { value: ActionSummary["risk"] }) {
  const risk = RISK[value];
  return risk ? <span className={`badge ${risk[1]}`}><TriangleAlert aria-hidden />{risk[0]}</span> : null;
}

export function ReplayBadge({ value }: { value: ActionSummary["replay"] }) {
  if (value === "passed") return <span className="badge badge-accent"><Check aria-hidden />Verified by an agent</span>;
  if (value === "failed") return <span className="badge badge-danger"><TriangleAlert aria-hidden />Failed the last test</span>;
  return <span className="badge"><CircleDashed aria-hidden />Not tested yet</span>;
}
