jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import fetchMock from "jest-fetch-mock";
import { AssemblyAI, StreamingTranscriber } from "../../src";
import { createClient } from "./utils";

fetchMock.enableMocks();

const websocketBaseUrl = "wss://localhost:1234/v3/ws";

const sessionBeginsMessage = {
  type: "Begin",
  id: "123",
  expires_at: 123456789,
};

const sessionTerminatedMessage = {
  type: "Termination",
};

let server: WS;
let aai: AssemblyAI;
let rt: StreamingTranscriber;
let onOpen: jest.Mock;

async function connect(rt: StreamingTranscriber, server: WS) {
  const connectPromise = rt.connect();
  await server.connected;
  server.send(JSON.stringify(sessionBeginsMessage));
  await connectPromise;
}

async function close(rt: StreamingTranscriber, server: WS) {
  const closePromise = rt.close();
  server.send(JSON.stringify(sessionTerminatedMessage));
  await closePromise;
  await server.closed;
}

// Read the actual URL the transcriber connected with. `jest-websocket-mock`
// (via mock-socket) trims the query string before matching a server, so
// `new WS(fullUrl)` cannot verify query params — the connection matches on the
// base URL regardless. Inspect the real URL the client passed to the socket
// instead, which is `connectionUrl().toString()`.
function connectUrlParams(transcriber: StreamingTranscriber): URLSearchParams {
  const socketUrl = (transcriber as unknown as { socket?: { url: string } })
    .socket?.url;
  if (!socketUrl) throw new Error("transcriber has no open socket");
  return new URL(socketUrl).searchParams;
}

