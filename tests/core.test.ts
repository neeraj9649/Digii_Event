import { describe, expect, it } from "vitest";
import { matchingStep, passwordHash, totp, verifyPassword } from "../src/server/crypto";
import { moduleFor, modules } from "../src/lib/modules";
import { decimalAmount, minorUnits, recordInput, safeCsv, validateDetails } from "../src/lib/validation";
import { transitionChoices } from "../src/lib/workflows";
import { roleDefaults } from "../src/lib/policy";

describe("validation and accounting", () => {
  it("retains exact minor units and formats signed corrections", () => {
    expect(minorUnits("999999999999.93") + minorUnits("0.07")).toBe(100000000000000n);
    expect(decimalAmount(-125n)).toBe("-1.25");
    expect(recordInput.safeParse({ title: "Expense", amount: "1.001" }).success).toBe(false);
  });
  it("quotes spreadsheet formula prefixes and CSV quotes", () => {
    expect(safeCsv("  =1+1")).toBe('"\'  =1+1"');
    expect(safeCsv("Regular,\"quoted\"")).toBe('"Regular,""quoted"""');
  });
  it("rejects unknown identity and domain fields", () => {
    expect(recordInput.safeParse({ title: "Example", organisationId: "outside" }).success).toBe(false);
    expect(() => validateDetails(moduleFor("schools")!, { unknown: true })).toThrow();
    expect(() => validateDetails(moduleFor("opportunities")!, { probability: 101 })).toThrow();
  });
});

describe("authentication", () => {
  it("hashes a password with a unique salt and constant-length verifier", async () => {
    const stored = await passwordHash("sample password value 123");
    expect(stored).not.toBe(await passwordHash("sample password value 123"));
    expect(await verifyPassword("sample password value 123", stored)).toBe(true);
    expect(await verifyPassword("incorrect", stored)).toBe(false);
    expect(await verifyPassword("incorrect")).toBe(false);
  });
  it("checks time-based codes and adjacent clock skew", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(totp(secret, 1)).toBe("287082");
    expect(matchingStep(secret, "287082", 60_000)).toBe(1);
    expect(matchingStep(secret, "287082", 150_000)).toBeNull();
  });
});

describe("lifecycle policy", () => {
  it("prevents direct event closure and skipped finance approvals", () => {
    const events = moduleFor("events")!;
    const finance = moduleFor("finance")!;
    expect(transitionChoices(events, "draft", events.stages).map(stage => stage.key)).not.toContain("closed");
    expect(transitionChoices(events, "financial-settlement-pending", events.stages).map(stage => stage.key)).toEqual(["closed"]);
    expect(transitionChoices(finance, "submitted", finance.stages).map(stage => stage.key)).toEqual(["approved", "rejected"]);
  });
  it("defines unique stage and field keys per module", () => {
    expect(new Set(modules.map(entry => entry.kind)).size).toBe(modules.length);
    for (const entry of modules) {
      expect(new Set(entry.stages.map(stage => stage.key)).size).toBe(entry.stages.length);
      expect(new Set(entry.fields.map(field => field.key)).size).toBe(entry.fields.length);
    }
    expect(roleDefaults).toHaveLength(18);
  });
});
