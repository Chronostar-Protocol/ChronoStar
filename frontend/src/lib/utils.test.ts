import { describe, expect, it } from "vitest";
import { estimateReleaseLedger } from "./utils";

const NOW = 1_700_000_000_000;

describe("estimateReleaseLedger", () => {
  it("estimates from the live current ledger", () => {
    // One hour ahead at 5s/ledger = 720 ledgers ahead of live 3,000,000.
    expect(estimateReleaseLedger(3_000_000, NOW + 3_600_000, NOW, 5)).toBe(
      3_000_720,
    );
  });

  it("changes when the configured seconds-per-ledger changes", () => {
    const at5 = estimateReleaseLedger(3_000_000, NOW + 3_600_000, NOW, 5);
    const at6 = estimateReleaseLedger(3_000_000, NOW + 3_600_000, NOW, 6);
    expect(at5).toBe(3_000_720);
    expect(at6).toBe(3_000_600);
    expect(at5).not.toBe(at6);
  });

  it("returns the explicit null fallback when live data is unavailable", () => {
    expect(estimateReleaseLedger(null, NOW + 3_600_000, NOW, 5)).toBeNull();
    expect(estimateReleaseLedger(0, NOW + 3_600_000, NOW, 5)).toBeNull();
    expect(estimateReleaseLedger(1.5, NOW + 3_600_000, NOW, 5)).toBeNull();
  });

  it("returns null for targets that are not in the future", () => {
    expect(estimateReleaseLedger(3_000_000, NOW, NOW, 5)).toBeNull();
    expect(estimateReleaseLedger(3_000_000, NOW - 60_000, NOW, 5)).toBeNull();
    expect(estimateReleaseLedger(3_000_000, Number.NaN, NOW, 5)).toBeNull();
  });
});
