// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const harness = vi.hoisted(() => ({
  execute: vi.fn(),
  exec: vi.fn(),
  transaction: vi.fn(),
  toast: vi.fn(),
  repository: vi.fn(),
}));

vi.mock("@/store/syncStore", () => ({
  useSyncStore: () => ({ repository: harness.repository }),
}));
vi.mock("@/store/uiStore", () => ({
  useUiStore: () => ({ addToast: harness.toast }),
}));

const { useTemplateStore } = await import("@/store/templateStore");
const { defaultTemplates } = await import("@/utils/defaultTemplates");

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  harness.exec.mockReset().mockResolvedValue(undefined);
  harness.execute.mockReset().mockResolvedValue([]);
  harness.transaction.mockReset().mockImplementation(async (work) => work({ exec: harness.exec }));
  harness.repository.mockReturnValue({
    transaction: harness.transaction,
    execute: harness.execute,
  });
});

describe("explicit starter templates", () => {
  it("adds the four original starters in one transaction to the requested library", async () => {
    const store = useTemplateStore();
    expect(harness.transaction).not.toHaveBeenCalled();

    await store.addStarterTemplates("user:test");

    expect(harness.repository).toHaveBeenCalledWith("user:test");
    expect(harness.transaction).toHaveBeenCalledOnce();
    expect(harness.exec).toHaveBeenCalledTimes(4);
    const rows = harness.exec.mock.calls.map(([, params]) => params);
    expect(rows.map((row) => row[1])).toEqual([
      "Meeting Notes", "Project Brief", "Journal Entry", "Bug Report",
    ]);
    expect(rows.map((row) => row.slice(1, 5))).toEqual(
      defaultTemplates.map((template) => [
        template.name, template.content, template.titlePattern, template.defaultFolderId,
      ]),
    );
    expect(new Set(rows.map((row) => row[0])).size).toBe(4);
    expect(harness.execute).toHaveBeenCalledOnce();
    expect(harness.toast).toHaveBeenCalledWith("Starter templates added.", "success");
  });

  it("reports a transaction failure without claiming success", async () => {
    harness.exec.mockRejectedValueOnce(new Error("disk full"));
    await expect(useTemplateStore().addStarterTemplates("user:test")).rejects.toThrow("disk full");
    expect(harness.toast).toHaveBeenCalledWith("Failed to add starter templates.", "error");
    expect(harness.execute).not.toHaveBeenCalled();
  });
});
