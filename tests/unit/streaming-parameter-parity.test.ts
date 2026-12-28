jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import { StreamingTranscriber, StreamingTranscriberParams } from "../../src";
import { createClient } from "./utils";

const websocketBaseUrl = "wss://localhost:1234/v3/ws";
let server: WS;
let transcriber: StreamingTranscriber;

async function connect(params: Partial<StreamingTranscriberParams> = {}) {
  transcriber = createClient().streaming.transcriber({
    websocketBaseUrl,
    sampleRate: 16_000,
    ...params,
  });
  const connected = transcriber.connect();
  await Promise.race([server.connected, connected]);
  server.send(
    JSON.stringify({ type: "Begin", id: "session", expires_at: 123456789 }),
  );
  await connected;
  const socket = (transcriber as unknown as { socket: { url: string } }).socket;
  return new URL(socket.url).searchParams;
}

describe("streaming parameter parity", () => {
  beforeEach(() => {
    server = new WS(websocketBaseUrl);
  });

  afterEach(async () => {
    if (transcriber) {
      const closed = transcriber.close();
      server.send(JSON.stringify({ type: "Termination" }));
      await closed;
    }
    WS.clean();
  });

  it.each([
    {
      params: { endOfTurnConfidenceThreshold: 0 },
      key: "end_of_turn_confidence_threshold",
      expected: "0",
    },
    { params: { maxTurnSilence: 0 }, key: "max_turn_silence", expected: "0" },
    { params: { formatTurns: false }, key: "format_turns", expected: "false" },
    {
      params: { filterProfanity: false },
      key: "filter_profanity",
      expected: "false",
    },
    {
      params: { endOfTurnConfidenceThreshold: 0.5 },
      key: "end_of_turn_confidence_threshold",
      expected: "0.5",
    },
    {
      params: { maxTurnSilence: 1000 },
      key: "max_turn_silence",
      expected: "1000",
    },
    { params: { formatTurns: true }, key: "format_turns", expected: "true" },
    {
      params: { filterProfanity: true },
      key: "filter_profanity",
      expected: "true",
    },
  ])(
    "forwards $key=$expected in the actual connection URL",
    async ({ params, key, expected }) => {
      const query = await connect(params);
      expect(query.get(key)).toBe(expected);
    },
  );

  it.each([16_000, 128_000])(
    "forwards maxTurnDuration=%s from the factory to the connection URL",
    async (maxTurnDuration) => {
      const query = await connect({ maxTurnDuration });
      expect(query.get("max_turn_duration")).toBe(String(maxTurnDuration));
    },
  );

  it.each([
    ["endOfTurnConfidenceThreshold", "end_of_turn_confidence_threshold"],
    ["maxTurnSilence", "max_turn_silence"],
    ["maxTurnDuration", "max_turn_duration"],
    ["formatTurns", "format_turns"],
    ["filterProfanity", "filter_profanity"],
  ])("ignores JavaScript null for %s", async (parameter, key) => {
    const query = await connect({
      [parameter]: null,
    } as unknown as Partial<StreamingTranscriberParams>);
    expect(query.has(key)).toBe(false);
  });

  it("leaves optional parameters absent when they are not provided", async () => {
    const query = await connect();
    for (const key of [
      "end_of_turn_confidence_threshold",
      "max_turn_silence",
      "max_turn_duration",
      "format_turns",
      "filter_profanity",
    ]) {
      expect(query.has(key)).toBe(false);
    }
  });

  it("infers SpeechStartedEvent for the listener and dispatches its timestamp", async () => {
    await connect();
    const onTimestamp = jest.fn();
    transcriber.on("speechStarted", (event) => {
      const timestamp: number = event.timestamp;
      onTimestamp(timestamp);
    });
    server.send(JSON.stringify({ type: "SpeechStarted", timestamp: 250 }));
    expect(onTimestamp).toHaveBeenCalledWith(250);
  });
});
