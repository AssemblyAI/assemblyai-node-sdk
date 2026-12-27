import { WebSocket } from "mock-socket";

export default class MockWebSocket extends WebSocket {
  /** The options the client passed to the ws constructor, such as its `headers`. */
  readonly clientOptions?: unknown;

  constructor(address: string | URL, options?: unknown) {
    super(address);
    this.clientOptions = options;
  }

  /** Pings the client sent, and whether the server answers them. */
  pings = 0;
  answersPings = true;
  private pongListener?: () => void;

  on(_event: "pong", listener: () => void) {
    this.pongListener = listener;
  }

  ping() {
    this.pings += 1;
    if (this.answersPings) this.pongListener?.();
  }

  /** Ends the connection as `ws` does: no closing handshake, code 1006. */
  terminate() {
    const { onclose } = this;
    this.close();
    onclose?.call(this, { code: 1006, reason: "" } as CloseEvent);
  }

  removeAllListeners() {
    this.listeners = {};
    this.onclose = () => {};
    this.onopen = () => {};
    this.onerror = () => {};
    this.onmessage = () => {};
  }
}