describe("streaming", () => {
  beforeEach(async () => {
    server = new WS(websocketBaseUrl);
    aai = createClient();
    rt = aai.streaming.transcriber({
      websocketBaseUrl: websocketBaseUrl,
      apiKey: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });
  afterEach(async () => await cleanup());

  async function cleanup() {
    await close(rt, server);
    WS.clean();
  }

  // Leave the shared `rt`/`server` in a connected state so the trailing
  // afterEach `cleanup()` (which expects a live session) succeeds after a
  // test that deliberately drove `rt` into a failed/closed connection.
  async function reestablish() {
    WS.clean();
    server = new WS(websocketBaseUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      apiKey: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  }

  it("noop", async () => {});

  it("should include speaker_labels in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-streaming-english&speaker_labels=true`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      speakerLabels: true,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include speaker_labels and max_speakers in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-streaming-english&speaker_labels=true&max_speakers=4`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      speakerLabels: true,
      maxSpeakers: 4,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include speaker_labels_revision_interval_ms in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-streaming-english&speaker_labels=true&speaker_labels_revision_interval_ms=120000`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      speakerLabels: true,
      speakerLabelsRevisionIntervalMs: 120_000,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should send speaker_labels_revision_interval_ms=0 when explicitly set to 0", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-streaming-english&speaker_labels=true&speaker_labels_revision_interval_ms=0`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      speakerLabels: true,
      speakerLabelsRevisionIntervalMs: 0,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should normalize deprecated minEndOfTurnSilenceWhenConfident to min_turn_silence in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-streaming-english&min_turn_silence=200`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      minEndOfTurnSilenceWhenConfident: 200,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should prefer minTurnSilence when both are set", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-streaming-english&min_turn_silence=500`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      minEndOfTurnSilenceWhenConfident: 200,
      minTurnSilence: 500,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should normalize deprecated min_end_of_turn_silence_when_confident in updateConfiguration", async () => {
    rt.updateConfiguration({ min_end_of_turn_silence_when_confident: 200 });
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "UpdateConfiguration",
        min_turn_silence: 200,
      }),
    );
  });

  it("should include redact_pii params and include_partial_turns in connection URL", async () => {
    await cleanup();
    WS.clean();

    const policies = ["email_address", "phone_number"] as const;
    const wsUrl =
      `${websocketBaseUrl}?token=123&sample_rate=16000` +
      `&speech_model=universal-streaming-english` +
      `&include_partial_turns=false` +
      `&redact_pii=true` +
      `&redact_pii_policies=${encodeURIComponent(JSON.stringify(policies))}` +
      `&redact_pii_sub=entity_name`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      includePartialTurns: false,
      redactPii: true,
      redactPiiPolicies: [...policies],
      redactPiiSub: "entity_name",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include interruption_delay in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl =
      `${websocketBaseUrl}?token=123&sample_rate=16000` +
      `&speech_model=u3-rt-pro` +
      `&interruption_delay=500`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "u3-rt-pro",
      interruptionDelay: 500,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include interruption_delay in updateConfiguration message", async () => {
    rt.updateConfiguration({ interruption_delay: 250 });
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "UpdateConfiguration",
        interruption_delay: 250,
      }),
    );
  });

  it("should include agent_context in updateConfiguration message", async () => {
    rt.updateConfiguration({ agent_context: "What is your account number?" });
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "UpdateConfiguration",
        agent_context: "What is your account number?",
      }),
    );
  });

  it("should include language_codes in updateConfiguration message", async () => {
    rt.updateConfiguration({ language_codes: ["en", "es"] });
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "UpdateConfiguration",
        language_codes: ["en", "es"],
      }),
    );
  });

  it("should send an empty language_codes array in updateConfiguration to clear steering", async () => {
    rt.updateConfiguration({ language_codes: [] });
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "UpdateConfiguration",
        language_codes: [],
      }),
    );
  });

  it("should send KeepAlive message on keepAlive()", async () => {
    rt.keepAlive();
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "KeepAlive",
      }),
    );
  });

  it("should include agent_context in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl =
      `${websocketBaseUrl}?token=123&sample_rate=16000` +
      `&agent_context=${encodeURIComponent("What is your account number?")}` +
      `&speech_model=u3-rt-pro`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "u3-rt-pro",
      agentContext: "What is your account number?",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include turn_left_pad_ms in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl =
      `${websocketBaseUrl}?token=123&sample_rate=16000` +
      `&speech_model=u3-rt-pro` +
      `&turn_left_pad_ms=1024`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "u3-rt-pro",
      turnLeftPadMs: 1024,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include turn_left_pad_ms in updateConfiguration message", async () => {
    rt.updateConfiguration({ turn_left_pad_ms: 1024 });
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "UpdateConfiguration",
        turn_left_pad_ms: 1024,
      }),
    );
  });

  it("should include voice_focus and voice_focus_threshold in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-streaming-english&voice_focus=near-field&voice_focus_threshold=0.5`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      voiceFocus: "near-field",
      voiceFocusThreshold: 0.5,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include mode in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=u3-rt-pro&mode=max_accuracy`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "u3-rt-pro",
      mode: "max_accuracy",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include mode=manual in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=assemblyai-stt-3-7-realtime-agent&mode=manual`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "assemblyai-stt-3-7-realtime-agent",
      mode: "manual",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it.each(["medical-v1", "veterinary-v1"] as const)(
    "should include domain=%s in connection URL",
    async (domain) => {
      await cleanup();
      WS.clean();

      server = new WS(websocketBaseUrl);
      rt = new StreamingTranscriber({
        websocketBaseUrl,
        token: "123",
        sampleRate: 16_000,
        speechModel: "universal-3-5-pro",
        domain,
      });
      onOpen = jest.fn();
      rt.on("open", onOpen);
      await connect(rt, server);

      expect(connectUrlParams(rt).get("domain")).toBe(domain);
    },
  );

  it("should include language_code in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=u3-rt-pro&language_code=es`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "u3-rt-pro",
      languageCode: "es",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include language_codes in connection URL", async () => {
    await cleanup();
    WS.clean();

    const languageCodes = ["en", "es"];
    const wsUrl =
      `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-3-5-pro` +
      `&language_codes=${encodeURIComponent(JSON.stringify(languageCodes))}`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-3-5-pro",
      languageCodes: ["en", "es"],
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it.each(["opus", "ogg_opus"] as const)(
    "should include %s encoding in connection URL",
    async (encoding) => {
      await cleanup();
      WS.clean();

      const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&encoding=${encoding}`;
      server = new WS(wsUrl);
      rt = new StreamingTranscriber({
        websocketBaseUrl,
        token: "123",
        sampleRate: 16_000,
        encoding,
      });
      onOpen = jest.fn();
      rt.on("open", onOpen);
      await connect(rt, server);
    },
  );

  it.each(["opus", "ogg_opus", "aac"] as const)(
    "should allow omitting sampleRate for %s encoding",
    async (encoding) => {
      await cleanup();
      WS.clean();

      const wsUrl = `${websocketBaseUrl}?token=123&encoding=${encoding}`;
      server = new WS(wsUrl);
      rt = new StreamingTranscriber({
        websocketBaseUrl,
        token: "123",
        encoding,
      });
      onOpen = jest.fn();
      rt.on("open", onOpen);
      await connect(rt, server);
    },
  );

  it("should throw when sampleRate is omitted for non-Opus encodings", () => {
    expect(
      () =>
        new StreamingTranscriber({
          websocketBaseUrl,
          token: "123",
        }),
    ).toThrow("`sampleRate` is required");
    expect(
      () =>
        new StreamingTranscriber({
          websocketBaseUrl,
          token: "123",
          encoding: "pcm_mulaw",
        }),
    ).toThrow("`sampleRate` is required");
  });

  it("should throw when sampleRate is omitted in dual-channel mode even with Opus", () => {
    expect(
      () =>
        new StreamingTranscriber({
          websocketBaseUrl,
          token: "123",
          encoding: "ogg_opus",
          channels: [{ name: "mic" }, { name: "system" }],
        }),
    ).toThrow("`sampleRate` is required");
  });

  it("should include whisper-rt speech model in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=whisper-rt`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "whisper-rt" as const,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await connect(rt, server);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("`whisper-rt` is deprecated"),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("should include universal-3-5-pro speech model in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-3-5-pro`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-3-5-pro" as const,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include universal-3-6-pro speech model in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-3-6-pro`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-3-6-pro" as const,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include universal-3-6 speech model in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-3-6`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-3-6" as const,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include assemblyai-stt-3-7-realtime speech model in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=assemblyai-stt-3-7-realtime`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "assemblyai-stt-3-7-realtime" as const,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should include assemblyai-stt-3-7-realtime-agent speech model in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=assemblyai-stt-3-7-realtime-agent`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "assemblyai-stt-3-7-realtime-agent" as const,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should parse speaker_label from turn event", async () => {
    const turnPromise = new Promise<{ speaker_label?: string }>((resolve) => {
      rt.on("turn", (event) => resolve(event));
    });
    server.send(
      JSON.stringify({
        type: "Turn",
        turn_order: 1,
        turn_is_formatted: true,
        end_of_turn: true,
        transcript: "hello",
        end_of_turn_confidence: 0.9,
        words: [],
        speaker_label: "A",
      }),
    );
    const turn = await turnPromise;
    expect(turn.speaker_label).toBe("A");
  });

  it("should include llm_gateway in connection URL", async () => {
    await cleanup();
    WS.clean();

    const llmGatewayConfig = {
      model: "claude-3-5-sonnet",
      messages: [
        { role: "system", content: "You are a helpful assistant." },
        { role: "user", content: "Hello" },
      ],
      max_tokens: 100,
    };

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&speech_model=universal-streaming-english&llm_gateway=${encodeURIComponent(JSON.stringify(llmGatewayConfig))}`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      llmGateway: llmGatewayConfig,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });

  it("should parse LLMGatewayResponse event", async () => {
    const llmResponsePromise = new Promise<{
      turn_order: number;
      transcript: string;
      data: unknown;
    }>((resolve) => {
      rt.on("llmGatewayResponse", (event) => resolve(event));
    });

    const llmResponseData = {
      type: "LLMGatewayResponse",
      turn_order: 1,
      transcript: "hello world",
      data: {
        response: "This is an LLM response",
        model: "claude-3-5-sonnet",
      },
    };

    server.send(JSON.stringify(llmResponseData));
    const response = await llmResponsePromise;
    expect(response.turn_order).toBe(1);
    expect(response.transcript).toBe("hello world");
    expect(response.data).toEqual({
      response: "This is an LLM response",
      model: "claude-3-5-sonnet",
    });
  });

  it("should parse and dispatch SpeakerRevision event", async () => {
    const revisionPromise = new Promise<{
      revisions: {
        turn_order: number;
        speaker_label?: string;
        words: { speaker?: string }[];
      }[];
    }>((resolve) => {
      rt.on("speakerRevision", (event) => resolve(event));
    });

    // One message per recluster resolve, carrying a list of revised turns.
    // Revision words use the same word schema as Turn.
    server.send(
      JSON.stringify({
        type: "SpeakerRevision",
        revisions: [
          {
            turn_order: 3,
            speaker_label: "B",
            words: [
              {
                start: 1000,
                end: 1200,
                confidence: 0.9,
                text: "hello",
                word_is_final: true,
                speaker: "B",
              },
              {
                start: 1210,
                end: 1400,
                confidence: 0.88,
                text: "world",
                word_is_final: true,
                speaker: "A",
              },
            ],
          },
          {
            turn_order: 7,
            speaker_label: "A",
            words: [],
          },
        ],
      }),
    );

    const event = await revisionPromise;
    expect(event.revisions.map((r) => r.turn_order)).toEqual([3, 7]);
    expect(event.revisions[0].speaker_label).toBe("B");
    expect(event.revisions[0].words.map((w) => w.speaker)).toEqual(["B", "A"]);
    expect(event.revisions[1].speaker_label).toBe("A");
    expect(event.revisions[1].words).toEqual([]);
  });

  it("rejects when the handshake times out (retries disabled)", async () => {
    await cleanup();
    WS.clean();
    server = new WS(websocketBaseUrl);

    // Connect but never send `Begin`; the attempt should time out and reject.
    const failing = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      connectTimeout: 30,
      maxConnectionRetries: 0,
    });
    await expect(failing.connect()).rejects.toThrow(/timed out/i);

    await reestablish();
  });

  it("does not retry a permanent auth failure", async () => {
    await cleanup();
    WS.clean();
    server = new WS(websocketBaseUrl);

    const failing = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      connectTimeout: 1000,
      maxConnectionRetries: 5,
      connectionRetryDelay: 0,
    });
    const connectPromise = failing.connect();
    await server.connected;
    // Server rejects the handshake with an auth close before `Begin`.
    server.close({
      code: 4001,
      reason: null as unknown as string,
      wasClean: false,
    });

    // Rejects with the auth error (code 4001) rather than retrying until a
    // timeout — proving the permanent-failure short-circuit.
    await expect(connectPromise).rejects.toMatchObject({ code: 4001 });

    await reestablish();
  });

  it("retries a transient handshake failure and then succeeds", async () => {
    await cleanup();
    WS.clean();
    server = new WS(websocketBaseUrl);

    // Drive the underlying mock-socket server per-connection: close the first
    // connection with a transient code (no `Begin`), then accept the retry by
    // sending `Begin`. Deterministic — no reliance on retry/connection timing.
    let connectionCount = 0;
    const mockServer = (
      server as unknown as {
        server: {
          on: (
            event: "connection",
            cb: (socket: {
              close: (options: {
                code: number;
                reason: string;
                wasClean: boolean;
              }) => void;
              send: (data: string) => void;
            }) => void,
          ) => void;
        };
      }
    ).server;
    mockServer.on("connection", (socket) => {
      connectionCount++;
      if (connectionCount === 1) {
        socket.close({ code: 1011, reason: "transient", wasClean: false });
      } else {
        socket.send(JSON.stringify(sessionBeginsMessage));
      }
    });

    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speechModel: "universal-streaming-english",
      connectTimeout: 1000,
      maxConnectionRetries: 2,
      connectionRetryDelay: 0,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);

    const begin = await rt.connect();

    expect(begin.type).toBe("Begin");
    expect(connectionCount).toBeGreaterThanOrEqual(2);
    expect(onOpen).toHaveBeenCalled();
    // Leaves rt/server connected for the shared afterEach cleanup.
  });

  it("should include encoding=aac in connection URL and allow omitting sampleRate", async () => {
    await cleanup();
    WS.clean();

    // AAC (ADTS) is self-describing, so sampleRate is omitted here — this also
    // guards that the constructor's sampleRate validation exempts aac.
    const wsUrl = `${websocketBaseUrl}?token=123&encoding=aac`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      encoding: "aac",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    const params = connectUrlParams(rt);
    expect(params.get("encoding")).toBe("aac");
    expect(params.has("sample_rate")).toBe(false);
  });

  it("should include session_heartbeat=true in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&session_heartbeat=true`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      sessionHeartbeat: true,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    expect(connectUrlParams(rt).get("session_heartbeat")).toBe("true");
  });

  it("should include session_heartbeat=false in connection URL when explicitly disabled", async () => {
    await cleanup();
    WS.clean();

    // Serialization uses `!== undefined`, so an explicit `false` is still emitted.
    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&session_heartbeat=false`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      sessionHeartbeat: false,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    expect(connectUrlParams(rt).get("session_heartbeat")).toBe("false");
  });

  it("should omit session_heartbeat from connection URL when unset", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    expect(connectUrlParams(rt).has("session_heartbeat")).toBe(false);
  });

  it("should parse and dispatch Heartbeat event", async () => {
    const handler = jest.fn();
    const heartbeatPromise = new Promise<{
      type: string;
      total_audio_received_ms: number;
      total_duration_ms: number;
      realtime_factor: number;
      max_speech_probability: number;
    }>((resolve) => {
      rt.on("heartbeat", (event) => {
        handler(event);
        resolve(event);
      });
    });

    const heartbeat = {
      type: "Heartbeat",
      total_audio_received_ms: 45000,
      total_duration_ms: 45205,
      realtime_factor: 0.9964,
      max_speech_probability: 0.999954,
    };

    server.send(JSON.stringify(heartbeat));

    const event = await heartbeatPromise;
    expect(handler).toHaveBeenCalledTimes(1);
    // snake_case wire payload is passed through verbatim.
    expect(event).toEqual(heartbeat);
  });

  it("should include session_heartbeat in updateConfiguration message", async () => {
    rt.updateConfiguration({ session_heartbeat: true });
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "UpdateConfiguration",
        session_heartbeat: true,
      }),
    );
  });

  it("should include acknowledge_silence=true in connection URL", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&acknowledge_silence=true`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      acknowledgeSilence: true,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    expect(connectUrlParams(rt).get("acknowledge_silence")).toBe("true");
  });

  it("should include acknowledge_silence=false in connection URL when explicitly disabled", async () => {
    await cleanup();
    WS.clean();

    // Serialization uses `!== undefined`, so an explicit `false` is still emitted.
    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000&acknowledge_silence=false`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      acknowledgeSilence: false,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    expect(connectUrlParams(rt).get("acknowledge_silence")).toBe("false");
  });

  it("should omit acknowledge_silence from connection URL when unset", async () => {
    await cleanup();
    WS.clean();

    const wsUrl = `${websocketBaseUrl}?token=123&sample_rate=16000`;
    server = new WS(wsUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    expect(connectUrlParams(rt).has("acknowledge_silence")).toBe(false);
  });

  it("should include resumable and resume_id in connection URL", async () => {
    await cleanup();
    WS.clean();

    server = new WS(websocketBaseUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speakerLabels: true,
      resumable: true,
      resumeId: "9b1f3c2e-0d4a-4c5b-8e6f-7a8b9c0d1e2f",
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    const params = connectUrlParams(rt);
    expect(params.get("resumable")).toBe("true");
    expect(params.get("resume_id")).toBe(
      "9b1f3c2e-0d4a-4c5b-8e6f-7a8b9c0d1e2f",
    );
  });

  it("should include resumable=false in connection URL when explicitly disabled", async () => {
    await cleanup();
    WS.clean();

    server = new WS(websocketBaseUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speakerLabels: true,
      resumable: false,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    expect(connectUrlParams(rt).get("resumable")).toBe("false");
    expect(connectUrlParams(rt).has("resume_id")).toBe(false);
  });

  it("should omit resumable and resume_id from connection URL when unset", async () => {
    await cleanup();
    WS.clean();

    server = new WS(websocketBaseUrl);
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      speakerLabels: true,
    });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);

    const params = connectUrlParams(rt);
    expect(params.has("resumable")).toBe(false);
    expect(params.has("resume_id")).toBe(false);
  });

  it.each([true, false, undefined])(
    "should surface Begin resumed=%s from connect() and the open event",
    async (resumed) => {
      await cleanup();
      WS.clean();

      server = new WS(websocketBaseUrl);
      rt = new StreamingTranscriber({
        websocketBaseUrl,
        token: "123",
        sampleRate: 16_000,
        speakerLabels: true,
        resumeId: "9b1f3c2e-0d4a-4c5b-8e6f-7a8b9c0d1e2f",
      });
      onOpen = jest.fn();
      rt.on("open", onOpen);

      const beginMessage =
        resumed === undefined
          ? sessionBeginsMessage
          : { ...sessionBeginsMessage, resumed };
      const connectPromise = rt.connect();
      await server.connected;
      server.send(JSON.stringify(beginMessage));
      const begin = await connectPromise;

      expect(begin.resumed).toBe(resumed);
      expect("resumed" in begin).toBe(resumed !== undefined);
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({ type: "Begin", id: "123" }),
      );
      expect(onOpen.mock.calls[0][0].resumed).toBe(resumed);
    },
  );

  it("should parse and dispatch Silence event", async () => {
    const handler = jest.fn();
    const silencePromise = new Promise<{
      type: string;
      start_ms: number;
      end_ms: number;
    }>((resolve) => {
      rt.on("silence", (event) => {
        handler(event);
        resolve(event);
      });
    });

    const silence = {
      type: "Silence",
      start_ms: 12000,
      end_ms: 13000,
    };

    server.send(JSON.stringify(silence));

    const event = await silencePromise;
    expect(handler).toHaveBeenCalledTimes(1);
    // snake_case wire payload is passed through verbatim.
    expect(event).toEqual(silence);
  });

  it("should include acknowledge_silence in updateConfiguration message", async () => {
    rt.updateConfiguration({ acknowledge_silence: true });
    await expect(server).toReceiveMessage(
      JSON.stringify({
        type: "UpdateConfiguration",
        acknowledge_silence: true,
      }),
    );
  });

  describe("updateConfiguration field names", () => {
    let warn: jest.SpyInstance;
    beforeEach(() => {
      warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => warn.mockRestore());

    it("should send mode", async () => {
      rt.updateConfiguration({ mode: "balanced" });
      await expect(server).toReceiveMessage(
        JSON.stringify({ type: "UpdateConfiguration", mode: "balanced" }),
      );
      expect(warn).not.toHaveBeenCalled();
    });

    it("should map camelCase names to their snake_case fields", async () => {
      rt.updateConfiguration({
        maxTurnSilence: 1500,
        endOfTurnConfidenceThreshold: 0.5,
        keytermsPrompt: ["AssemblyAI"],
        agentContext: "How can I help?",
        languageCodes: ["en"],
        continuousPartials: true,
        maxTurnDuration: 30000,
      });
      await expect(server).toReceiveMessage(
        JSON.stringify({
          type: "UpdateConfiguration",
          max_turn_silence: 1500,
          end_of_turn_confidence_threshold: 0.5,
          keyterms_prompt: ["AssemblyAI"],
          agent_context: "How can I help?",
          language_codes: ["en"],
          continuous_partials: true,
          max_turn_duration: 30000,
        }),
      );
      expect(warn).not.toHaveBeenCalled();
    });

    it("should map camelCase minTurnSilence and the deprecated minEndOfTurnSilenceWhenConfident", async () => {
      rt.updateConfiguration({ minTurnSilence: 300 });
      await expect(server).toReceiveMessage(
        JSON.stringify({ type: "UpdateConfiguration", min_turn_silence: 300 }),
      );
      rt.updateConfiguration({ minEndOfTurnSilenceWhenConfident: 200 });
      await expect(server).toReceiveMessage(
        JSON.stringify({ type: "UpdateConfiguration", min_turn_silence: 200 }),
      );
    });

    it("should send the snake_case value when both names differ", async () => {
      rt.updateConfiguration({ maxTurnSilence: 1500, max_turn_silence: 900 });
      await expect(server).toReceiveMessage(
        JSON.stringify({ type: "UpdateConfiguration", max_turn_silence: 900 }),
      );
      rt.updateConfiguration({ max_turn_silence: 900, maxTurnSilence: 1500 });
      await expect(server).toReceiveMessage(
        JSON.stringify({ type: "UpdateConfiguration", max_turn_silence: 900 }),
      );
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls[0][0]).toContain("`max_turn_silence`");
    });

    it("should not warn when both names agree", async () => {
      rt.updateConfiguration({ maxTurnSilence: 900, max_turn_silence: 900 });
      await expect(server).toReceiveMessage(
        JSON.stringify({ type: "UpdateConfiguration", max_turn_silence: 900 }),
      );
      expect(warn).not.toHaveBeenCalled();
    });

    it("should send unrecognized keys unchanged and warn", async () => {
      const config = { max_turn_silence: 900, futureField: 1 };
      rt.updateConfiguration(config);
      await expect(server).toReceiveMessage(
        JSON.stringify({
          type: "UpdateConfiguration",
          max_turn_silence: 900,
          futureField: 1,
        }),
      );
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("unrecognized futureField");
    });

    it("should warn that format_turns cannot change mid-stream", async () => {
      rt.updateConfiguration({ formatTurns: true });
      await expect(server).toReceiveMessage(
        JSON.stringify({ type: "UpdateConfiguration", format_turns: true }),
      );
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain(
        "format_turns cannot be changed mid-stream",
      );
    });
  });
});
