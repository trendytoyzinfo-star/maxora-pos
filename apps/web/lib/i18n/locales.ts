// Supported UI languages (A3, 2026-12-11).
// - SELECTABLE_LOCALES: what a person can pick in the language switcher.
// - "es" is NOT selectable: it only exists for the self-order kiosk
//   (app/kiosk), which is pinned to Spanish with English as the second choice.
// Adding a language: add its code here, add a dictionary file in
// ./dictionaries and import it in context.tsx. Keys missing from a dictionary
// fall back to English, so a new language can be filled in step by step.
export const LOCALES = ["en", "hi", "mr", "ar", "te", "ur", "es"] as const;
export type Locale = (typeof LOCALES)[number];

export const SELECTABLE_LOCALES = ["en", "hi", "mr", "ar", "te", "ur"] as const satisfies readonly Locale[];
export type SelectableLocale = (typeof SELECTABLE_LOCALES)[number];

/** Each language written in its own script, so people can find it. */
export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  hi: "हिन्दी",
  mr: "मराठी",
  ar: "العربية",
  te: "తెలుగు",
  ur: "اردو",
  es: "Español",
};

export const DEFAULT_LOCALE: Locale = "en";

/** Right-to-left languages. */
export const RTL_LOCALES: readonly Locale[] = ["ar", "ur"];

export function localeDir(locale: Locale): "ltr" | "rtl" {
  return RTL_LOCALES.includes(locale) ? "rtl" : "ltr";
}

/** Tag for Intl (dates, money). Digits stay 0-9 (the "-u-nu-latn" part) for every language. */
const INTL_TAGS: Record<Locale, string> = {
  en: "en-IN",
  hi: "hi-IN-u-nu-latn",
  mr: "mr-IN-u-nu-latn",
  ar: "ar-u-nu-latn",
  te: "te-IN-u-nu-latn",
  ur: "ur-IN-u-nu-latn",
  es: "es-ES",
};

export function intlTag(locale: Locale): string {
  return INTL_TAGS[locale];
}

export function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

export function isSelectableLocale(value: string | null | undefined): value is SelectableLocale {
  return !!value && (SELECTABLE_LOCALES as readonly string[]).includes(value);
}
