import { GET } from "../route";

describe("public topic facets route", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("does not forward the search query or browser cookies to the backend", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ topic: "career", count: 5 }],
    });
    global.fetch = fetchMock as typeof fetch;
    const request = new Request(
      "https://app.example/api/confessions/search/discovery/facets?q=private+phrase",
      { headers: { cookie: "xconfess_session=private-session" } },
    );

    const response = await GET(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ topic: "career", count: 5 }]);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toContain("/confessions/search/discovery/facets?limit=8");
    expect(url).not.toContain("private");
    expect(options.headers).not.toHaveProperty("cookie");
  });

  it("returns an explicit failure response when public facets cannot be loaded", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("network unavailable")) as typeof fetch;
    const response = await GET(
      new Request("https://app.example/api/confessions/search/discovery/facets"),
    );

    expect(response.status).toBe(503);
  });
});
