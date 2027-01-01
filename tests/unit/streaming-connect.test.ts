jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import { StreamingTranscriber } from "../../src";

const websocketBaseUrl = "wss://localhost:4301/v3/ws";
const begin = JSON.stringify({ type: "Begin", id: "123", expires_at: 1 });

type Params = ConstructorParameters<typeof StreamingTranscriber>[0];

const transcriber = (params: Partial<Params> = {}) =>
  new StreamingTranscriber({
    websocketBaseUrl,
    token: "123",
    sampleRate: 16_000,
    ...params,
  });

describe("streaming connect()", () => {
  let server: WS;
  let connections: number;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    connections = 0;
    server = new WS(websocketBaseUrl);
    server.on("connection", () => connections++);
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    warn.mockRestore();
    WS.clean();
  });

  describe("timeout", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    const beginAfter = (ms: number) =>
      server.on("connection", (socket) => {
        setTimeout(() => socket.send(begin), ms);
      });

    it("lets a caller far from the server connect", async () => {
      beginAfter(2500);
      const connecting = transcriber().connect();

      await jest.advanceTimersByTimeAsync(2600);

      await expect(connecting).resolves.toMatchObject({ id: "123" });
      expect(connections).toBe(1);
    });

    it("gives up on a server that never answers, and says why", async () => {
      const outcome = transcriber()
        .connect()
        .catch((error: Error) => error.message);

      // Three attempts, 500 ms apart
      await jest.advanceTimersByTimeAsync(3 * 3000 + 2 * 500 + 50);

      await expect(outcome).resolves.toBe(
        "Streaming connection timed out after 3000ms",
      );
      expect(connections).toBe(3);
    });

    it.each([0, Infinity, 2 ** 31])(
      "%d does not fail at once",
      async (connectTimeout) => {
        beginAfter(60_000);
        const connecting = transcriber({ connectTimeout }).connect();

        await jest.advanceTimersByTimeAsync(60_100);

        await expect(connecting).resolves.toMatchObject({ id: "123" });
        expect(connections).toBe(1);
      },
    );
  });

  it.each([
    [1008, "Unauthorized Connection: Invalid API key", 1],
    [3006, "User Input Validation Error: Invalid 'sample_rate'", 1],
    [1008, "Unauthorized Connection: Too many concurrent sessions", 3],
    [1011, "Error authenticating connection", 3],
    [3005, "Session Cancelled: An error occurred", 3],
  ])("refused with %d %s: tries %d time(s)", async (code, error, tries) => {
    server.on("connection", (socket) => {
      socket.send(JSON.stringify({ type: "Error", error_code: code, error }));
      socket.close({
        code,
        reason: "See Error message for details",
        wasClean: true,
      });
    });

    await expect(
      transcriber({ connectionRetryDelay: 0 }).connect(),
    ).rejects.toMatchObject({ message: error, code, retryable: tries > 1 });

    expect(connections).toBe(tries);
  });

  it("detaches from a browser's socket it gave up", () => {
    // A browser's WebSocket has no removeAllListeners(), and reports the
    // aborted handshake after close() has returned.
    const listener = jest.fn();
    const socket = {
      onmessage: listener,
      onerror: listener,
      onclose: listener,
      close: jest.fn(),
    };
    const rt = transcriber() as unknown as {
      socket?: typeof socket;
      discardPendingSocket(): void;
    };
    rt.socket = socket;

    rt.discardPendingSocket();

    expect(socket).toMatchObject({
      onmessage: null,
      onerror: null,
      onclose: null,
    });
    expect(socket.close).toHaveBeenCalledTimes(1);
  });
});
