import { describe, expect, it } from "vitest";
import { sumBaseUnits, totalExecutions } from "./utils";

describe("sumBaseUnits", () => {
  it("sums small amounts exactly", () => {
    expect(sumBaseUnits(["100", "250", "50"])).toBe(400n);
    expect(sumBaseUnits([])).toBe(0n);
  });

  it("does not round values above the safe integer range", () => {
    // 2^53 + 1 is the first integer Number cannot represent exactly.
    const aboveSafe = "9007199254740993";
    expect(Number(aboveSafe)).toBe(9007199254740992); // Number rounds it
    expect(sumBaseUnits([aboveSafe, "1"])).toBe(9007199254740994n);
    expect(sumBaseUnits([aboveSafe, aboveSafe]).toString()).toBe(
      "18014398509481986",
    );
  });

  it("keeps realistic stroop totals exact", () => {
    // 10 billion XLM in stroops, summed across executions.
    const perExecution = "100000000000000000";
    expect(sumBaseUnits([perExecution, perExecution, "1"]).toString()).toBe(
      "200000000000000001",
    );
  });

  it("rejects non-integer strings instead of guessing", () => {
    expect(() => sumBaseUnits(["1.5"])).toThrow(TypeError);
    expect(() => sumBaseUnits([""])).toThrow(TypeError);
    expect(() => sumBaseUnits(["abc"])).toThrow(TypeError);
  });
});

describe("totalExecutions", () => {
  it("divides budgets with BigInt precision", () => {
    expect(totalExecutions("1000", "300")).toBe(3n);
    // Number division would round the budget before dividing.
    expect(totalExecutions("9007199254740993", "1")).toBe(9007199254740993n);
    expect(totalExecutions("18014398509481986", "9007199254740993")).toBe(2n);
  });

  it("returns 0 for a non-positive per-swap amount", () => {
    expect(totalExecutions("1000", "0")).toBe(0n);
  });
});
