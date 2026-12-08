import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ uploaded: [] as string[] }));

vi.mock("@tanstack/vue-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: (opts: { mutationFn: (i: unknown) => Promise<unknown> }) => ({ mutateAsync: opts.mutationFn }),
  useQuery: vi.fn(),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "camp-1" }) }));
vi.mock("@/lib/supabase", () => ({
  getCurrentUser: () => ({ id: "user-1" }),
  supabase: {
    storage: {
      from: () => ({
        upload: async (path: string) => {
          mocks.uploaded.push(path);
          return { error: null };
        },
      }),
    },
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: "r1" }, error: null }) }) }),
    }),
  },
}));

import { useCreateDocumentImport } from "./useDocumentImport";

describe("useCreateDocumentImport source names", () => {
  it("gives the same file a new object in each import", async () => {
    // Bug: named by content hash, two imports of one PDF share an object, and finishing or abandoning either
    // deletes the source the other still needs for its retry.
    const { mutateAsync } = useCreateDocumentImport() as unknown as { mutateAsync: (i: unknown) => Promise<unknown> };
    const pdf = () => new File(["%PDF-1.7 same bytes"], "book.pdf", { type: "application/pdf" });
    const input = { sourceKind: "pdf", displayName: "Book", pageCount: 1, rightsAttested: true };

    await mutateAsync({ ...input, files: [pdf()] });
    await mutateAsync({ ...input, files: [pdf()] });

    expect(mocks.uploaded).toHaveLength(2);
    expect(mocks.uploaded[0]).not.toBe(mocks.uploaded[1]);
  });
});
