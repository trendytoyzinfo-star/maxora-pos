import type { Metadata } from "next";
import "./platform.css";
import { PlatformShell } from "@/components/platform/platform-shell";

export const metadata: Metadata = {
  title: "Maxora Platform",
  description: "Super Admin portal",
};

export default function PlatformLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <PlatformShell>{children}</PlatformShell>;
}
