jest.mock("ws", () => require("./mocks/ws"));

import fetchMock from "jest-fetch-mock";
import WS from "jest-websocket-mock";
import { AssemblyAI } from "../../src";

fetchMock.enableMocks();

const euWebSocketUrl = "wss://streaming.eu.assemblyai.com/v3/ws";

async function expectConnectsTo(
  url: string,
  streamingBaseUrl?: string,
  websocketBaseUrl?: string,
) {
  const server = new WS(url);
  const client = new AssemblyAI({ apiKey: "123", streamingBaseUrl });
  const transcriber = client.streaming.transcriber({
    sampleRate: 16_000,
    speechModel: "universal-3-5-pro",
    websocketBaseUrl,
  });
  const connected = transcriber.connect();
  await server.connected;
  server.send(JSON.stringify({ type: "Begin", id: "1", expires_at: 0 }));
  await connected;
  await transcriber.close(false);
}

describe("streamingBaseUrl", () => {
  beforeEach(() => {
    fetchMock.resetMocks();
  });

  afterEach(() => {
    WS.clean();
  });

  it.each([
    "https://streaming.eu.assemblyai.com",
    "https://streaming.eu.assemblyai.com/",
    "wss://streaming.eu.assemblyai.com",
    "wss://streaming.eu.assemblyai.com/",
  ])("%s sets the host of the transcriber and of tokens", async (baseUrl) => {
    await expectConnectsTo(euWebSocketUrl, baseUrl);

    fetchMock.mockResponseOnce(JSON.stringify({ token: "abc" }));
    const client = new AssemblyAI({ apiKey: "123", streamingBaseUrl: baseUrl });
    await client.streaming.createTemporaryToken({ expires_in_seconds: 60 });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://streaming.eu.assemblyai.com/v3/token?expires_in_seconds=60",
    );
  });

  it("rejects an unencrypted URL instead of using the default host", async () => {
    const client = new AssemblyAI({
      apiKey: "123",
      streamingBaseUrl: "http://localhost:1234",
    });
    const transcriber = client.streaming.transcriber({
      sampleRate: 16_000,
      speechModel: "universal-3-5-pro",
    });
    await expect(async () => transcriber.connect()).rejects.toThrow(
      "Invalid protocol, must be wss",
    );
  });

  it("defaults to the default host", async () => {
    await expectConnectsTo("wss://streaming.assemblyai.com/v3/ws");
  });

  it("is overridden by the transcriber's websocketBaseUrl", async () => {
    await expectConnectsTo(
      euWebSocketUrl,
      "https://streaming.us.assemblyai.com",
      euWebSocketUrl,
    );
  });
});
