import { z } from "zod";
import { PLATFORM_ROLES } from "./platform-auth";

// Super Admin "Team": the people who work on the platform. The server checks everything again.

export const platformTeamCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  role: z.enum(PLATFORM_ROLES),
});
export type PlatformTeamCreateDto = z.infer<typeof platformTeamCreateSchema>;

export const platformTeamRoleSchema = z.object({ role: z.enum(PLATFORM_ROLES) });
export type PlatformTeamRoleDto = z.infer<typeof platformTeamRoleSchema>;

export const PLATFORM_TEAM_STATUSES = ["ACTIVE", "SUSPENDED", "LOCKED"] as const;
export type PlatformTeamStatus = (typeof PLATFORM_TEAM_STATUSES)[number];

export const platformTeamUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(PLATFORM_ROLES),
  status: z.string(),
  twoFactorEnabled: z.boolean(),
  mustChangePassword: z.boolean(),
  lockedUntil: z.string().nullable(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PlatformTeamUser = z.infer<typeof platformTeamUserSchema>;
