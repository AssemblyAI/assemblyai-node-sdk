import { CloseEvent, ErrorEvent, Event, MessageEvent } from "ws";
import { PolyfillWebSocketFactory, PolyfillWebSocket } from ".";
export { PolyfillWebSocket } from ".";

/** The client end of a WebSocket that the `fetch` of Workers opened. */
type WorkerSocket = {
  binaryType?: string;
  accept(): void;
  send(data: unknown): void;
  close(): void;
  addEventListener(type: "message", fn: (e: { data: unknown }) => void): void;
  addEventListener(type: "error", fn: (e: { error?: unknown }) => void): void;
  addEventListener(
    type: "close",
    fn: (e: { code: number; reason: string }) => void,
  ): void;
};

/**
 * A WebSocket client for Cloudflare Workers, where the `ws` package does not
 * run and `new WebSocket()` takes no headers, so no API key. The upgrade is a
 * `fetch`, which takes headers and reports the HTTP status of a refusal; the
 * error is worded as `ws` words it, since the SDK reads the status from it.
 */
class WorkerdWebSocket implements PolyfillWebSocket {
  readonly OPEN = 1;
  readyState: PolyfillWebSocket["readyState"] = 0;
  binaryType = "arraybuffer";
  onopen: PolyfillWebSocket["onopen"] = null;
  onerror: PolyfillWebSocket["onerror"] = null;
  onclose: PolyfillWebSocket["onclose"] = null;
  onmessage: PolyfillWebSocket["onmessage"] = null;
  private socket?: WorkerSocket;
  private readonly upgrade = new AbortController();

  constructor(url: string, options?: { headers?: Record<string, string> }) {
    this.open(url, options?.headers).catch((error) => this.fail(error));
  }

  private async open(url: string, headers?: Record<string, string>) {
    const response = await fetch(url.replace(/^ws/, "http"), {
      headers: { ...headers, Upgrade: "websocket" },
      signal: this.upgrade.signal,
    });
    const socket = (response as { webSocket?: WorkerSocket | null }).webSocket;
    if (!socket) {
      await response.body?.cancel();
      throw new Error(`Unexpected server response: ${response.status}`);
    }
    socket.binaryType = this.binaryType;
    socket.addEventListener("message", ({ data }) =>
      this.onmessage?.({ data } as MessageEvent),
    );
    socket.addEventListener("error", ({ error }) => this.fail(error));
    socket.addEventListener("close", ({ code, reason }) => {
      try {
        socket.close(); // answers the close, where the runtime does not
      } catch {
        // the connection is gone
      }
      this.closed(code, reason);
    });
    socket.accept();
    this.socket = socket;
    if (this.readyState !== 0) {
      socket.close(); // close() was called while the socket opened
      return;
    }
    this.readyState = 1;
    this.onopen?.({} as Event);
  }

  private fail(cause: unknown) {
    if (this.readyState === 3) return;
    const error = cause instanceof Error ? cause : new Error(String(cause));
    this.onerror?.({ error, message: error.message } as ErrorEvent);
    this.closed(1006, "");
  }

  private closed(code: number, reason: string) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code, reason } as CloseEvent);
  }

  /** As in `ws`: the SDK gives the socket up, so it reports nothing more. */
  removeAllListeners() {
    this.onopen = this.onerror = this.onclose = this.onmessage = null;
  }

  send(data: Parameters<PolyfillWebSocket["send"]>[0]) {
    if (!this.socket) throw new Error("WebSocket is not open");
    this.socket.send(data);
  }

  close() {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    if (this.socket) this.socket.close();
    else this.upgrade.abort();
  }
}

export const factory: PolyfillWebSocketFactory = (
  url: string,
  params?: unknown,
) => new WorkerdWebSocket(url, params as { headers?: Record<string, string> });
