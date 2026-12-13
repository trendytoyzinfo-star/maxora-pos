import { z } from "zod";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./auth";

export const createStaffSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `At least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH, "Password is too long"),
  roleId: z.string().min(1),
  branchIds: z.array(z.string()).min(1),
  departmentId: z.string().min(1).nullable().optional(),
  // Quick-switch PIN (4-8 digits); bcrypt-hashed server-side.
  pin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits').optional(),
  // Force a password change at next sign-in (temporary password flow).
  mustChangePassword: z.boolean().optional(),
});
export type CreateStaffDto = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  roleId: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
  branchIds: z.array(z.string()).optional(),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `At least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH, "Password is too long")
    .optional(),
  departmentId: z.string().min(1).nullable().optional(),
  // Set ya clear PIN. null = PIN remove.
  pin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits').nullable().optional(),
  mustChangePassword: z.boolean().optional(),
});
export type UpdateStaffDto = z.infer<typeof updateStaffSchema>;

// --- Departments & per-user permission overrides -----------------------------

export const departmentSchema = z.object({
  name: z.string().trim().min(1).max(60),
});
export type DepartmentDto = z.infer<typeof departmentSchema>;

export const setPermissionOverridesSchema = z.object({
  overrides: z
    .array(
      z.object({
        permissionKey: z.string().min(1).max(80),
        effect: z.enum(["GRANT", "DENY"]),
        reason: z.string().trim().max(200).optional(),
        // ISO timestamp; omitted = never expires.
        expiresAt: z.string().datetime().optional(),
      }),
    )
    .max(100),
});
export type SetPermissionOverridesDto = z.infer<typeof setPermissionOverridesSchema>;
