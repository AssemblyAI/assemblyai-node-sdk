import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { AssemblyAI } from "../../src";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// These tests run the real fetch against a server on this machine: what fetch
// does with the body of a request that is over is what they are about.
describe("the audio source of a live upload that ends early", () => {
  let server: Server;
  let client: AssemblyAI;
  let running: boolean;
  let closed: boolean;

  beforeEach(async () => {
    running = true;
    closed = false;
    // Takes the audio in and never answers.
    server = createServer((request) => request.resume());
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    client = new AssemblyAI({
      apiKey: "123",
      syncBaseUrl: url,
      dictationBaseUrl: url,
    });
  });

  afterEach(async () => {
    running = false;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });

  async function* microphone() {
    try {
      while (running) {
        yield new Uint8Array(320);
        await pause(5);
      }
    } finally {
      closed = true;
    }
  }

  const webMicrophone = () =>
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        await pause(5);
        if (running) controller.enqueue(new Uint8Array(320));
        else controller.close();
      },
      cancel() {
        closed = true;
      },
    });

  const cases = [
    ["sync", "an async iterable", microphone],
    ["sync", "a web stream", webMicrophone],
    ["dictation", "an async iterable", microphone],
    ["dictation", "a web stream", webMicrophone],
  ] as const;
  const config = { sample_rate: 16_000, channels: 1 };

  it.each(cases)(
    "%s closes %s when the caller aborts",
    async (product, _, open) => {
      const controller = new AbortController();
      const upload = client[product].transcribeLive(open(), config, {
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(new Error("hung up")), 50);

      await expect(upload).rejects.toThrow("hung up");
      await pause(50);

      expect(closed).toBe(true);
    },
  );

  it.each(cases)(
    "%s closes %s when the deadline passes",
    async (product, _, open) => {
      const upload = client[product].transcribeLive(open(), config, {
        timeout: 50,
      });

      await expect(upload).rejects.toThrow(/timeout/);
      await pause(50);

      expect(closed).toBe(true);
    },
  );
});
