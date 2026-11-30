import { z } from "zod";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const RESTAURANT_STATUSES = ["TRIAL", "ACTIVE", "SUSPENDED", "DELETED"] as const;
export type RestaurantStatus = (typeof RESTAURANT_STATUSES)[number];

// ---------------------------------------------------------------------------
// Platform restaurant DTOs
// ---------------------------------------------------------------------------

export const platformCreateRestaurantSchema = z.object({
  restaurantName: z.string().trim().min(2).max(120),
  branchName: z.string().trim().min(1).max(120).default("Main Branch"),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().email(),
  ownerPhone: z.string().trim().max(20).optional(),
  city: z.string().trim().max(80).optional(),
});
export type PlatformCreateRestaurantDto = z.infer<typeof platformCreateRestaurantSchema>;

export const platformUpdateRestaurantSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  notes: z.string().max(2000).optional(),
  city: z.string().trim().max(80).optional(),
  gstin: z.string().trim().max(20).optional(),
});
export type PlatformUpdateRestaurantDto = z.infer<typeof platformUpdateRestaurantSchema>;

export const platformSuspendRestaurantSchema = z.object({
  reason: z.string().trim().min(5, "Reason is required (min 5 chars)").max(500),
});
export type PlatformSuspendRestaurantDto = z.infer<typeof platformSuspendRestaurantSchema>;

// ---------------------------------------------------------------------------
// Platform restaurant row (list + detail)
// ---------------------------------------------------------------------------

export const platformRestaurantRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(RESTAURANT_STATUSES),
  city: z.string().nullable(),
  gstin: z.string().nullable(),
  notes: z.string().nullable(),
  planId: z.string().nullable(),
  branchCount: z.number(),
  staffCount: z.number(),
  suspendedAt: z.string().nullable(),
  suspendReason: z.string().nullable(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
  owner: z
    .object({
      id: z.string(),
      name: z.string(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
    })
    .nullable(),
  lastActivityAt: z.string().nullable(),
});
export type PlatformRestaurantRow = z.infer<typeof platformRestaurantRowSchema>;

export const platformRestaurantListSchema = z.object({
  data: z.array(platformRestaurantRowSchema),
  total: z.number(),
});
export type PlatformRestaurantList = z.infer<typeof platformRestaurantListSchema>;
