import { TransformStream } from "stream/web";
jest.mock("ws", () => require("./mocks/ws"));
import WS from "jest-websocket-mock";
import fetchMock from "jest-fetch-mock";
import { AssemblyAI, RealtimeTranscriber } from "../../src";
import {
  RealtimeError,
  RealtimeErrorType,
  RealtimeErrorMessages,
} from "../../src/utils/errors/realtime";

import { createClient, defaultApiKey, requestMatches } from "./utils";

fetchMock.enableMocks();

const apiKey = defaultApiKey;
const token = "123";
const realtimeUrl = "wss://localhost:1234";
const sessionBeginsMessage = {
  message_type: "SessionBegins",
  session_id: "123",
  expires_at: "2023-09-14T03:37:11.516967",
};
const sessionInformationMessage = {
  message_type: "SessionInformation",
  audio_duration_seconds: 232.192,
};
const sessionTerminatedMessage = {
  message_type: "SessionTerminated",
};
let server: WS;
let aai: AssemblyAI;
let rt: RealtimeTranscriber;
let onOpen: jest.Mock;

async function connect(rt: RealtimeTranscriber, server: WS) {
  const connectPromise = rt.connect();
  await server.connected;
  server.send(JSON.stringify(sessionBeginsMessage));
  await connectPromise;
}
async function close(rt: RealtimeTranscriber, server: WS) {
  const closePromise = rt.close();
  server.send(JSON.stringify(sessionTerminatedMessage));
  await closePromise;
  await server.closed;
}

