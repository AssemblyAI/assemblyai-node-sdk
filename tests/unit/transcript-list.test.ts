import fetchMock from "jest-fetch-mock";
import { createClient, defaultBaseUrl, requestMatches } from "./utils";

fetchMock.enableMocks();

const cursorUrl = `${defaultBaseUrl}/v2/transcript?before_id=older`;
const page = (prevUrl: string | null, id?: string) => ({
  page_details: { prev_url: prevUrl },
  transcripts: id ? [{ id, created: "2026-01-01T00:00:00Z" }] : [],
});

describe("transcript list pagination", () => {
  beforeEach(() => {
    fetchMock.resetMocks();
    fetchMock.doMock();
  });

  it.each([
    { params: undefined, url: "/v2/transcript" },
    { params: null, url: "/v2/transcript" },
    { params: { limit: 2 }, url: "/v2/transcript?limit=2" },
    { params: cursorUrl, url: "/v2/transcript?before_id=older" },
  ])("lists transcripts with $params", async ({ params, url }) => {
    fetchMock.doMockOnceIf(
      requestMatches({ url, method: "GET" }),
      JSON.stringify(page(null)),
    );

    const result = await createClient().transcripts.list(params);

    expect(result.transcripts).toEqual([]);
    expect(result.page_details.prev_url).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("runs the README loop from the first page through the terminal null cursor", async () => {
    const client = createClient();
    const ids: string[] = [];
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "GET" }),
      JSON.stringify(page(cursorUrl, "newest")),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript?before_id=older", method: "GET" }),
      JSON.stringify(page(null, "older")),
    );

    let previousPageUrl: string | null = null;
    do {
      const page = await client.transcripts.list(previousPageUrl);
      ids.push(...page.transcripts.map((transcript) => transcript.id));
      previousPageUrl = page.page_details.prev_url;
    } while (previousPageUrl !== null);

    expect(ids).toEqual(["newest", "older"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops after an empty first page instead of restarting pagination", async () => {
    const client = createClient();
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "GET" }),
      JSON.stringify(page(null)),
    );

    let previousPageUrl: string | null = null;
    do {
      const page = await client.transcripts.list(previousPageUrl);
      previousPageUrl = page.page_details.prev_url;
    } while (previousPageUrl !== null);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
