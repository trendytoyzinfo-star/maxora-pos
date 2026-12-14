import { z } from "zod";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./auth";

// --- Login PIN (quick sign-in on a shared terminal) ---------------------------

/** Too easy to guess: 0000, 1234, 4321, 1212, 123123 ... (a PIN is only 6 to 8 digits, so the obvious ones go first). */
export function isWeakPin(pin: string): boolean {
  if (!/^\d+$/.test(pin) || pin.length < 2) return true;
  if (/^(\d)\1+$/.test(pin)) return true; // 1111
  const d = [...pin].map(Number);
  const step = d[1] - d[0];
  if ((step === 1 || step === -1) && d.every((x, i) => i === 0 || x - d[i - 1] === step)) return true; // 1234, 8765
  for (let size = 1; size <= pin.length / 2; size++) {
    if (pin.length % size === 0 && pin.slice(0, size).repeat(pin.length / size) === pin) return true; // 1212, 123123
  }
  return false;
}

export const pinSchema = z
  .string()
  .regex(/^\d{6,8}$/, "PIN must be 6 to 8 digits")
  .refine((p) => !isWeakPin(p), "Choose a PIN that is harder to guess (not 1234, 1111, 1212 ...)");

/** pin = null removes the PIN. Changing your own PIN also needs your password. */
export const setPinSchema = z.object({
  pin: pinSchema.nullable(),
  currentPassword: z.string().max(200).optional(),
});
export type SetPinDto = z.infer<typeof setPinSchema>;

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
  pin: pinSchema.optional(),
  // The password above is one the owner chose: ask the person to pick their own at first sign-in.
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
  // Only used together with `password`: true = they must choose a new one at next sign-in.
  mustChangePassword: z.boolean().optional(),
  departmentId: z.string().min(1).nullable().optional(),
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
