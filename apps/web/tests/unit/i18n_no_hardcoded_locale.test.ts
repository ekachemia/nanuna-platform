import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression guard for the i18n runtime-locale sweep (PR B).
 *
 * PR A introduced `useT()` (client) and `getLocale()` (server) so every rendered
 * string resolves to the visitor's ACTIVE locale. PR B swept ~650 legacy call
 * sites that hardcoded the locale (`t("en", key)`, `t("ka", key)`,
 * `t(DEFAULT_LOCALE, key)`). This test fails the build if any such call ever
 * comes back — the anti-pattern silently pins the UI to one language regardless
 * of the visitor's choice.
 *
 * It scans product source under apps/web/app and apps/web/components. It skips:
 *   - lib/i18n/** (the i18n internals legitimately reference locales + t(locale,…))
 *   - test files (this guard, and any *.test.* / *.spec.*)
 *   - comments and string/template literals (so docblocks explaining the pattern,
 *     like this one, don't trip it — only real code is scanned)
 */

const WEB_ROOT = join(__dirname, "..", "..");
const SCAN_DIRS = [join(WEB_ROOT, "app"), join(WEB_ROOT, "components")];

// Matches the hardcoded-locale first argument to t(): a literal "en"/'en'/"ka"/'ka'
// or the DEFAULT_LOCALE constant, followed by a comma (the key argument).
const HARDCODED = /\bt\(\s*(?:"en"|'en'|"ka"|'ka'|DEFAULT_LOCALE)\s*,/;

function listSourceFiles(dir: string): string[] {
  let out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out; // directory may not exist in a given checkout
  }
  for (const name of entries) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      // never scan the i18n internals
      if (full.includes(join("lib", "i18n"))) continue;
      out = out.concat(listSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(name)) {
      if (/\.(test|spec)\./.test(name)) continue;
      out.push(full);
    }
  }
  return out;
}

/**
 * Strip line and block comments only. String literals are DELIBERATELY kept —
 * the offending pattern (`t("en", …)`) contains a string literal, so stripping
 * strings would erase the very thing we scan for. A docblock mentioning the
 * pattern is removed (comments are stripped); the astronomically-unlikely case
 * of a runtime string literal that itself contains `t("en",` would be a false
 * positive, which is an acceptable trade for a guard that actually catches the
 * real call sites.
 */
function stripComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  type State = "code" | "line" | "block" | "sq" | "dq" | "tpl";
  let state: State = "code";
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (state === "code") {
      if (c === "/" && c2 === "/") { state = "line"; i += 2; continue; }
      if (c === "/" && c2 === "*") { state = "block"; i += 2; continue; }
      // Enter (but do not strip) string/template literals so a `//` or `/*`
      // inside a string is not mistaken for a comment start.
      if (c === "'") { state = "sq"; out += c; i++; continue; }
      if (c === '"') { state = "dq"; out += c; i++; continue; }
      if (c === "`") { state = "tpl"; out += c; i++; continue; }
      out += c; i++; continue;
    }
    if (state === "line") { if (c === "\n") { state = "code"; out += c; } i++; continue; }
    if (state === "block") { if (c === "*" && c2 === "/") { state = "code"; i += 2; continue; } i++; continue; }
    if (state === "sq") { out += c; if (c === "\\") { out += src[i + 1] ?? ""; i += 2; continue; } if (c === "'") state = "code"; i++; continue; }
    if (state === "dq") { out += c; if (c === "\\") { out += src[i + 1] ?? ""; i += 2; continue; } if (c === '"') state = "code"; i++; continue; }
    if (state === "tpl") { out += c; if (c === "\\") { out += src[i + 1] ?? ""; i += 2; continue; } if (c === "`") state = "code"; i++; continue; }
  }
  return out;
}

describe("i18n hardcoded-locale guard", () => {
  const files = SCAN_DIRS.flatMap(listSourceFiles);

  it("scans a non-trivial number of source files", () => {
    // Sanity check so a broken path never makes the guard pass vacuously.
    expect(files.length).toBeGreaterThan(20);
  });

  it("has zero hardcoded-locale t() call sites in app/ + components/", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const code = stripComments(readFileSync(file, "utf8"));
      if (HARDCODED.test(code)) {
        // collect each offending line for a helpful failure message
        const raw = readFileSync(file, "utf8").split("\n");
        raw.forEach((line, idx) => {
          if (HARDCODED.test(line)) {
            offenders.push(`${relative(WEB_ROOT, file)}:${idx + 1}: ${line.trim()}`);
          }
        });
      }
    }
    expect(offenders, `Hardcoded-locale t() calls found — use useT() (client) or getLocale() (server):\n${offenders.join("\n")}`).toEqual([]);
  });
});
