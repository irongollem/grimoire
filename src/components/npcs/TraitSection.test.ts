import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import TraitSection from "./TraitSection.vue";

const stubs = { RichTextEditor: true, AppInput: true, AppButton: true };

function mountRows(props: Record<string, unknown>, rows: Array<{ name: string; description: string; carries_as_larger?: boolean }>) {
  return mount(TraitSection, {
    props: { label: "Racial Trait", modelValue: rows, ...props },
    global: { stubs },
  });
}

describe("TraitSection carry flag", () => {
  it("shows no checkbox unless the editor asks for it, so NPC trait lists stay as they were", () => {
    expect(mountRows({}, [{ name: "A", description: "" }]).find("input[type=checkbox]").exists()).toBe(false);
  });

  it("checking writes carries_as_larger: true on that row only", async () => {
    const w = mountRows({ carryFlag: true }, [{ name: "A", description: "" }, { name: "B", description: "" }]);
    const boxes = w.findAll("input[type=checkbox]");
    expect(boxes).toHaveLength(2);
    await boxes[1]!.setValue(true);
    const emitted = w.emitted("update:modelValue")!.at(-1)![0] as Array<Record<string, unknown>>;
    expect(emitted[1]!.carries_as_larger).toBe(true);
    expect(emitted[0]!.carries_as_larger).toBeUndefined();
  });

  it("unchecking removes the key rather than storing false", async () => {
    const w = mountRows({ carryFlag: true }, [{ name: "A", description: "", carries_as_larger: true }]);
    const box = w.find("input[type=checkbox]");
    expect((box.element as HTMLInputElement).checked).toBe(true);
    await box.setValue(false);
    const emitted = w.emitted("update:modelValue")!.at(-1)![0] as Array<Record<string, unknown>>;
    expect("carries_as_larger" in emitted[0]!).toBe(false);
  });
});
