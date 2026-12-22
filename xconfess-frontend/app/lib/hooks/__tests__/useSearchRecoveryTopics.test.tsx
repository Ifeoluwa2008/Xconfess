import { act, renderHook, waitFor } from "@testing-library/react";
import { useSearchRecoveryTopics } from "../useSearchRecoveryTopics";

describe("useSearchRecoveryTopics", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("loads public topics without sending query text or storing it", async () => {
    const setItem = jest.spyOn(Storage.prototype, "setItem");
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        { topic: "career", count: 8 },
        { topic: "family", count: 3 },
        { topic: "", count: 0 },
      ],
    }) as typeof fetch;

    const { result } = renderHook(() => useSearchRecoveryTopics(true));

    await waitFor(() => expect(result.current.topics).toEqual(["career", "family"]));
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/confessions/search/discovery/facets",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it("surfaces a facet failure and retries successfully on request", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ topic: "relationships", count: 2 }],
      });
    global.fetch = fetchMock as typeof fetch;

    const { result } = renderHook(() => useSearchRecoveryTopics(true));

    await waitFor(() =>
      expect(result.current.error).toBe("Topic suggestions could not be loaded."),
    );
    act(() => result.current.retry());

    await waitFor(() =>
      expect(result.current.topics).toEqual(["relationships"]),
    );
    expect(result.current.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
