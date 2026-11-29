// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";

const stores = vi.hoisted(() => ({
  template: {
    templates: [],
    isLoading: false,
    loadTemplates: vi.fn(async () => {}),
    addStarterTemplates: vi.fn(async () => {}),
  },
  sync: { personalDbKey: "user:test" },
  structure: { rootItems: [], getChildren: vi.fn(async () => []) },
  style: { loadLibrary: vi.fn(async () => {}), assignmentFor: vi.fn() },
  ui: { addToast: vi.fn() },
}));
vi.mock("@/store/templateStore", () => ({ useTemplateStore: () => stores.template }));
vi.mock("@/store/syncStore", () => ({ useSyncStore: () => stores.sync }));
vi.mock("@/store/structureStore", () => ({ useStructureStore: () => stores.structure }));
vi.mock("@/store/stylePresetStore", () => ({ useStylePresetStore: () => stores.style }));
vi.mock("@/store/uiStore", () => ({ useUiStore: () => stores.ui }));

const TemplateManagerPage = (await import("@/pages/TemplateManagerPage.vue")).default;

beforeEach(() => {
  vi.clearAllMocks();
  stores.template = reactive({ ...stores.template, templates: [], isLoading: false });
});

describe("starter template action", () => {
  it("only adds starters after explicit confirmation and prevents repeated clicks", async () => {
    let finish;
    stores.template.addStarterTemplates.mockImplementation(
      () => new Promise((resolve) => { finish = resolve; }),
    );
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const wrapper = mount(TemplateManagerPage, {
      global: { stubs: { AccountLayout: { template: "<div><slot /></div>" } } },
    });
    const button = wrapper.get('[data-testid="templates-add-starters-button"]');
    await button.trigger("click");
    expect(stores.template.addStarterTemplates).not.toHaveBeenCalled();
    await button.trigger("click");
    expect(stores.template.addStarterTemplates).toHaveBeenCalledExactlyOnceWith("user:test");
    expect(button.attributes("disabled")).toBeDefined();
    finish();
    await flushPromises();
    expect(button.attributes("disabled")).toBeUndefined();
    wrapper.unmount();
    confirm.mockRestore();
  });
});
