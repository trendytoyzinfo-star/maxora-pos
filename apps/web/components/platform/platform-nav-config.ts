/**
 * platform-nav-config.ts
 * Defines the Super Admin sidebar navigation structure and role-based access.
 */

export type PlatformRole =
  | "SUPER_ADMIN"
  | "PLATFORM_ADMIN"
  | "ANALYST"
  | "BILLING_MANAGER"
  | "SUPPORT_AGENT";

export interface NavItem {
  label: string;
  href: string;
  icon: string; // lucide-react icon name
  roles: PlatformRole[] | null; // null = all authenticated platform users
}

export interface NavGroup {
  key: string;
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    key: "OPERATIONS",
    label: "Operations",
    items: [
      {
        label: "Dashboard",
        href: "/platform/dashboard",
        icon: "LayoutDashboard",
        roles: null,
      },
      {
        label: "Control centre",
        href: "/platform/control-centre",
        icon: "Sliders",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
      {
        label: "Support tickets",
        href: "/platform/support-tickets",
        icon: "Ticket",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
      {
        label: "Feedback",
        href: "/platform/feedback",
        icon: "MessageSquare",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
      {
        label: "Support access",
        href: "/platform/support-access",
        icon: "ShieldCheck",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
      {
        label: "Restaurants",
        href: "/platform/restaurants",
        icon: "Store",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
      {
        label: "Owners",
        href: "/platform/owners",
        icon: "Users",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
      {
        label: "Signups",
        href: "/platform/signups",
        icon: "UserPlus",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
      {
        label: "Onboarding tracker",
        href: "/platform/onboarding-tracker",
        icon: "ClipboardList",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
      {
        label: "Runbooks and drills",
        href: "/platform/runbooks",
        icon: "BookOpen",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
    ],
  },
  {
    key: "HEALTH",
    label: "Health",
    items: [
      {
        label: "Health scores",
        href: "/platform/health-scores",
        icon: "HeartPulse",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "ANALYST"],
      },
      {
        label: "Ops tasks",
        href: "/platform/ops-tasks",
        icon: "CheckSquare",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
    ],
  },
  {
    key: "REVENUE",
    label: "Revenue",
    items: [
      {
        label: "SaaS collections",
        href: "/platform/revenue/collections",
        icon: "CreditCard",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "BILLING_MANAGER", "ANALYST"],
      },
      {
        label: "SaaS plans",
        href: "/platform/revenue/plans",
        icon: "Package",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "BILLING_MANAGER"],
      },
    ],
  },
  {
    key: "CATALOG",
    label: "Catalog",
    items: [
      {
        label: "Moderation",
        href: "/platform/catalog/moderation",
        icon: "Eye",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
      {
        label: "Menu templates",
        href: "/platform/catalog/menu-templates",
        icon: "UtensilsCrossed",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
      {
        label: "Help articles",
        href: "/platform/catalog/help-articles",
        icon: "HelpCircle",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"],
      },
    ],
  },
  {
    key: "PLATFORM",
    label: "Platform",
    items: [
      {
        label: "Devices and printers",
        href: "/platform/devices",
        icon: "Printer",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
      {
        label: "Orders and GMV",
        href: "/platform/orders-gmv",
        icon: "ShoppingCart",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "ANALYST"],
      },
      {
        label: "Integrations",
        href: "/platform/integrations",
        icon: "Plug",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
      {
        label: "Flags and releases",
        href: "/platform/flags",
        icon: "Flag",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
      {
        label: "Announcements",
        href: "/platform/announcements",
        icon: "Megaphone",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
      {
        label: "Team",
        href: "/platform/team",
        icon: "UserCog",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
      {
        label: "Audit log",
        href: "/platform/audit-log",
        icon: "ScrollText",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN", "ANALYST", "SUPPORT_AGENT"],
      },
      {
        label: "Security",
        href: "/platform/security",
        icon: "Lock",
        roles: null,
      },
      {
        label: "Settings",
        href: "/platform/settings",
        icon: "Settings",
        roles: ["SUPER_ADMIN", "PLATFORM_ADMIN"],
      },
    ],
  },
];

/**
 * Pre-computed map of role → Set of allowed hrefs.
 * Used by the sidebar to filter items and by route guards.
 */
export const ROLE_ALLOWED_ROUTES: Record<PlatformRole, Set<string>> = (() => {
  const map: Record<PlatformRole, Set<string>> = {
    SUPER_ADMIN: new Set(),
    PLATFORM_ADMIN: new Set(),
    ANALYST: new Set(),
    BILLING_MANAGER: new Set(),
    SUPPORT_AGENT: new Set(),
  };

  const roles: PlatformRole[] = [
    "SUPER_ADMIN",
    "PLATFORM_ADMIN",
    "ANALYST",
    "BILLING_MANAGER",
    "SUPPORT_AGENT",
  ];

  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (item.roles === null) {
        // All roles can access
        for (const role of roles) {
          map[role].add(item.href);
        }
      } else {
        for (const role of item.roles) {
          map[role].add(item.href);
        }
      }
    }
  }

  return map;
})();

/** Returns true if the given role is allowed to access the given href. */
export function isRouteAllowed(role: PlatformRole, href: string): boolean {
  return map[role]?.has(href) ?? false;
}

// Internal alias used in isRouteAllowed
const map = ROLE_ALLOWED_ROUTES;
