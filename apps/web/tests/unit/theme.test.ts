import { describe, expect, it } from "vitest";
import { coralCrush, cssVar } from "../../lib/theme";

describe("Coral Crush tokens", () => {
  it("exposes the four founder-provided core colors", () => {
    expect(coralCrush.teal).toBe("#0E8C8B"); // primary
    expect(coralCrush.coral).toBe("#FF7A59"); // accent
    expect(coralCrush.peach).toBe("#FFDED2");
    expect(coralCrush.salmon).toBe("#F0A28C");
  });

  it("keeps error distinct from the coral accent", () => {
    expect(coralCrush.error).not.toBe(coralCrush.coral);
  });

  it("maps token names to CSS custom-property references", () => {
    expect(cssVar("teal")).toBe("var(--color-teal)");
    expect(cssVar("coral")).toBe("var(--color-coral)");
  });
});
