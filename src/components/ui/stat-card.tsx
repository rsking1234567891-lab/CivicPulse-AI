import * as React from "react";
import { cn } from "@/utils";
import { Card, CardContent } from "./card";

export interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ReactNode;
  accent?: "navy" | "cyan" | "neutral";
  className?: string;
}

const ACCENT_ICON_STYLES = {
  navy: "bg-navy-100 text-navy-900",
  cyan: "bg-cyan-50 text-cyan-700",
  neutral: "bg-grey-100 text-grey-700",
} as const;

export function StatCard({
  title,
  value,
  subtitle,
  icon,
  accent = "navy",
  className,
}: StatCardProps) {
  return (
    <Card className={cn("transition-shadow hover:shadow-sm", className)}>
      <CardContent className="flex items-start justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-grey-500">
            {title}
          </p>
          <p className="text-2xl font-bold tabular-nums text-navy-900">
            {value}
          </p>
          {subtitle ? (
            <p className="text-xs text-grey-500">{subtitle}</p>
          ) : null}
        </div>
        {icon ? (
          <div
            aria-hidden="true"
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
              ACCENT_ICON_STYLES[accent]
            )}
          >
            {icon}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
