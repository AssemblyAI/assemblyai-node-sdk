import fetchMock from "jest-fetch-mock";
import { factory } from "../../src/polyfills/websocket/workerd";

fetchMock.enableMocks();

type Listener = (event: Record<string, unknown>) => void;

/** The socket that the fetch of Workers returns for an accepted upgrade. */
class WorkerSocket {
  accepted = false;
  binaryType = "blob";
  sent: unknown[] = [];
  closes = 0;
  private listeners: Record<string, Listener> = {};
  accept() {
    this.accepted = true;
  }
  addEventListener(type: string, listener: Listener) {
    this.listeners[type] = listener;
  }
  emit(type: string, event: Record<string, unknown>) {
    this.listeners[type](event);
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  close() {
    this.closes += 1;
  }
}

const url = "wss://tts.us.assemblyai.com/v1/ws?voice_id=aai-montgomery";
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Opens a socket whose upgrade request gets `answer`, and records its events. */
function open(answer: unknown) {
  fetchMock.mockImplementationOnce(async (_input, init) => {
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (init?.signal?.aborted) throw init.signal.reason;
    if (answer instanceof Error) throw answer;
    return answer as Response;
  });
  const socket = factory(url, { headers: { Authorization: "key" } });
  const events: unknown[] = [];
  socket.onopen = () => events.push("open");
  socket.onmessage = ({ data }) => events.push(data);
  socket.onerror = ({ message }) => events.push(["error", message]);
  socket.onclose = ({ code, reason }) => events.push(["close", code, reason]);
  return { socket, events };
}

describe("WebSocket on Cloudflare Workers", () => {
  beforeEach(() => fetchMock.resetMocks());

  it("opens with a fetch that carries the API key, sends, receives and is closed", async () => {
    const server = new WorkerSocket();
    const { socket, events } = open({ status: 101, webSocket: server });
    expect(socket.readyState).toBe(0);
    expect(() => socket.send("early")).toThrow("WebSocket is not open");
    await tick();

    const [target, init] = fetchMock.mock.calls[0];
    expect(target).toBe(url.replace("wss:", "https:"));
    expect(init?.headers).toEqual({
      Authorization: "key",
      Upgrade: "websocket",
    });
    expect(server.accepted).toBe(true);
    expect(server.binaryType).toBe("arraybuffer");
    expect(socket.readyState).toBe(socket.OPEN);

    socket.send("hello");
    server.emit("message", { data: "hi" });
    server.emit("close", { code: 1000, reason: "Session ended" });
    expect(server.sent).toEqual(["hello"]);
    expect(server.closes).toBe(1);
    expect(events).toEqual(["open", "hi", ["close", 1000, "Session ended"]]);
    expect(socket.readyState).toBe(3);
  });

  it("reports a refused upgrade with its HTTP status, as ws does", async () => {
    const { events } = open({ status: 404, webSocket: null });
    await tick();
    expect(events).toEqual([
      ["error", "Unexpected server response: 404"],
      ["close", 1006, ""],
    ]);
  });

  it("reports a failed request and a lost connection", async () => {
    const failed = open(new TypeError("Network connection lost."));
    await tick();
    expect(failed.events).toEqual([
      ["error", "Network connection lost."],
      ["close", 1006, ""],
    ]);

    const server = new WorkerSocket();
    const lost = open({ status: 101, webSocket: server });
    await tick();
    server.emit("error", { error: new Error("Network connection lost.") });
    server.emit("close", { code: 1006, reason: "" });
    expect(lost.events).toEqual([
      "open",
      ["error", "Network connection lost."],
      ["close", 1006, ""],
    ]);
  });

  it("reports nothing after removeAllListeners(), as when the SDK gives up a connect()", async () => {
    const { socket, events } = open({ status: 101, webSocket: null });
    socket.removeAllListeners?.();
    socket.close();
    await tick();
    expect(socket.readyState).toBe(3);
    expect(events).toEqual([]);
  });

  it("close() while the socket opens gives the request up", async () => {
    const { socket, events } = open({ status: 101, webSocket: null });
    socket.close();
    await tick();
    expect(socket.readyState).toBe(3);
    expect(events).toEqual([
      ["error", expect.stringMatching(/abort/i)],
      ["close", 1006, ""],
    ]);
  });
});
