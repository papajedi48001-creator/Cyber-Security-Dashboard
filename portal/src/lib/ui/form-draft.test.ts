import { describe, expect, it } from "vitest";
import { formDraft } from "./form-draft";

describe("formDraft", () => {
  it("keeps only the listed fields so a failed submit can refill the form", () => {
    const form = new FormData();
    form.set("name", "คู่ทดสอบ");
    form.set("intervalMinutes", "5");
    form.set("masterSecret", "synthetic-not-a-password");
    form.set("csrf", "token");
    expect(formDraft(form, ["name", "intervalMinutes", "tables"])).toEqual({ name: "คู่ทดสอบ", intervalMinutes: "5", tables: "" });
  });

  it("never returns a field that was not listed, such as a password", () => {
    const form = new FormData();
    form.set("secret", "synthetic-not-a-password");
    expect(formDraft(form, ["name"])).not.toHaveProperty("secret");
  });
});
