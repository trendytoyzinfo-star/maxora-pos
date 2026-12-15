// Checks that every language file has the same keys and the same {placeholders}
// as English. Run: pnpm --filter web test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LOCALES,
  SELECTABLE_LOCALES,
  isSelectableLocale,
  localeDir,
  intlTag,
} from "./i18n/locales.ts";

const dir = join(import.meta.dirname, "i18n", "dictionaries");
const load = (l: string): Record<string, string> => JSON.parse(readFileSync(join(dir, `${l}.json`), "utf8"));
const en = load("en");
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

for (const l of SELECTABLE_LOCALES.filter((x) => x !== "en")) {
  test(`${l}: has every non-kiosk English key, no extras, no empty text`, () => {
    const d = load(l);
    const need = Object.keys(en).filter((k) => !k.startsWith("kiosk."));
    assert.deepEqual(need.filter((k) => !(k in d)), [], "missing keys");
    assert.deepEqual(Object.keys(d).filter((k) => !(k in en)), [], "unknown keys");
    for (const k of need) assert.ok(d[k].trim().length > 0, `${k} is empty`);
  });
  test(`${l}: same {placeholders} as English`, () => {
    const d = load(l);
    for (const k of Object.keys(d)) assert.deepEqual(placeholders(d[k]), placeholders(en[k]), k);
  });
}

test("es keeps the kiosk keys, fr is gone", () => {
  const es = load("es");
  assert.ok(Object.keys(en).filter((k) => k.startsWith("kiosk.")).every((k) => k in es));
  assert.ok(!(LOCALES as readonly string[]).includes("fr"));
});

test("only Arabic and Urdu are right-to-left; es is not selectable", () => {
  assert.deepEqual(LOCALES.filter((l) => localeDir(l) === "rtl"), ["ar", "ur"]);
  assert.equal(isSelectableLocale("es"), false);
  assert.equal(isSelectableLocale("fr"), false);
  assert.equal(isSelectableLocale("mr"), true);
});

test("Intl tags keep Latin digits", () => {
  for (const l of ["hi", "mr", "ar", "te", "ur"] as const) {
    assert.match(intlTag(l), /-u-nu-latn$/);
    assert.equal(new Intl.NumberFormat(intlTag(l)).format(1234), "1,234");
  }
});
