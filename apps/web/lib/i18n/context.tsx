"use client";

// Lightweight client-side i18n (2026-09-27, languages added in A3 2026-12-11).
// No routing/middleware: a locale is client state, saved in localStorage, with
// a small dictionary lookup. Missing keys fall back to English, then to the key.
//
// Extending this: add a namespaced key (e.g. "menu.addItem") to en.json, then
// to the other files in ./dictionaries, and call t("menu.addItem") where the
// English text used to be.
//
// The <html> tag gets lang and dir (rtl for Arabic and Urdu) so the browser
// mirrors the layout. A kiosk-style provider (fixedLocale) puts the old values
// back when it goes away.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_LOCALE,
  isSelectableLocale,
  localeDir,
  SELECTABLE_LOCALES,
  type Locale,
} from "./locales";
import en from "./dictionaries/en.json";
import hi from "./dictionaries/hi.json";
import mr from "./dictionaries/mr.json";
import ar from "./dictionaries/ar.json";
import te from "./dictionaries/te.json";
import ur from "./dictionaries/ur.json";
import es from "./dictionaries/es.json";

const DICTIONARIES: Record<Locale, Record<string, string>> = { en, hi, mr, ar, te, ur, es };
const STORAGE_KEY = "maxora-locale";

function detectBrowserLocale(): Locale {
  if (typeof navigator === "undefined") return DEFAULT_LOCALE;
  for (const lang of navigator.languages ?? [navigator.language]) {
    const short = lang.slice(0, 2).toLowerCase();
    if (isSelectableLocale(short)) return short;
  }
  return DEFAULT_LOCALE;
}

interface I18nContextValue {
  locale: Locale;
  dir: "ltr" | "rtl";
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  children,
  fixedLocale,
}: {
  children: React.ReactNode;
  /**
   * Pins the starting language and never reads or writes the saved choice or
   * the browser language — for a shared public screen (the kiosk), where one
   * customer's language pick must not leak into the staff UI or stick for the
   * next customer.
   */
  fixedLocale?: Locale;
}) {
  // Starts at the fixed default on both server and first client render
  // (so hydration matches), then swaps to the saved/browser locale right
  // after mount.
  const [locale, setLocaleState] = useState<Locale>(fixedLocale ?? DEFAULT_LOCALE);

  useEffect(() => {
    if (fixedLocale) return;
    const saved = localStorage.getItem(STORAGE_KEY);
    // A saved "es" or "fr" from an older version is ignored: those are no longer offered.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLocaleState(isSelectableLocale(saved) ? saved : detectBrowserLocale());
  }, [fixedLocale]);

  const dir = localeDir(locale);

  // Keep <html lang dir> in step with the language.
  useEffect(() => {
    const el = document.documentElement;
    const prevLang = el.lang;
    const prevDir = el.dir;
    el.lang = locale;
    el.dir = dir;
    return () => {
      if (fixedLocale) {
        el.lang = prevLang;
        el.dir = prevDir;
      }
    };
  }, [locale, dir, fixedLocale]);

  const setLocale = useCallback(
    (next: Locale) => {
      if (!fixedLocale && isSelectableLocale(next)) localStorage.setItem(STORAGE_KEY, next);
      setLocaleState(next);
    },
    [fixedLocale],
  );

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const template = DICTIONARIES[locale][key] ?? DICTIONARIES[DEFAULT_LOCALE][key] ?? key;
      if (!vars) return template;
      return Object.entries(vars).reduce(
        (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
        template,
      );
    },
    [locale],
  );

  const value = useMemo(() => ({ locale, dir, setLocale, t }), [locale, dir, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}

export { SELECTABLE_LOCALES, LOCALE_LABELS } from "./locales";
export type { Locale } from "./locales";
