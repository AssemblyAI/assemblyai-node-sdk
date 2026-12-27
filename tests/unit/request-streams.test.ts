import fetchMock from "jest-fetch-mock";
import { conditions } from "../../src/utils/conditions/node";
import { defaultBaseUrl } from "./utils";
import { AssemblyAI } from "../../src";

fetchMock.enableMocks();

const client = new AssemblyAI({
  apiKey: "apikey_123",
  baseUrl: defaultBaseUrl,
  syncBaseUrl: defaultBaseUrl,
  dictationBaseUrl: defaultBaseUrl,
});
const NodeRequest = globalThis.Request;

/** As in Chromium: reads `duplex` and takes the stream. */
class StreamRequest {
  headers = new Headers();
  duplex: unknown;
  constructor(_url: string, init: { duplex: unknown }) {
    this.duplex = init.duplex;
  }
}

/** As in Firefox: the stream becomes the text "[object ReadableStream]". */
class TextRequest {
  headers = new Headers({ "Content-Type": "text/plain;charset=UTF-8" });
}

const bytes = (text: string) => new TextEncoder().encode(text);
const sentBody = () => fetchMock.mock.calls[0][1]?.body as unknown;
const sentText = () => new TextDecoder().decode(sentBody() as Uint8Array);
const inBrowser = (request: unknown) => {
  conditions.browser = true;
  globalThis.Request = request as typeof Request;
};
const webStream = () =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes("RIFF"));
      controller.enqueue(bytes("audio"));
      controller.close();
    },
  });

beforeEach(() => {
  fetchMock.resetMocks();
  fetchMock.doMock();
  fetchMock.mockResponse(
    JSON.stringify({ text: "Hello.", upload_url: "https://example.com/a" }),
  );
});

afterEach(() => {
  conditions.browser = false;
  globalThis.Request = NodeRequest;
});

const calls: [string, () => Promise<unknown>][] = [
  ["sync.transcribe", () => client.sync.transcribe(bytes("RIFFaudio"))],
  ["sync.transcribeLive", () => client.sync.transcribeLive(webStream())],
  [
    "dictation.transcribeLive",
    () => client.dictation.transcribeLive(webStream()),
  ],
  ["files.upload", () => client.files.upload(webStream())],
];

describe("a request that sends a stream", () => {
  it.each(calls)("streams it in Chromium: %s", async (_name, call) => {
    inBrowser(StreamRequest);
    await call();
    expect(sentBody()).toBeInstanceOf(ReadableStream);
  });

  describe("in Firefox", () => {
    beforeEach(() => inBrowser(TextRequest));

    it.each(calls)("sends its bytes: %s", async (name, call) => {
      await call();
      expect(sentBody()).toBeInstanceOf(Uint8Array);
      expect(sentText()).toMatch(
        name === "files.upload"
          ? /^RIFFaudio$/
          : /^------assemblyai-\w+\r\n[^]*\r\n\r\nRIFFaudio\r\n------assemblyai-\w+--\r\n$/,
      );
    });

    it("sends the audio of an open session when the session closes", async () => {
      const session = client.sync.openLive();
      session.write(bytes("RIFF"));
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(fetchMock).not.toHaveBeenCalled();
      session.write(bytes("audio"));
      await expect(session.result()).resolves.toMatchObject({ text: "Hello." });
      expect(sentText()).toContain("\r\n\r\nRIFFaudio\r\n");
    });

    it("stops the wait for audio when the caller aborts", async () => {
      const controller = new AbortController();
      const transcript = client.sync.transcribeLive(
        new ReadableStream<Uint8Array>(),
        {},
        { signal: controller.signal },
      );
      setTimeout(() => controller.abort(), 10);
      await expect(transcript).rejects.toThrow("aborted");
    });

    it("rejects when a chunk of an uploaded stream is not bytes", async () => {
      const text = new ReadableStream({
        start(controller) {
          controller.enqueue("RIFF");
          controller.close();
        },
      });
      await expect(client.files.upload(text)).rejects.toThrow(TypeError);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects with the error of the audio source", async () => {
      const broken = new ReadableStream<Uint8Array>({
        pull: () => Promise.reject(new Error("microphone unplugged")),
      });
      await expect(client.sync.transcribeLive(broken)).rejects.toThrow(
        "microphone unplugged",
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
