jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import { StreamingTranscriber } from "../../src";

const websocketBaseUrl = "wss://localhost:4304/v3/ws";
const begin = JSON.stringify({ type: "Begin", id: "123", expires_at: 1 });
const lost = "Connection lost: no answer to WebSocket pings";

type PingableSocket = {
  pings: number;
  answersPings: boolean;
  pongListener: () => void;
};

const MockSocket = (
  jest.requireMock("ws") as {
    default: { prototype: { ping?: () => void } };
  }
).default;

describe("a streaming connection that dies without being closed", () => {
  let server: WS;
  let rt: StreamingTranscriber;
  let events: string[];

  const socket = () => (rt as unknown as { socket: PingableSocket }).socket;

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    server = new WS(websocketBaseUrl);
    server.on("connection", (client) => client.send(begin));
    await connect();
  });

  afterEach(async () => {
    await rt.close(false);
    jest.restoreAllMocks();
    jest.useRealTimers();
    WS.clean();
  });

  async function connect() {
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
    });
    events = [];
    rt.on("error", (error) => {
      const { code } = error as Error & { code?: number };
      events.push(`error ${code}: ${error.message}`);
    });
    rt.on("close", (code, reason) => events.push(`close ${code}: ${reason}`));
    const connecting = rt.connect();
    await jest.advanceTimersByTimeAsync(50);
    await connecting;
  }

  /** Sends audio in real time. */
  async function speak(seconds: number) {
    for (let i = 0; i < seconds * 10 && events.length === 0; i++) {
      rt.sendAudio(new ArrayBuffer(3200));
      await jest.advanceTimersByTimeAsync(100);
    }
  }

  it("ends with an error and a close after 20 to 30 s, also while audio is sent", async () => {
    await speak(15);
    socket().answersPings = false;

    await speak(20);
    expect(events).toEqual([]);

    await speak(10);
    expect(events).toEqual([`error 1006: ${lost}`, `close 1006: ${lost}`]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("ends a close() that waits without a limit", async () => {
    socket().answersPings = false;
    const closing = rt.close(true, 0);

    await jest.advanceTimersByTimeAsync(30_000);

    await expect(closing).resolves.toBeUndefined();
    expect(events).toEqual([`error 1006: ${lost}`, `close 1006: ${lost}`]);
  });

  it("goes on while the API answers pings", async () => {
    await jest.advanceTimersByTimeAsync(600_000);

    expect(socket().pings).toBe(60);
    expect(events).toEqual([]);
  });

  it("counts any message as an answer", async () => {
    socket().answersPings = false;

    for (let i = 0; i < 5; i++) {
      await jest.advanceTimersByTimeAsync(20_000);
      server.send(JSON.stringify({ type: "Heartbeat" }));
    }

    expect(events).toEqual([]);
  });

  it("pings between audio sent at once, which a slow uplink takes its time for", async () => {
    // 60 s of audio. The answers come as the uplink gets through with it.
    socket().answersPings = false;
    for (let i = 0; i < 60; i++) rt.sendAudio(new ArrayBuffer(32_000));
    expect(socket().pings).toBe(12);

    for (let i = 0; i < 12; i++) {
      await jest.advanceTimersByTimeAsync(5000);
      socket().pongListener();
    }

    expect(events).toEqual([]);
  });

  it("stops pinging after close()", async () => {
    await rt.close(false);
    await jest.advanceTimersByTimeAsync(50); // the mock's closing handshake

    expect(events).toEqual(["close 1000: Closed by the client"]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("leaves a socket that cannot ping alone, as in a browser", async () => {
    await rt.close(false);
    const { ping } = MockSocket.prototype;
    MockSocket.prototype.ping = undefined;
    try {
      await connect();
    } finally {
      MockSocket.prototype.ping = ping;
    }

    await jest.advanceTimersByTimeAsync(60_000);

    expect(events).toEqual([]);
  });
});
