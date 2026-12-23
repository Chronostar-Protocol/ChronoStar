import { readdirSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * Guards against duplicate component files whose names differ only by case
 * (e.g. `currentLedg.tsx` next to `CurrentLedger.tsx`), which create
 * ambiguous imports and break on case-insensitive filesystems.
 */
describe("component filenames", () => {
  it("has no filenames that differ only by case", () => {
    const files = readdirSync(__dirname).filter((name) =>
      /\.(ts|tsx)$/.test(name),
    );
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const file of files) {
      const key = file.toLowerCase();
      const existing = seen.get(key);
      if (existing) duplicates.push(`${existing} vs ${file}`);
      else seen.set(key, file);
    }
    expect(duplicates).toEqual([]);
  });

  it("keeps a single canonical CurrentLedger component", () => {
    const files = readdirSync(__dirname);
    const ledgerComponents = files.filter((name) =>
      /^currentledg(er)?\.tsx$/i.test(name),
    );
    expect(ledgerComponents).toEqual(["CurrentLedger.tsx"]);
  });
});
