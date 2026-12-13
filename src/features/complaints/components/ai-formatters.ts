import type { BadgeVariant } from "@/components/ui/badge";

export function formatConfidencePercent(score: number): string {
  const bounded = Math.max(0, Math.min(1, score));
  return `${Math.round(bounded * 100)}%`;
}

export function formatSentimentLabel(score: number): {
  label: string;
  formattedScore: string;
  variant: BadgeVariant;
} {
  const bounded = Math.max(-1, Math.min(1, score));
  const formattedScore = bounded.toFixed(2);

  if (bounded <= -0.5) {
    return { label: "High Urgency / Distress", formattedScore, variant: "danger" };
  }
  if (bounded < -0.15) {
    return { label: "Concerned", formattedScore, variant: "warning" };
  }
  if (bounded <= 0.25) {
    return { label: "Neutral", formattedScore, variant: "neutral" };
  }
  return { label: "Calm / Positive", formattedScore, variant: "success" };
}
