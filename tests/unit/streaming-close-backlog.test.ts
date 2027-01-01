jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import { StreamingTranscriber } from "../../src";

const websocketBaseUrl = "wss://localhost:4302/v3/ws";
const begin = JSON.stringify({ type: "Begin", id: "123", expires_at: 1 });
const termination = {
  type: "Termination",
  audio_duration_seconds: 10,
  session_duration_seconds: 9,
};

type Params = ConstructorParameters<typeof StreamingTranscriber>[0];

describe("close() after audio sent faster than real time", () => {
  let server: WS;
  let warn: jest.SpyInstance;
  let events: string[];

  beforeEach(() => {
    events = [];
    server = new WS(websocketBaseUrl);
    server.on("connection", (socket) => socket.send(begin));
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    warn.mockRestore();
    WS.clean();
  });

  async function connected(params: Partial<Params> = {}) {
    const rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      ...params,
    });
    await rt.connect();
    rt.on("error", ({ message }) => events.push(`error: ${message}`));
    rt.on("close", (code, reason) => events.push(`close: ${code} ${reason}`));
    jest.useFakeTimers();
    return rt;
  }

  /** The seconds after which `closing` resolves. */
  async function secondsUntil(closing: Promise<unknown>) {
    let resolved = false;
    void closing.then(() => (resolved = true));
    for (let s = 0; s <= 60; s++) {
      await jest.advanceTimersByTimeAsync(0);
      if (resolved) return s;
      await jest.advanceTimersByTimeAsync(1000);
    }
    return Infinity;
  }

  it("waits for the turns of the audio the server still works off", async () => {
    const rt = await connected();
    for (let i = 0; i < 100; i++) rt.sendAudio(new ArrayBuffer(3200)); // 10 s

    const closing = rt.close();
    setTimeout(() => server.send(JSON.stringify(termination)), 9000);

    expect(await secondsUntil(closing)).toBe(9);
    await expect(closing).resolves.toEqual(termination);
    expect(events).toEqual(["close: 1000 Session ended"]);
  });

  it("waits for the turns of dual-channel audio", async () => {
    const rt = await connected({ channels: [{ name: "a" }, { name: "b" }] });
    for (const channel of ["a", "b"]) {
      rt.sendAudio(new ArrayBuffer(320_000), { channel }); // 10 s
    }

    const closing = rt.close();
    setTimeout(() => server.send(JSON.stringify(termination)), 9000);

    expect(await secondsUntil(closing)).toBe(9);
  });

  it.each<[string, Partial<Params>, number, number]>([
    ["no audio", {}, 0, 5],
    ["10 s of PCM", {}, 320_000, 15],
    ["10 s of mu-law", { encoding: "pcm_mulaw", sampleRate: 8000 }, 80_000, 15],
    ["compressed audio", { encoding: "aac" }, 80_000, 5],
  ])("gives up on a silent server: %s", async (_, params, bytes, seconds) => {
    const rt = await connected(params);
    if (bytes) rt.sendAudio(new ArrayBuffer(bytes));

    const closing = rt.close();

    expect(await secondsUntil(closing)).toBe(seconds);
    await expect(closing).resolves.toBeUndefined();
    const message = `The last turns may be missing: the server did not end the session within ${seconds}000ms of close()`;
    expect(events).toEqual([
      `error: ${message}`,
      "close: 1000 Closed by the client",
    ]);
    expect(warn).toHaveBeenCalledWith(message);
  });

  it("counts the time since the audio was sent", async () => {
    const rt = await connected();
    rt.sendAudio(new ArrayBuffer(320_000));
    await jest.advanceTimersByTimeAsync(20_000);

    expect(await secondsUntil(rt.close())).toBe(5);
  });

  it("adds the audio to a terminationTimeout that was given", async () => {
    const rt = await connected();
    rt.sendAudio(new ArrayBuffer(320_000));

    expect(await secondsUntil(rt.close(true, 2000))).toBe(12);
  });

  it("waits without a limit for 0 and Infinity", async () => {
    for (const terminationTimeout of [0, Infinity]) {
      const rt = await connected();
      const closing = rt.close(true, terminationTimeout);
      setTimeout(() => server.send(JSON.stringify(termination)), 50_000);

      expect(await secondsUntil(closing)).toBe(50);
      jest.useRealTimers();
    }
  });

  it("does not report missing turns when a second close() ended the session", async () => {
    const rt = await connected();
    const first = rt.close().catch(() => undefined);
    const second = rt.close();
    server.send(JSON.stringify(termination));

    await expect(second).resolves.toEqual(termination);
    await secondsUntil(first);
    expect(warn).not.toHaveBeenCalled();

    // The instance can be used again, and its next session has no error.
    jest.useRealTimers();
    rt.on("error", ({ message }) => events.push(`error: ${message}`));
    await rt.connect();
    await rt.close(false);
    expect(events).toEqual(["close: 1000 Session ended"]);
  });

  it("lets the error listener call close()", async () => {
    const rt = await connected();
    let nested: Promise<unknown> | undefined;
    rt.on("error", () => {
      events.push("error");
      nested = rt.close();
    });

    expect(await secondsUntil(rt.close())).toBe(5);

    await expect(nested).resolves.toBeUndefined();
    expect(events).toEqual(["error", "close: 1000 Closed by the client"]);
  });
});
