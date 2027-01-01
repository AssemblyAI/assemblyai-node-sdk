jest.mock("ws", () => require("./mocks/ws"));

import WS from "jest-websocket-mock";
import { StreamingTranscriber } from "../../src";

const websocketBaseUrl = "wss://localhost:4306/v3/ws";
const begin = JSON.stringify({ type: "Begin", id: "123", expires_at: 1 });

const turn = (transcript: string) =>
  JSON.stringify({ type: "Turn", transcript, end_of_turn: true, words: [] });

describe("a streaming listener that throws", () => {
  let logged: jest.SpyInstance;

  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    logged.mockRestore();
    WS.clean();
  });

  it("is logged, and the session goes on to its end", async () => {
    const server = new WS(websocketBaseUrl);
    server.on("connection", (socket) => socket.send(begin));
    const rt = new StreamingTranscriber({
      websocketBaseUrl,
      token: "123",
      sampleRate: 16_000,
    });
    const bug = new Error("bug in the app");
    const throws = () => {
      throw bug;
    };
    const transcripts: string[] = [];
    rt.on("open", throws);
    rt.on("turn", ({ transcript }) => {
      transcripts.push(transcript);
      if (transcript === "one") throw bug;
    });
    rt.on("termination", throws);
    rt.on("close", throws);

    await rt.connect();
    server.send(turn("one"));
    server.send(turn("two"));
    const closing = rt.close();
    server.send(JSON.stringify({ type: "Termination" }));

    await expect(closing).resolves.toMatchObject({ type: "Termination" });
    expect(transcripts).toEqual(["one", "two"]);
    expect(logged.mock.calls).toEqual(
      ["open", "turn", "termination", "close"].map((event) => [
        `StreamingTranscriber: the ${event} listener threw`,
        bug,
      ]),
    );
  });
});
