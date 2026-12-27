jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import { StreamingTranscriber } from "../../src";

const websocketBaseUrl = "wss://localhost:4303/v3/ws";
const begin = JSON.stringify({ type: "Begin", id: "123", expires_at: 1 });

const SAMPLE_RATE = 16_000;
const audio = (seconds: number, value: number) =>
  new Int16Array(seconds * SAMPLE_RATE).fill(value);

describe("a dual-channel input that stops delivering", () => {
  let rt: StreamingTranscriber;
  let received: number[];

  beforeEach(async () => {
    const server = new WS(websocketBaseUrl);
    received = [];
    server.on("connection", (socket) => {
      socket.send(begin);
      socket.on("message", (data) => {
        if (typeof data !== "string") {
          received.push(...new Int16Array(data as unknown as ArrayBuffer));
        } else if (JSON.parse(data).type === "Terminate") {
          socket.send(JSON.stringify({ type: "Termination" }));
        }
      });
    });
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: SAMPLE_RATE,
      channels: [{ name: "mic" }, { name: "system" }],
    });
    await rt.connect();
    jest.useFakeTimers();
  });

  afterEach(async () => {
    await rt.close(false);
    jest.useRealTimers();
    WS.clean();
  });

  const wait = (seconds: number) =>
    jest.advanceTimersByTimeAsync(Math.round(seconds * 1000));

  /** Sends chunks of 100 ms in real time. */
  async function speak(seconds: number, channels: string[]) {
    for (let i = 0; i < seconds * 10; i++) {
      for (const channel of channels) {
        rt.sendAudio(audio(0.1, 1000), { channel });
      }
      await wait(0.1);
    }
  }

  /**
   * What was mixed, as [seconds, value]. Both channels say 1000, so 1000 is
   * both of them at once and 500 is one of them with silence.
   */
  function mix() {
    const runs: [number, number][] = [];
    for (const value of received) {
      const last = runs[runs.length - 1];
      if (last?.[1] === value) last[0]++;
      else runs.push([1, value]);
    }
    return runs.map(([samples, value]) => [samples / SAMPLE_RATE, value]);
  }

  it.each(["mic", "system"])("lets %s go on alone", async (channel) => {
    await speak(3, [channel]);

    expect(mix()).toEqual([[3, 500]]);
  });

  it("goes on in step when the input comes back", async () => {
    await speak(1, ["mic", "system"]);
    await speak(3, ["mic"]);
    await speak(1, ["mic", "system"]);

    expect(mix()).toEqual([
      [1, 1000],
      [3, 500],
      [1, 1000],
    ]);
  });

  it("keeps audio that arrives late, and does not fall behind", async () => {
    await speak(2, ["mic"]);
    rt.sendAudio(audio(2, 1000), { channel: "system" });
    await speak(1, ["mic", "system"]);
    // 2 s of each alone, and 1 s of both.
    expect(received.length / SAMPLE_RATE).toBe(5);

    // And another stop is noticed as fast as the first.
    await speak(1, ["mic"]);
    expect(received.length / SAMPLE_RATE).toBe(6);
  });

  it("waits for audio that is less than 500 ms late", async () => {
    await speak(0.4, ["mic"]);
    expect(received).toEqual([]);
    rt.sendAudio(audio(0.4, 1000), { channel: "system" });
    await wait(0.1);

    expect(mix()).toEqual([[0.4, 1000]]);
  });

  it("waits for the next chunk of an input with long chunks", async () => {
    for (let i = 0; i < 5; i++) {
      rt.sendAudio(audio(1, 1000), { channel: "mic" });
      await wait(0.7);
      rt.sendAudio(audio(1, 1000), { channel: "system" });
      await wait(0.3);
    }

    expect(mix()).toEqual([[5, 1000]]);
  });

  it("runs ahead of an input no further than time does", async () => {
    // One recording is sent at once, the other one 2 s later.
    for (let i = 0; i < 100; i++) {
      rt.sendAudio(audio(0.1, 1000), { channel: "mic" });
    }
    await wait(2);
    rt.sendAudio(audio(10, 1000), { channel: "system" });
    await wait(0.1);

    const [[alone], [together]] = mix();
    expect(alone).toBeLessThanOrEqual(2.5);
    expect(together).toBe(10 - alone);
  });

  it("sends the rest of the longer channel on close", async () => {
    rt.sendAudio(audio(1, 1000), { channel: "mic" });
    rt.sendAudio(audio(0.5, 1000), { channel: "system" });
    const closing = rt.close();
    await wait(0.1);
    await closing;

    expect(mix()).toEqual([
      [0.5, 1000],
      [0.5, 500],
    ]);
  });
});
