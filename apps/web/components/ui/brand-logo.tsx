/**
 * BrandLogo — single source-of-truth for all Maxora logo usage.
 *
 * variant="full"  → brand-lockup-transparent.png (tile + "MAXORA" + gold tagline)
 *                   Transparent background — works on any surface color.
 * variant="tile"  → brand-tile.png (square icon mark only)
 *                   For collapsed sidebars, favicons, loading screens.
 *
 * Both images live in /public and are the same files in dark + light modes.
 * Never import brand-lockup.png, maxora-logo-full.png or maxora-logo-full-light.png.
 */

import Image from "next/image";

interface BrandLogoProps {
  variant: "full" | "tile";
  /** Width in px. For "full" defaults to 170; for "tile" defaults to 36. */
  width?: number;
  /** Height in px. For "full" computed automatically (height = width * 156/320).
   *  For "tile" defaults to same as width. */
  height?: number;
  className?: string;
  priority?: boolean;
  alt?: string;
}

export function BrandLogo({
  variant,
  width,
  height,
  className,
  priority,
  alt,
}: BrandLogoProps) {
  if (variant === "tile") {
    const w = width ?? 36;
    const h = height ?? w;
    return (
      <Image
        src="/brand-tile.png"
        alt={alt ?? "Maxora"}
        width={w}
        height={h}
        className={className}
        priority={priority}
        style={{ borderRadius: Math.round(w * 0.2), objectFit: "contain", flexShrink: 0 }}
      />
    );
  }

  // variant === "full" — the transparent lockup
  const w = width ?? 170;
  // Native dimensions of brand-lockup-transparent.png: 320 × 156
  const h = height ?? Math.round(w * (156 / 320));
  return (
    <Image
      src="/brand-lockup-transparent.png"
      alt={alt ?? "Maxora"}
      width={w}
      height={h}
      className={className}
      priority={priority}
      style={{ objectFit: "contain", objectPosition: "left", flexShrink: 0 }}
    />
  );
}