describe("realtime", () => {
  beforeEach(async () => {
    server = new WS(realtimeUrl);
    aai = createClient();
    rt = aai.realtime.transcriber({ realtimeUrl });
    onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
  });
  afterEach(async () => await cleanup());

  async function cleanup() {
    await close(rt, server);
    WS.clean();
  }

  it("fails without API key and token", async () => {
    expect(() => new RealtimeTranscriber({ apiKey: "" })).toThrowError(
      "API key or temporary token is required.",
    );
  });

  it("fails on redundant connection", async () => {
    await expect(async () => await rt.connect()).rejects.toThrowError(
      "Already connected",
    );
  });

  it("fails with no websocket URL", async () => {
    const rt = new RealtimeTranscriber({
      apiKey,
      realtimeUrl: "https://api.assemblyai.com",
    });
    await expect(async () => await rt.connect()).rejects.toThrowError(
      "Invalid protocol, must be wss",
    );
  });

  it("rejects connect() when the handshake times out", async () => {
    const timeoutUrl = "wss://localhost:9990";
    const timeoutServer = new WS(timeoutUrl);
    const rtNew = new RealtimeTranscriber({
      realtimeUrl: timeoutUrl,
      apiKey,
    });

    const connectPromise = rtNew.connect({ timeout: 10 });
    await timeoutServer.connected;

    await expect(connectPromise).rejects.toThrow(
      "Realtime connection timed out after 10ms",
    );
    await timeoutServer.closed;
    WS.clean();
  });

  it("rejects connect() and cleans up on a pre-session protocol error", async () => {
    const errorUrl = "wss://localhost:9989";
    const errorServer = new WS(errorUrl);
    const onError = jest.fn();
    const rtNew = new RealtimeTranscriber({ realtimeUrl: errorUrl, apiKey });
    rtNew.on("error", onError);

    const connectPromise = rtNew.connect({ timeout: 1_000 });
    await errorServer.connected;
    errorServer.send(JSON.stringify({ error: "Not Authorized" }));

    await expect(connectPromise).rejects.toThrow("Not Authorized");
    expect(onError).toHaveBeenCalledWith(expect.any(RealtimeError));

    // The failed socket is discarded, so a later connection is allowed.
    WS.clean();
    const retryServer = new WS(errorUrl);
    await connect(rtNew, retryServer);
    await close(rtNew, retryServer);
    WS.clean();
  });

  // Regression: connect() must reject when a WebSocket error
  // fires before SessionBegins instead of hanging indefinitely.
  it("rejects connect() when WebSocket errors before SessionBegins", async () => {
    const errorUrl = "wss://localhost:9991";
    const errorServer = new WS(errorUrl);
    const rtNew = new RealtimeTranscriber({ realtimeUrl: errorUrl, apiKey });

    const connectPromise = rtNew.connect();
    await errorServer.connected;

    // Simulate a network error before the server sends SessionBegins.
    errorServer.error({
      code: 0,
      reason: "Connection refused",
      wasClean: false,
    });

    await expect(connectPromise).rejects.toThrow();
    WS.clean();
  });

  // After a failed connect(), this.socket must be dropped so retrying does
  // not throw "Already connected".
  it("allows reconnecting after connect() fails", async () => {
    const errorUrl = "wss://localhost:9992";
    const errorServer = new WS(errorUrl);
    const rtNew = new RealtimeTranscriber({ realtimeUrl: errorUrl, apiKey });

    const firstConnect = rtNew.connect();
    await errorServer.connected;
    errorServer.error({
      code: 0,
      reason: "Connection refused",
      wasClean: false,
    });
    await expect(firstConnect).rejects.toThrow();
    WS.clean();

    // Reconnecting should not throw "Already connected"
    const retryServer = new WS(errorUrl);
    await connect(rtNew, retryServer);
    await close(rtNew, retryServer);
    WS.clean();
  });

  // After SessionBegins, onerror must only fire the error listener — the
  // already-resolved connect() promise must not be double-rejected.
  it("does not reject an already-resolved connect() on subsequent errors", async () => {
    // `rt` is already connected by beforeEach; further errors fire listener only.
    const onError = jest.fn();
    rt.on("error", onError);

    server.error({ code: 0, reason: "Post-handshake error", wasClean: false });

    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });

  it("fails to send audio with closed websocket", async () => {
    await close(rt, server);
    expect(() => rt.sendAudio(new ArrayBuffer(8))).toThrow(
      "Socket is not open for communication",
    );
  });

  it("creates service with override URL", async () => {
    cleanup();
    const baseUrlOverride = "wss://localhost:1235";
    const server = new WS(baseUrlOverride);
    const aai = new AssemblyAI({ apiKey });
    const rt = aai.realtime.transcriber({
      realtimeUrl: baseUrlOverride,
      token,
    });
    await connect(rt, server);
    await server.connected;
    await close(rt, server);
  });

  it("creates service with token", async () => {
    const realtimeUrl = "wss://localhost:5678";
    const server = new WS(realtimeUrl);
    const aai = createClient();
    const rt = aai.realtime.transcriber({ realtimeUrl, token });
    await connect(rt, server);
    await close(rt, server);
  });

  it("creates service with API key", async () => {
    const realtimeUrl = "wss://localhost:5678";
    const server = new WS(realtimeUrl);
    const aai = createClient();
    const rt = aai.realtime.transcriber({ realtimeUrl, apiKey: "123" });
    await connect(rt, server);
    await close(rt, server);
  });

  it("receives open event", () => {
    expect(onOpen).toHaveBeenCalled();
  });

  it("receives closed event", async () => {
    const onClose = jest.fn();
    rt.on("close", onClose);
    server.close();
    expect(onClose).toHaveBeenCalled();
  });

  it("closes without SessionTerminated", async () => {
    const realtimeUrl = "wss://localhost:5678";
    const server = new WS(realtimeUrl);
    const aai = createClient();
    const rt = aai.realtime.transcriber({ realtimeUrl, apiKey: "123" });
    await connect(rt, server);
    await rt.close(false);
    await server.closed;
  });

  it("can send audio", async () => {
    const data = new ArrayBuffer(8);
    rt.sendAudio(data);
    await expect(server).toReceiveMessage(data);
  });

  it("can send audio using stream", async () => {
    const stream = new TransformStream<Buffer, Buffer>();
    const writer = stream.writable.getWriter();
    stream.readable.pipeTo(rt.stream());
    await writer.ready;
    const data = Buffer.alloc(5_000);
    writer.write(data);
    await expect(server).toReceiveMessage(data);
  });

  it("creates service with EndUtteranceSilenceThreshold", async () => {
    const realtimeUrl = "wss://localhost:5678";
    const server = new WS(realtimeUrl);
    const aai = createClient();
    const rt = aai.realtime.transcriber({
      realtimeUrl,
      apiKey: "123",
      endUtteranceSilenceThreshold: 500,
    });
    await connect(rt, server);
    await expect(server).toReceiveMessage(
      `{"end_utterance_silence_threshold":500}`,
    );
    await close(rt, server);
  });

  it("can set EndUtteranceSilenceThreshold", async () => {
    rt.configureEndUtteranceSilenceThreshold(500);
    await expect(server).toReceiveMessage(
      `{"end_utterance_silence_threshold":500}`,
    );
  });

  it("can set forceEndUtterance", async () => {
    rt.forceEndUtterance();
    await expect(server).toReceiveMessage(`{"force_end_utterance":true}`);
  });

  it("can receive transcript", () => {
    const data = {
      created: "2023-09-14T03:37:11.516967",
      text: "Hello world",
      message_type: "FinalTranscript",
    };
    const onTranscript = jest.fn();
    rt.on("transcript", onTranscript);
    server.send(JSON.stringify(data));
    expect(onTranscript).toHaveBeenCalledWith({
      ...data,
      created: new Date(data.created),
    });
  });

  it("can receive partial transcript", () => {
    const data = {
      created: "2023-09-14T03:37:11.516967",
      text: "Hello world",
      message_type: "PartialTranscript",
    };
    const onTranscript = jest.fn();
    rt.on("transcript.partial", onTranscript);
    server.send(JSON.stringify(data));
    expect(onTranscript).toHaveBeenCalledWith({
      ...data,
      created: new Date(data.created),
    });
  });

  it("can receive final transcript", () => {
    const data = {
      created: "2023-09-14T03:37:11.516967",
      text: "Hello world",
      message_type: "FinalTranscript",
    };
    const onTranscript = jest.fn();
    rt.on("transcript.final", onTranscript);
    server.send(JSON.stringify(data));
    expect(onTranscript).toHaveBeenCalledWith({
      ...data,
      created: new Date(data.created),
    });
  });

  it("can receive session begins", async () => {
    const realtimeUrl = "wss://localhost:5678";
    const server = new WS(realtimeUrl);
    const aai = createClient();
    const rt = aai.realtime.transcriber({ realtimeUrl, apiKey: "123" });
    const onOpen = jest.fn();
    rt.on("open", onOpen);
    await connect(rt, server);
    expect(onOpen).toHaveBeenCalledWith({
      sessionId: sessionBeginsMessage.session_id,
      expiresAt: new Date(sessionBeginsMessage.expires_at),
    });
  });

  it("receives WebSocket error", () => {
    const onError = jest.fn();
    rt.on("error", onError);
    server.error({
      code: 0,
      reason: "Some WebSocket issue",
      wasClean: false,
    });
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });

  it("receives realtime error message", () => {
    const error = {
      error: "my_error",
    };
    const onError = jest.fn();
    rt.on("error", onError);
    server.send(JSON.stringify(error));
    expect(onError).toHaveBeenCalledWith(new RealtimeError(error.error));
  });

  it("receives close event", () => {
    const onClose = jest.fn();
    rt.on("close", onClose);
    server.close({
      code: RealtimeErrorType.AudioTooLong,
      reason: null as unknown as string,
      wasClean: false,
    });
    expect(onClose).toHaveBeenCalledWith(
      RealtimeErrorType.AudioTooLong,
      RealtimeErrorMessages[RealtimeErrorType.AudioTooLong],
    );
  });

  it("can receive session information", async () => {
    const onSessionInformation = jest.fn();
    rt.on("session_information", onSessionInformation);
    server.send(JSON.stringify(sessionInformationMessage));
    expect(onSessionInformation).toHaveBeenCalledWith({
      message_type: sessionInformationMessage.message_type,
      audio_duration_seconds: sessionInformationMessage.audio_duration_seconds,
    });
  });

  it("can create a token", async () => {
    fetchMock.doMock();
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/realtime/token", method: "POST" }),
      JSON.stringify({ token: "123" }),
    );
    const token = await aai.realtime.createTemporaryToken({ expires_in: 480 });
    expect(token).toEqual("123");
    fetchMock.resetMocks();
  });
});
