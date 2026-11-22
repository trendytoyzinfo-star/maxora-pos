import React from "react";
import type { LucideIcon } from "lucide-react";

interface PlatformPagePlaceholderProps {
  title: string;
  icon: React.ReactElement<React.ComponentProps<LucideIcon>>;
}

export function PlatformPagePlaceholder({
  title,
  icon,
}: PlatformPagePlaceholderProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "60vh",
        gap: 16,
        textAlign: "center",
      }}
    >
      <div
        style={{
          color: "var(--plt-gold)",
          opacity: 0.8,
        }}
      >
        {React.cloneElement(icon, { size: 56, strokeWidth: 1.2 } as Partial<React.ComponentProps<LucideIcon>>)}
      </div>
      <h1
        style={{
          fontSize: 24,
          fontWeight: 700,
          color: "var(--plt-text)",
          margin: 0,
        }}
      >
        {title}
      </h1>
      <p
        style={{
          fontSize: 14,
          color: "var(--plt-muted)",
          margin: 0,
        }}
      >
        Coming soon
      </p>
    </div>
  );
}
