jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import { StreamingTranscriber } from "../../src";

const websocketBaseUrl = "wss://localhost:4309/v3/ws";
const begin = JSON.stringify({ type: "Begin", id: "123", expires_at: 1 });

describe("dual-channel audio cut out of a byte stream", () => {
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
        }
      });
    });
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      channels: [{ name: "mic" }, { name: "system" }],
    });
    await rt.connect();
  });

  afterEach(async () => {
    await rt.close(false);
    WS.clean();
  });

  const samples = Int16Array.from({ length: 1600 }, (_, i) => i * 2);
  const bytes = new Uint8Array(samples.buffer);
  /** `samples` mixed with silence. */
  const mixed = Array.from({ length: 1600 }, (_, i) => i);

  async function sent() {
    rt.sendAudio(new Int16Array(1600), { channel: "system" });
    await new Promise((resolve) => setTimeout(resolve, 120));
    return received;
  }

  it("takes a chunk that starts at an odd offset", async () => {
    // As a message received from a WebSocket does: it is a view into the bytes
    // read from the network.
    const chunk = new Uint8Array(new ArrayBuffer(bytes.length + 1), 1);
    chunk.set(bytes);

    rt.sendAudio(chunk, { channel: "mic" });

    expect(await sent()).toEqual(mixed);
  });

  it.each([
    ["a view", (chunk: Uint8Array) => chunk],
    ["an ArrayBuffer", (chunk: Uint8Array) => chunk.slice().buffer],
  ])("puts a sample back together that two chunks share: %s", async (_, of) => {
    for (let i = 0; i < bytes.length; i += 641) {
      rt.sendAudio(of(bytes.subarray(i, i + 641)), { channel: "mic" });
    }

    expect(await sent()).toEqual(mixed);
  });
});
