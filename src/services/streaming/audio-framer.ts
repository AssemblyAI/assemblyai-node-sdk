import type { AudioData } from "../..";

/** The API ends the session (3007) over an audio message outside these limits. */
const MIN_MESSAGE_MS = 20;
const MAX_MESSAGE_MS = 1000;

/**
 * Splits and joins chunks of PCM or mu-law audio of any size into messages the
 * API accepts. Audio too short for a message waits for the next chunk, and so
 * does the first half of a sample that a chunk ends in.
 */
export class AudioFramer {
  private readonly minBytes: number;
  private readonly maxBytes: number;
  private held = new Uint8Array(0);

  constructor(
    private readonly sampleBytes: number,
    sampleRate: number,
  ) {
    const samples = (ms: number) => (ms * sampleRate) / 1000;
    this.minBytes = Math.ceil(samples(MIN_MESSAGE_MS)) * sampleBytes;
    this.maxBytes = Math.floor(samples(MAX_MESSAGE_MS)) * sampleBytes;
  }

  /** Takes a chunk, and returns the messages that are ready to send. */
  push(chunk: AudioData): ArrayBuffer[] {
    if (typeof (chunk as unknown) === "string") {
      throw new TypeError(
        "audio chunks must be bytes, not strings; read the source in binary mode",
      );
    }
    const added = ArrayBuffer.isView(chunk)
      ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      : new Uint8Array(chunk);
    const bytes = new Uint8Array(this.held.length + added.length);
    bytes.set(this.held);
    bytes.set(added, this.held.length);

    const messages: ArrayBuffer[] = [];
    let start = 0;
    while (bytes.length - start >= this.minBytes) {
      const left = bytes.length - start;
      const size = Math.min(left - (left % this.sampleBytes), this.maxBytes);
      messages.push(bytes.slice(start, start + size).buffer);
      start += size;
    }
    this.held = bytes.slice(start);
    return messages;
  }

  /** The audio still held, filled up with silence to the shortest message. */
  end(): ArrayBuffer | undefined {
    const size = this.held.length - (this.held.length % this.sampleBytes);
    if (size === 0) return undefined;
    // Zero is silence in 16-bit PCM, 0xff in mu-law.
    const message = new Uint8Array(this.minBytes);
    message.fill(this.sampleBytes === 1 ? 0xff : 0);
    message.set(this.held.subarray(0, size));
    this.held = new Uint8Array(0);
    return message.buffer;
  }
}
