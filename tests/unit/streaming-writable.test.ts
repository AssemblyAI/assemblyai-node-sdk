jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import { StreamingTranscriber } from "../../src";

const websocketBaseUrl = "wss://localhost:4305/v3/ws";
const begin = JSON.stringify({ type: "Begin", id: "123", expires_at: 1 });

type Params = ConstructorParameters<typeof StreamingTranscriber>[0];

describe("StreamingTranscriber.stream()", () => {
  let rt: StreamingTranscriber;
  let received: Uint8Array[];

  beforeEach(() => {
    received = [];
    const server = new WS(websocketBaseUrl);
    server.on("connection", (socket) => {
      socket.send(begin);
      socket.on("message", (data) => {
        if (typeof data !== "string") {
          received.push(new Uint8Array(data as unknown as ArrayBuffer));
        }
      });
    });
  });

  afterEach(async () => {
    await rt.close(false);
    WS.clean();
  });

  async function connected(params: Partial<Params> = {}) {
    rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
      ...params,
    });
    await rt.connect();
    return rt.stream().getWriter();
  }

  /** Writes the chunks, and returns the sizes of the messages sent. */
  async function pipe(chunks: Uint8Array[], params?: Partial<Params>) {
    const writer = await connected(params);
    for (const chunk of chunks) await writer.write(chunk);
    await writer.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    return received.map((message) => message.length);
  }

  /** `count` chunks of `size` bytes that count up from 1 to 251. */
  const audio = (size: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      Uint8Array.from({ length: size }, (_, j) => ((i * size + j) % 251) + 1),
    );

  /** That the messages carry the chunks' bytes, then silence. */
  function expectSent(chunks: Uint8Array[], silence = 0) {
    const sent = Buffer.concat(received);
    const expected = Buffer.concat(chunks);
    expect(sent.subarray(0, expected.length).equals(expected)).toBe(true);
    const rest = [...sent.subarray(expected.length)];
    expect(rest).toEqual(rest.map(() => silence));
  }

  it("splits the 64 KB chunks of a file, 2048 ms each", async () => {
    const chunks = audio(65_536, 2);
    expect(await pipe(chunks)).toEqual([
      32_000, 32_000, 1536, 32_000, 32_000, 1536,
    ]);
    expectSent(chunks);
  });

  it("joins the 128 samples of an AudioWorklet, 8 ms each", async () => {
    const chunks = audio(256, 10);
    expect(await pipe(chunks)).toEqual([768, 768, 768, 640]);
    expectSent(chunks);
  });

  it("keeps samples whole when chunks are cut anywhere", async () => {
    const chunks = audio(1601, 20);
    const sizes = await pipe(chunks);
    expect(sizes.filter((size) => size % 2 !== 0)).toEqual([]);
    expectSent(chunks);
  });

  it("goes by the encoding and the sample rate", async () => {
    // 20 ms of 8 kHz mu-law, as a phone call delivers it, stays as it is.
    const chunks = [...audio(160, 3), ...audio(16_100, 1)];
    expect(
      await pipe(chunks, { encoding: "pcm_mulaw", sampleRate: 8000 }),
    ).toEqual([160, 160, 160, 8000, 8000, 160]);
    expectSent(chunks, 0xff);
  });

  it("leaves compressed audio as it is", async () => {
    const chunks = [...audio(100_000, 1), ...audio(10, 2)];
    expect(await pipe(chunks, { encoding: "aac" })).toEqual([100_000, 10, 10]);
  });

  it("closes without an error after the session is over", async () => {
    const writer = await connected();
    await writer.write(new Uint8Array(256));
    await rt.close(false);
    await expect(writer.close()).resolves.toBeUndefined();
  });

  it("rejects text", async () => {
    const writer = await connected();
    await expect(
      writer.write("audio" as unknown as Uint8Array),
    ).rejects.toThrow(/bytes, not strings/);
  });
});
