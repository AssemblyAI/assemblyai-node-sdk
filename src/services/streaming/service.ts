import { WritableStream } from "#streams";
import {
  PolyfillWebSocket,
  factory as polyfillWebSocketFactory,
} from "#websocket";
import { ErrorEvent, MessageEvent, CloseEvent } from "ws";
import { conditions } from "#conditions";
import {
  ChannelAttributionParams,
  StreamingEvents,
  StreamingListeners,
  StreamingTranscriberParams,
  AudioData,
  BeginEvent,
  StreamingEventMessage,
  TurnEvent,
  LLMGatewayResponseEvent,
  SpeakerRevisionEvent,
  StreamingUpdateConfiguration,
  StreamingUpdateConfigurationParams,
  StreamingForceEndpoint,
  StreamingKeepAlive,
  WarningEvent,
  HeartbeatEvent,
  SilenceEvent,
  TerminationEvent,
} from "../..";
import type { VadDetector, VadFrame } from "../../types/streaming/dual-channel";
import { EnergyVad } from "./energy-vad";
import { attributeTurn, rollUpTurnChannel, VadTimeline } from "./label-mapper";
import {
  StreamingError,
  StreamingErrorMessages,
  StreamingErrorType,
} from "../../utils/errors";
import { StreamingErrorTypeCodes } from "../../utils/errors/streaming";

/**
 * Options for `sendAudio`. In dual-channel mode (when `channels` is configured
 * on the transcriber), `channel` is required and must match one of the declared
 * channel names; in single-channel mode it is ignored.
 */
export type SendAudioOptions = {
  channel?: string;
};

/**
 * View any `AudioData` (ArrayBuffer / ArrayBufferView / typed array) as a
 * little-endian Int16 sample sequence, without copying where possible.
 * @param audio - One chunk of audio.
 * @param odd - The first byte of a sample that the previous chunk ended in, if
 * it did.
 * @returns The whole samples, and the byte left over at the end, if any.
 */
function toInt16Samples(
  audio: AudioData,
  odd?: number,
): { samples: Int16Array; odd?: number } {
  let bytes = ArrayBuffer.isView(audio)
    ? new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength)
    : new Uint8Array(audio);
  if (odd !== undefined) {
    const joined = new Uint8Array(bytes.length + 1);
    joined[0] = odd;
    joined.set(bytes, 1);
    bytes = joined;
  } else if (bytes.byteOffset % 2 !== 0) {
    // An Int16Array can only start at an even offset. A Buffer cut out of a
    // larger one, such as a message received from another WebSocket, can start
    // at any.
    bytes = new Uint8Array(bytes);
  }
  const { length } = bytes;
  return {
    samples: new Int16Array(bytes.buffer, bytes.byteOffset, length >> 1),
    odd: length % 2 === 1 ? bytes[length - 1] : undefined,
  };
}

const defaultStreamingUrl = "wss://streaming.assemblyai.com/v3/ws";
const terminateSessionMessage = `{"type":"Terminate"}`;

const DEFAULT_CONNECT_TIMEOUT_MS = 1000;

type UpdateConfigurationField = Exclude<
  keyof StreamingUpdateConfiguration,
  "type"
>;

/**
 * The snake_case fields of an `UpdateConfiguration` message. Typed as a
 * record over `StreamingUpdateConfiguration` so adding a field to the type
 * without listing it here fails to compile.
 */
const UPDATE_CONFIGURATION_FIELDS: Record<UpdateConfigurationField, true> = {
  mode: true,
  end_of_turn_confidence_threshold: true,
  min_end_of_turn_silence_when_confident: true,
  min_turn_silence: true,
  max_turn_silence: true,
  vad_threshold: true,
  max_turn_duration: true,
  format_turns: true,
  session_heartbeat: true,
  acknowledge_silence: true,
  keyterms_prompt: true,
  prompt: true,
  agent_context: true,
  filter_profanity: true,
  interruption_delay: true,
  turn_left_pad_ms: true,
  continuous_partials: true,
  language_codes: true,
};

/** Fields the server accepts on `UpdateConfiguration` but does not apply. */
const NOT_UPDATABLE_FIELDS: ReadonlySet<string> = new Set([
  "format_turns",
  "filter_profanity",
]);

function isUpdateConfigurationField(
  key: string,
): key is UpdateConfigurationField {
  return Object.prototype.hasOwnProperty.call(UPDATE_CONFIGURATION_FIELDS, key);
}

function camelToSnakeCase(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/**
 * Resolves `updateConfiguration()` input to snake_case wire fields: camelCase
 * names map to their snake_case field, the snake_case value wins when both
 * names of a field are given, and unrecognized keys are sent unchanged with a
 * warning.
 */
function toUpdateConfigurationFields(
  config: StreamingUpdateConfigurationParams,
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  const fromCamelCase = new Map<string, string>();
  const unrecognized: string[] = [];

  for (const [key, value] of Object.entries(config)) {
    if (value === undefined || key === "type") continue;
    if (isUpdateConfigurationField(key)) {
      if (fromCamelCase.has(key)) {
        warnCasingConflict(key, fromCamelCase.get(key)!, fields[key], value);
        fromCamelCase.delete(key);
      }
      fields[key] = value;
      continue;
    }
    const snake = camelToSnakeCase(key);
    if (snake !== key && isUpdateConfigurationField(snake)) {
      if (snake in fields) {
        warnCasingConflict(snake, key, value, fields[snake]);
      } else {
        fields[snake] = value;
        fromCamelCase.set(snake, key);
      }
      continue;
    }
    unrecognized.push(key);
    fields[key] = value;
  }

  if (unrecognized.length > 0) {
    console.warn(
      `updateConfiguration: unrecognized ${unrecognized.join(", ")}; sent unchanged, and the server ignores fields it does not accept.`,
    );
  }
  const notUpdatable = Object.keys(fields).filter((key) =>
    NOT_UPDATABLE_FIELDS.has(key),
  );
  if (notUpdatable.length > 0) {
    console.warn(
      `updateConfiguration: ${notUpdatable.join(", ")} cannot be changed mid-stream; set it when creating the transcriber.`,
    );
  }
  return fields;
}

function warnCasingConflict(
  snake: string,
  camel: string,
  camelValue: unknown,
  snakeValue: unknown,
) {
  if (JSON.stringify(camelValue) === JSON.stringify(snakeValue)) return;
  console.warn(
    `updateConfiguration: both \`${snake}\` and \`${camel}\` are set with different values; sending \`${snake}\`.`,
  );
}

/**
 * How long `close()` waits for the server's `Termination` frame before giving
 * up. The socket is closed either way, so this only bounds the wait. A server
 * that drops the connection without replying resolves the wait immediately
 * through `onclose`; this timeout covers a server that goes silent instead.
 */
const DEFAULT_TERMINATION_TIMEOUT_MS = 5000;
const DEFAULT_MAX_CONNECTION_RETRIES = 2;
const DEFAULT_CONNECTION_RETRY_DELAY_MS = 500;

/**
 * Close/error codes that signal a permanent client-side problem (auth,
 * billing, malformed config). A retry would hit the same failure, so the
 * connection is never retried on these.
 */
const NON_RETRYABLE_CLOSE_CODES = new Set<number>([
  StreamingErrorType.BadSampleRate,
  StreamingErrorType.AuthFailed,
  StreamingErrorType.InsufficientFunds,
  StreamingErrorType.FreeTierUser,
  StreamingErrorType.BadSchema,
]);

/** Error from a single connection attempt, tagged for retry handling. */
type ConnectionAttemptError = Error & { code?: number; retryable: boolean };

function isRetryableCloseCode(code: number): boolean {
  return code !== 1000 && !NON_RETRYABLE_CLOSE_CODES.has(code);
}

/**
 * Per-send chunk cap in milliseconds for the dual-channel mixer. The streaming
 * server rejects audio messages longer than 1000 ms (`Input Duration Error`).
 * If a backlog accumulates (e.g. when a browser tab is backgrounded and
 * `setInterval` is throttled to ~1 Hz), `flushMix` loops and emits multiple
 * sends each ≤ this cap until the buffers drain.
 */
const MAX_CHUNK_MS = 200;

/**
 * Per-send minimum chunk size in milliseconds. The streaming server also
 * rejects audio messages shorter than 50 ms with the same
 * `Input Duration Error`, so the mixer waits until both per-channel buffers
 * have at least this much accumulated before emitting. Final-flush (close
 * path) bypasses this floor so the trailing partial buffer still gets sent.
 */
const MIN_CHUNK_MS = 50;

/**
 * How late a channel's audio may be, in milliseconds, before the mixer goes on
 * with silence in its place. An input can stop while the other one goes on (a
 * loopback device with nothing playing, a caller who has not joined yet), and
 * waiting for it would hold the other channel's audio back without end.
 */
const MAX_CHANNEL_DELAY_MS = 500;

/**
 * How long a channel must lack audio, in milliseconds, before the audio counts
 * as lost. Longer than the chunks an input delivers.
 */
const LOST_AUDIO_AFTER_MS = 5000;

type BufferLike =
  | string
  | Buffer
  | DataView
  | number
  | ArrayBufferView
  | Uint8Array
  | ArrayBuffer
  | SharedArrayBuffer
  | ReadonlyArray<unknown>
  | ReadonlyArray<number>
  | { valueOf(): ArrayBuffer }
  | { valueOf(): SharedArrayBuffer }
  | { valueOf(): Uint8Array }
  | { valueOf(): ReadonlyArray<number> }
  | { valueOf(): string }
  | { [Symbol.toPrimitive](hint: string): string };

export class StreamingTranscriber {
  private apiKey?: string;
  private token?: string;
  private params: StreamingTranscriberParams;

  private socket?: PolyfillWebSocket;
  private listeners: StreamingListeners = {};
  private sessionTerminatedResolve?: (event?: TerminationEvent) => void;
  /** True from `Begin` until the `close` listener has been called. */
  private closePending = false;

  // Dual-channel mode state (allocated only when params.channels is set).
  private isDualChannel = false;
  private channelNames?: string[];
  private channelBuffers?: Map<string, number[]>;
  private channelSamplesReceived?: Map<string, number>;
  /** The first byte of a sample cut in half by the end of a chunk. */
  private channelOddByte = new Map<string, number | undefined>();
  /** Until when each channel's audio lasts, if it plays as it arrives. */
  private channelDueAt = new Map<string, number>();
  /** Channels that stopped delivering and are mixed as silence. */
  private stoppedChannels = new Set<string>();
  /** Milliseconds of silence mixed in for a channel, whose audio may be late. */
  private channelSilenceMs = new Map<string, number>();
  /** Since when a channel lacks audio, and the least it lacked since then. */
  private channelLack = new Map<string, { since: number; ms: number }>();
  private channelVadFloatBuffers?: Map<string, Float32Array>;
  private channelVadBufferIdx?: Map<string, number>;
  private channelVads?: Map<string, VadDetector>;
  private timeline?: VadTimeline;
  private flushTimer?: ReturnType<typeof setInterval>;
  private attributionParams?: Required<ChannelAttributionParams>;
  private vadFrameSamples = 0;
  private minChunkSamples = 0;
  private maxChunkSamples = 0;
  // For resolveUnknownChannelsMethod === "speaker-history": per-speaker_label
  // cumulative active-VAD RMS per channel. Allocated only when that method is
  // configured.
  private speakerHistory?: Map<string, Map<string, number>>;

  constructor(params: StreamingTranscriberParams) {
    this.params = {
      ...params,
      websocketBaseUrl: params.websocketBaseUrl || defaultStreamingUrl,
    };

    if ("token" in params && params.token) this.token = params.token;
    if ("apiKey" in params && params.apiKey) this.apiKey = params.apiKey;

    if (!(this.token || this.apiKey)) {
      throw new Error("API key or temporary token is required.");
    }

    const isSelfDescribing =
      params.encoding === "opus" ||
      params.encoding === "ogg_opus" ||
      params.encoding === "aac";
    if (
      params.sampleRate === undefined &&
      (!isSelfDescribing || params.channels)
    ) {
      throw new Error(
        '`sampleRate` is required; it may only be omitted when `encoding` is "opus", "ogg_opus", or "aac" (these streams are self-describing) and dual-channel mode is not used.',
      );
    }

    if (params.channels) {
      if (params.channels.length !== 2) {
        throw new Error(
          "StreamingTranscriber.channels must have exactly 2 entries.",
        );
      }
      const names = params.channels.map((c) => c.name);
      if (new Set(names).size !== names.length) {
        throw new Error("StreamingTranscriber.channels names must be unique.");
      }
      this.isDualChannel = true;
      this.channelNames = names;
      const att = params.channelAttribution ?? {};
      this.attributionParams = {
        dominanceRatio: att.dominanceRatio ?? 4,
        timelineWindowMs: att.timelineWindowMs ?? 30_000,
        createVad: att.createVad ?? (() => new EnergyVad()),
        flushIntervalMs: att.flushIntervalMs ?? 50,
        resolveUnknownChannelsMethod:
          att.resolveUnknownChannelsMethod ?? "window",
        resolutionWindowWords: att.resolutionWindowWords ?? 2,
        speakerHistoryMinRmsEvidence: att.speakerHistoryMinRmsEvidence ?? 0.5,
        speakerHistoryDominanceRatio: att.speakerHistoryDominanceRatio ?? 3,
      };
      if (
        this.attributionParams.resolveUnknownChannelsMethod ===
        "speaker-history"
      ) {
        this.speakerHistory = new Map();
      }
      // 20 ms VAD frames at the transcriber's target sample rate. The
      // constructor check above guarantees sampleRate in dual-channel mode.
      const sampleRate = params.sampleRate!;
      this.vadFrameSamples = Math.max(1, Math.round(sampleRate * 0.02));
      this.minChunkSamples = Math.max(
        1,
        Math.round(sampleRate * (MIN_CHUNK_MS / 1000)),
      );
      this.maxChunkSamples = Math.max(
        this.minChunkSamples,
        Math.round(sampleRate * (MAX_CHUNK_MS / 1000)),
      );
      this.channelBuffers = new Map(names.map((n) => [n, [] as number[]]));
      this.channelSamplesReceived = new Map(names.map((n) => [n, 0]));
      this.channelVadFloatBuffers = new Map(
        names.map((n) => [n, new Float32Array(this.vadFrameSamples)]),
      );
      this.channelVadBufferIdx = new Map(names.map((n) => [n, 0]));
      this.channelVads = new Map(
        names.map((n) => [n, this.attributionParams!.createVad(n)]),
      );
      this.timeline = new VadTimeline(this.attributionParams.timelineWindowMs);
    }
  }

  /**
   * Releases a `close()` that is waiting for the session to terminate, with
   * the `Termination` frame when there is one.
   *
   * Called from the `Termination` frame and from `onclose`. Without the
   * `onclose` call, a socket that dies without a `Termination` frame leaves
   * `close()` awaiting forever.
   */
  private resolveSessionTermination(event?: TerminationEvent): void {
    const resolve = this.sessionTerminatedResolve;
    this.sessionTerminatedResolve = undefined;
    resolve?.(event);
  }

  /** Calls the `close` listener once per opened session. */
  private emitClose(code: number, reason: string): void {
    if (!this.closePending) return;
    this.closePending = false;
    this.listeners.close?.(code, reason);
  }

  private connectionUrl(): URL {
    const url = new URL(this.params.websocketBaseUrl ?? "");

    if (url.protocol !== "wss:") {
      throw new Error("Invalid protocol, must be wss");
    }

    const searchParams = new URLSearchParams();

    if (this.token) {
      searchParams.set("token", this.token);
    }

    if (this.params.sampleRate !== undefined) {
      searchParams.set("sample_rate", this.params.sampleRate.toString());
    }

    if (this.params.endOfTurnConfidenceThreshold) {
      searchParams.set(
        "end_of_turn_confidence_threshold",
        this.params.endOfTurnConfidenceThreshold.toString(),
      );
    }

    if (this.params.minEndOfTurnSilenceWhenConfident !== undefined) {
      if (this.params.minTurnSilence !== undefined) {
        console.warn(
          "[Deprecation Warning] Both `minEndOfTurnSilenceWhenConfident` and `minTurnSilence` are set. Using `minTurnSilence`; `minEndOfTurnSilenceWhenConfident` is deprecated.",
        );
      } else {
        console.warn(
          "[Deprecation Warning] `minEndOfTurnSilenceWhenConfident` is deprecated and will be removed in a future release. Please use `minTurnSilence` instead.",
        );
      }
    }
    const effectiveMinTurnSilence =
      this.params.minTurnSilence ??
      this.params.minEndOfTurnSilenceWhenConfident;
    if (effectiveMinTurnSilence !== undefined) {
      searchParams.set("min_turn_silence", effectiveMinTurnSilence.toString());
    }

    if (this.params.maxTurnSilence) {
      searchParams.set(
        "max_turn_silence",
        this.params.maxTurnSilence.toString(),
      );
    }

    if (this.params.vadThreshold !== undefined) {
      searchParams.set("vad_threshold", this.params.vadThreshold.toString());
    }

    if (this.params.formatTurns) {
      searchParams.set("format_turns", this.params.formatTurns.toString());
    }

    if (this.params.sessionHeartbeat !== undefined) {
      searchParams.set(
        "session_heartbeat",
        this.params.sessionHeartbeat.toString(),
      );
    }

    if (this.params.acknowledgeSilence !== undefined) {
      searchParams.set(
        "acknowledge_silence",
        this.params.acknowledgeSilence.toString(),
      );
    }

    if (this.params.encoding) {
      searchParams.set("encoding", this.params.encoding.toString());
    }

    if (this.params.keytermsPrompt) {
      searchParams.set(
        "keyterms_prompt",
        JSON.stringify(this.params.keytermsPrompt),
      );
    } else if (this.params.keyterms) {
      console.warn(
        "[Deprecation Warning] `keyterms` is deprecated and will be removed in a future release. Please use `keytermsPrompt` instead.",
      );
      searchParams.set("keyterms_prompt", JSON.stringify(this.params.keyterms));
    }

    if (this.params.prompt) {
      searchParams.set("prompt", this.params.prompt);
    }

    if (this.params.agentContext) {
      searchParams.set("agent_context", this.params.agentContext);
    }

    if (this.params.filterProfanity) {
      searchParams.set(
        "filter_profanity",
        this.params.filterProfanity.toString(),
      );
    }

    if (this.params.speechModel === "u3-pro") {
      console.warn(
        "[Deprecation Warning] The speech model `u3-pro` is deprecated and will be removed in a future release. Please use `u3-rt-pro` instead.",
      );
    }

    if (this.params.speechModel === "whisper-rt") {
      console.warn(
        "[Deprecation Warning] The speech model `whisper-rt` is deprecated and retires on March 31, 2027. Please use `assemblyai-stt-3-7-realtime` instead. It supports fewer languages, so check that yours is covered before switching.",
      );
    }

    if (this.params.speechModel !== undefined) {
      searchParams.set("speech_model", this.params.speechModel.toString());
    }

    if (this.params.languageCode !== undefined) {
      console.warn(
        "[Deprecation Warning] `languageCode` is deprecated and will be removed in a future release. Please use `languageCodes` instead.",
      );
      searchParams.set("language_code", this.params.languageCode);
    }

    if (this.params.languageCodes !== undefined) {
      searchParams.set(
        "language_codes",
        JSON.stringify(this.params.languageCodes),
      );
    }

    if (this.params.languageDetection !== undefined) {
      searchParams.set(
        "language_detection",
        this.params.languageDetection.toString(),
      );
    }

    if (this.params.domain) {
      searchParams.set("domain", this.params.domain);
    }

    if (this.params.inactivityTimeout !== undefined) {
      searchParams.set(
        "inactivity_timeout",
        this.params.inactivityTimeout.toString(),
      );
    }

    if (this.params.speakerLabels !== undefined) {
      searchParams.set("speaker_labels", this.params.speakerLabels.toString());
    }

    if (this.params.maxSpeakers !== undefined) {
      searchParams.set("max_speakers", this.params.maxSpeakers.toString());
    }

    if (this.params.speakerLabelsRevisionIntervalMs !== undefined) {
      searchParams.set(
        "speaker_labels_revision_interval_ms",
        this.params.speakerLabelsRevisionIntervalMs.toString(),
      );
    }

    if (this.params.resumable !== undefined) {
      searchParams.set("resumable", this.params.resumable.toString());
    }

    if (this.params.resumeId !== undefined) {
      searchParams.set("resume_id", this.params.resumeId);
    }

    if (this.params.voiceFocus) {
      searchParams.set("voice_focus", this.params.voiceFocus);
    }

    if (this.params.voiceFocusThreshold !== undefined) {
      searchParams.set(
        "voice_focus_threshold",
        this.params.voiceFocusThreshold.toString(),
      );
    }

    if (this.params.continuousPartials !== undefined) {
      searchParams.set(
        "continuous_partials",
        this.params.continuousPartials.toString(),
      );
    }

    if (this.params.interruptionDelay !== undefined) {
      searchParams.set(
        "interruption_delay",
        this.params.interruptionDelay.toString(),
      );
    }

    if (this.params.turnLeftPadMs !== undefined) {
      searchParams.set(
        "turn_left_pad_ms",
        this.params.turnLeftPadMs.toString(),
      );
    }

    if (this.params.customerSupportAudioCapture) {
      console.warn(
        "`customerSupportAudioCapture=true` will record session audio. Only enable this when explicitly coordinating with AssemblyAI support.",
      );
      // The server's canonical wire name is `_customer_support_audio_capture`
      // (leading underscore = "not officially supported / unstable"). The
      // server also accepts `customer_support_audio_capture` via
      // `populate_by_name=True`, but we send the underscore form to honor
      // the server's stability marker.
      searchParams.set(
        "_customer_support_audio_capture",
        this.params.customerSupportAudioCapture.toString(),
      );
    }

    if (this.params.webhookUrl) {
      searchParams.set("webhook_url", this.params.webhookUrl);
    }

    if (this.params.webhookAuthHeaderName) {
      searchParams.set(
        "webhook_auth_header_name",
        this.params.webhookAuthHeaderName,
      );
    }

    if (this.params.webhookAuthHeaderValue) {
      searchParams.set(
        "webhook_auth_header_value",
        this.params.webhookAuthHeaderValue,
      );
    }

    if (this.params.includePartialTurns !== undefined) {
      searchParams.set(
        "include_partial_turns",
        this.params.includePartialTurns.toString(),
      );
    }

    if (this.params.redactPii !== undefined) {
      searchParams.set("redact_pii", this.params.redactPii.toString());
    }

    if (this.params.redactPiiPolicies !== undefined) {
      searchParams.set(
        "redact_pii_policies",
        JSON.stringify(this.params.redactPiiPolicies),
      );
    }

    if (this.params.redactPiiSub !== undefined) {
      searchParams.set("redact_pii_sub", this.params.redactPiiSub);
    }

    if (this.params.mode !== undefined) {
      searchParams.set("mode", this.params.mode);
    }

    if (this.params.llmGateway !== undefined) {
      searchParams.set("llm_gateway", JSON.stringify(this.params.llmGateway));
    }

    url.search = searchParams.toString();

    return url;
  }

  on(event: "open", listener: (event: BeginEvent) => void): void;
  on(event: "turn", listener: (event: TurnEvent) => void): void;
  on(
    event: "llmGatewayResponse",
    listener: (event: LLMGatewayResponseEvent) => void,
  ): void;
  on(
    event: "speakerRevision",
    listener: (event: SpeakerRevisionEvent) => void,
  ): void;
  on(event: "warning", listener: (event: WarningEvent) => void): void;
  on(event: "heartbeat", listener: (event: HeartbeatEvent) => void): void;
  on(event: "silence", listener: (event: SilenceEvent) => void): void;
  on(event: "vad", listener: (event: VadFrame) => void): void;
  on(event: "termination", listener: (event: TerminationEvent) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  on(event: "close", listener: (code: number, reason: string) => void): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(event: StreamingEvents, listener: (...args: any[]) => void) {
    this.listeners[event] = listener;
  }

  /**
   * Open the streaming session.
   *
   * Resolves with the server's `Begin` event once the handshake completes. A
   * single attempt is bounded by `connectTimeout` (default 1000ms); transient
   * failures (timeout, network drop, unexpected close) are retried up to
   * `maxConnectionRetries` times (default 2), waiting `connectionRetryDelay`
   * (default 500ms) between attempts. Permanent failures (auth, insufficient
   * funds, malformed config) are not retried.
   *
   * Unlike previously, a failed connection now rejects this promise rather
   * than only invoking the `error` listener — necessary for the caller (and
   * the retry loop) to observe the failure.
   */
  async connect(): Promise<BeginEvent> {
    if (this.socket) {
      throw new Error("Already connected");
    }

    const maxRetries =
      this.params.maxConnectionRetries ?? DEFAULT_MAX_CONNECTION_RETRIES;
    const retryDelay =
      this.params.connectionRetryDelay ?? DEFAULT_CONNECTION_RETRY_DELAY_MS;

    let lastError: Error | undefined;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await this.connectOnce();
      } catch (err) {
        lastError = err as Error;
        const retryable = (err as ConnectionAttemptError).retryable === true;
        if (!retryable || attempt === maxRetries) {
          throw err;
        }
        console.warn(
          `Streaming connect attempt ${attempt + 1}/${maxRetries + 1} failed (${(err as Error).message}); retrying`,
        );
        if (retryDelay > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelay));
        }
      }
    }
    // The loop above always returns or throws; this only satisfies the type
    // checker that a value is produced on every path.
    throw lastError ?? new Error("Failed to connect to streaming server");
  }

  private connectOnce(): Promise<BeginEvent> {
    return new Promise<BeginEvent>((resolve, reject) => {
      const url = this.connectionUrl();
      const timeoutMs =
        this.params.connectTimeout ?? DEFAULT_CONNECT_TIMEOUT_MS;

      // `settled` flips once this attempt has resolved (`Begin`) or rejected
      // (timeout / pre-`Begin` close / error). Before it flips the socket
      // handlers drive this promise; after it flips they revert to normal
      // runtime dispatch (close / error / message listeners).
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const failAttempt = (error: ConnectionAttemptError) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.discardPendingSocket();
        reject(error);
      };

      const succeed = (begin: BeginEvent) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.closePending = true;
        resolve(begin);
      };

      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          const err = new StreamingError(
            `Streaming connection timed out after ${timeoutMs}ms`,
          ) as ConnectionAttemptError;
          err.retryable = true;
          failAttempt(err);
        }, timeoutMs);
      }

      if (this.token) {
        this.socket = polyfillWebSocketFactory(url.toString());
      } else {
        if (conditions.browser) {
          console.warn(
            `API key authentication is not supported for the StreamingTranscriber in browser environment. Use temporary token authentication instead.
Learn more at https://github.com/AssemblyAI/assemblyai-node-sdk/blob/main/docs/compat.md#browser-compatibility.`,
          );
        }

        this.socket = polyfillWebSocketFactory(url.toString(), {
          headers: { Authorization: this.apiKey },
        });
      }

      this.socket.binaryType = "arraybuffer";

      this.socket.onopen = () => {};

      this.socket.onclose = ({ code, reason }: CloseEvent) => {
        if (!reason) {
          if (code in StreamingErrorMessages) {
            reason = StreamingErrorMessages[code as StreamingErrorTypeCodes];
          }
        }
        // A close before `Begin` is a failed connection attempt — reject so
        // connect() can retry (or surface a permanent failure).
        if (!settled) {
          const err = new StreamingError(
            reason || `Streaming connection closed (code=${code})`,
          ) as ConnectionAttemptError;
          err.code = code;
          err.retryable = isRetryableCloseCode(code);
          failAttempt(err);
          return;
        }
        // Stop the flush timer when the socket is gone (server-initiated close,
        // network drop, etc.) — otherwise subsequent ticks call send() on a
        // closed socket and spam the error listener.
        if (this.flushTimer) {
          clearInterval(this.flushTimer);
          this.flushTimer = undefined;
        }
        // The socket is gone, so no `Termination` frame is coming. Release a
        // `close()` that is waiting for one.
        this.resolveSessionTermination();
        this.emitClose(code, reason);
      };

      this.socket.onerror = (event: ErrorEvent) => {
        const error = (event.error as Error) ?? new Error(event.message);
        // A socket error before `Begin` is a failed attempt → reject/retry.
        if (!settled) {
          (error as ConnectionAttemptError).retryable = true;
          failAttempt(error as ConnectionAttemptError);
          return;
        }
        this.listeners.error?.(error);
      };

      this.socket.onmessage = ({ data }: MessageEvent) => {
        const message = JSON.parse(data.toString()) as StreamingEventMessage;

        if ("error" in message) {
          const err = new StreamingError(message.error) as StreamingError & {
            code?: number;
          };
          if ("error_code" in message) {
            err.code = message.error_code;
          }
          // A server error frame before `Begin` fails the attempt; the code
          // decides whether a retry is worthwhile.
          if (!settled) {
            const attemptErr = err as ConnectionAttemptError;
            attemptErr.retryable =
              err.code === undefined ? true : isRetryableCloseCode(err.code);
            failAttempt(attemptErr);
            return;
          }
          this.listeners.error?.(err);
          return;
        }

        switch (message.type) {
          case "Begin": {
            succeed(message);
            this.listeners.open?.(message);
            break;
          }
          case "Turn": {
            if (this.isDualChannel && this.timeline && this.attributionParams) {
              attributeTurn(message, this.timeline, {
                dominanceRatio: this.attributionParams.dominanceRatio,
              });
              switch (this.attributionParams.resolveUnknownChannelsMethod) {
                case "window":
                  this.resolveUnknownChannelsByWindow(message);
                  break;
                case "speaker-history":
                  this.resolveUnknownChannelsBySpeakerHistory(message);
                  break;
                case "none":
                  // Leave "unknown" words as-is.
                  break;
              }
            }
            this.listeners.turn?.(message);
            break;
          }
          case "SpeechStarted": {
            this.listeners.speechStarted?.(message);
            break;
          }
          case "LLMGatewayResponse": {
            this.listeners.llmGatewayResponse?.(message);
            break;
          }
          case "SpeakerRevision": {
            this.listeners.speakerRevision?.(message);
            break;
          }
          case "Warning": {
            const warning = message as WarningEvent;
            console.warn(
              `Streaming warning (code=${warning.warning_code}): ${warning.warning}`,
            );
            this.listeners.warning?.(warning);
            break;
          }
          case "Heartbeat": {
            this.listeners.heartbeat?.(message);
            break;
          }
          case "Silence": {
            this.listeners.silence?.(message);
            break;
          }
          case "Termination": {
            this.listeners.termination?.(message);
            this.resolveSessionTermination(message);
            break;
          }
        }
      };
    });
  }

  /** Tear down a half-open socket from a failed connection attempt. */
  private discardPendingSocket(): void {
    if (!this.socket) return;
    try {
      if (this.socket.removeAllListeners) {
        this.socket.removeAllListeners();
        // `ws` aborts a still-CONNECTING handshake by emitting `error` on the
        // next tick, and an `error` emit with no listener crashes the process
        // as an uncaughtException — outside this try/catch and any caller's.
        // Keep a sink attached; the failure is already reported through the
        // rejected connect() promise.
        this.socket.onerror = () => {};
      }
      this.socket.close();
    } catch {
      // Best-effort cleanup; a half-open socket may throw on close.
    }
    this.socket = undefined;
  }

  /**
   * Returns a WritableStream that pumps PCM chunks into `sendAudio`. Single-channel
   * only — in dual-channel mode use `sendAudio(pcm, { channel })` directly, since
   * `WritableStream` has no place to carry a channel tag.
   */
  stream(): WritableStream<AudioData> {
    return new WritableStream<AudioData>({
      write: (chunk: AudioData) => {
        this.sendAudio(chunk);
      },
    });
  }

  /**
   * Send PCM audio.
   *
   * In single-channel mode, `audio` is forwarded directly to the WebSocket and
   * `options` is ignored.
   *
   * In dual-channel mode (when `channels` is configured), `options.channel` is
   * REQUIRED and must match one of the declared channel names. Per-channel PCM is
   * fed into that channel's VAD, accumulated into a per-channel ring buffer, and
   * a scheduled flush (`channelAttribution.flushIntervalMs`, default 50ms) mixes
   * the buffers into mono before sending to the WebSocket.
   */
  sendAudio(audio: AudioData, options?: SendAudioOptions) {
    if (!this.isDualChannel) {
      this.send(audio);
      return;
    }
    if (!options?.channel) {
      throw new Error(
        "StreamingTranscriber is in dual-channel mode; sendAudio requires { channel }.",
      );
    }
    if (!this.channelNames!.includes(options.channel)) {
      throw new Error(
        `Unknown channel "${options.channel}"; declared channels: ${this.channelNames!.join(", ")}.`,
      );
    }
    this.ingestChannelAudio(options.channel, audio);
  }

  private ingestChannelAudio(name: string, audio: AudioData) {
    if (audio.byteLength === 0) return;
    const isFirst = !this.flushTimer;
    if (isFirst) this.startFlushTimer();
    const { samples, odd } = toInt16Samples(
      audio,
      this.channelOddByte.get(name),
    );
    this.channelOddByte.set(name, odd);
    const buf = this.channelBuffers!.get(name)!;
    const vadBuf = this.channelVadFloatBuffers!.get(name)!;
    let vadIdx = this.channelVadBufferIdx!.get(name)!;
    let received = this.channelSamplesReceived!.get(name)!;
    const vad = this.channelVads!.get(name)!;
    const sampleRate = this.params.sampleRate!;
    const frameSize = this.vadFrameSamples;

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      buf.push(s);
      vadBuf[vadIdx++] = s / 0x8000;
      received++;
      if (vadIdx === frameSize) {
        const result = vad.process(vadBuf);
        const frame: VadFrame = {
          ts: (received / sampleRate) * 1000,
          channel: name,
          active: result.active,
          rms: result.energy,
        };
        this.timeline!.pushFrame(frame);
        this.listeners.vad?.(frame);
        vadIdx = 0;
      }
    }

    this.channelVadBufferIdx!.set(name, vadIdx);
    this.channelSamplesReceived!.set(name, received);

    this.stoppedChannels.delete(name);
    // The other channel's first chunk can be as far away as this one is long.
    for (const heard of isFirst ? this.channelNames! : [name]) {
      this.channelDueAt.set(
        heard,
        Math.max(this.channelDueAt.get(heard)!, Date.now()) +
          (samples.length / sampleRate) * 1000,
      );
    }
  }

  /** Runs from the first audio of a session on. */
  private startFlushTimer() {
    this.channelOddByte.clear();
    this.stoppedChannels.clear();
    this.channelLack.clear();
    for (const name of this.channelNames!) {
      this.channelDueAt.set(name, Date.now());
      this.channelSilenceMs.set(name, 0);
    }
    this.flushTimer = setInterval(
      () => this.flushMix(),
      this.attributionParams!.flushIntervalMs,
    );
  }

  /**
   * Puts silence in the place of a channel that stopped delivering, as time
   * passes, so that the other one keeps flowing. If the missing audio arrives
   * after all, in one burst, the other channel gets as much silence, and both
   * are level again.
   * @param force - Level the channels now: nothing more is coming.
   */
  private fillStoppedChannels(force: boolean) {
    const samplesPerMs = this.params.sampleRate! / 1000;
    const [first, second] = this.channelNames!;
    for (const [name, other] of [
      [first, second],
      [second, first],
    ]) {
      const behindMs =
        (this.channelBuffers!.get(other)!.length -
          this.channelBuffers!.get(name)!.length) /
        samplesPerMs;
      const now = Date.now();
      // The other channel can be ahead of time, as a recording sent at once is.
      const lackMs =
        behindMs - Math.max(0, this.channelDueAt.get(other)! - now);
      const lostMs = this.lostAudioMs(name, lackMs, now);
      if (behindMs <= 0) continue;
      const fill = (ms: number) =>
        this.addSilence(name, Math.round(ms * samplesPerMs));
      if (force) {
        fill(behindMs);
        continue;
      }

      const dueAt = this.channelDueAt.get(name)!;
      const lateMs = now - dueAt;
      if (behindMs >= MAX_CHANNEL_DELAY_MS && lateMs >= MAX_CHANNEL_DELAY_MS) {
        this.stoppedChannels.add(name);
      }
      if (this.stoppedChannels.has(name)) {
        // Ahead of time by the allowed delay, so that the chunks of the other
        // channel do not wait.
        const ms = Math.min(
          behindMs,
          Math.max(0, lackMs + MAX_CHANNEL_DELAY_MS),
        );
        fill(ms);
        this.channelDueAt.set(
          name,
          Math.min(dueAt + ms, now + MAX_CHANNEL_DELAY_MS),
        );
        this.channelSilenceMs.set(name, this.channelSilenceMs.get(name)! + ms);
        continue;
      }
      if (lostMs > 0) {
        fill(lostMs);
        this.channelSilenceMs.set(
          name,
          this.channelSilenceMs.get(name)! + lostMs,
        );
        continue;
      }

      // The other channel's late audio puts this one behind. A channel that is
      // late itself is behind too, but its own audio is still to come.
      const silenceMs = this.channelSilenceMs.get(other)!;
      if (
        behindMs - Math.max(0, lateMs) >= MAX_CHANNEL_DELAY_MS &&
        silenceMs > 0
      ) {
        const ms = Math.min(behindMs, silenceMs);
        fill(ms);
        this.channelDueAt.set(other, this.channelDueAt.get(other)! - ms);
        this.channelSilenceMs.set(other, silenceMs - ms);
      }
    }
  }

  /**
   * The audio a channel lost in pauses that were each too short to count as a
   * stop, and that together hold the other channel's audio back: the least it
   * lacked for LOST_AUDIO_AFTER_MS.
   */
  private lostAudioMs(name: string, lackMs: number, now: number): number {
    if (lackMs < MAX_CHANNEL_DELAY_MS) {
      this.channelLack.delete(name);
      return 0;
    }
    const lack = this.channelLack.get(name) ?? { since: now, ms: lackMs };
    lack.ms = Math.min(lack.ms, lackMs);
    this.channelLack.set(name, lack);
    if (now - lack.since < LOST_AUDIO_AFTER_MS) return 0;
    this.channelLack.delete(name);
    return lack.ms;
  }

  private addSilence(name: string, samples: number) {
    const buf = this.channelBuffers!.get(name)!;
    for (let i = 0; i < samples; i++) buf.push(0);
    this.channelSamplesReceived!.set(
      name,
      this.channelSamplesReceived!.get(name)! + samples,
    );
  }

  private flushMix(force = false) {
    if (!this.channelNames || !this.channelBuffers) return;
    const bufs = this.channelNames.map((n) => this.channelBuffers!.get(n)!);
    const divisor = bufs.length;
    this.fillStoppedChannels(force);
    // Loop so a backlog (e.g. accumulated while a browser tab was throttled in
    // the background) drains as multiple sends, each capped at MAX_CHUNK_MS.
    // Without the cap a single message could exceed the server's 1000 ms input
    // duration limit and be rejected with code 3007.
    for (;;) {
      let mixLen = Infinity;
      for (const b of bufs) if (b.length < mixLen) mixLen = b.length;
      if (!Number.isFinite(mixLen) || mixLen === 0) return;
      // The streaming server rejects audio messages shorter than 50 ms with
      // `Input Duration Error`. Wait until both per-channel buffers have at
      // least minChunkSamples worth queued before emitting. The `force` path
      // (final flush on close) bypasses this so the trailing partial buffer
      // still gets through.
      if (!force && mixLen < this.minChunkSamples) return;
      if (mixLen > this.maxChunkSamples) mixLen = this.maxChunkSamples;
      const out = new Int16Array(mixLen);
      for (let i = 0; i < mixLen; i++) {
        let sum = 0;
        for (let c = 0; c < divisor; c++) sum += bufs[c][i];
        const avg = Math.round(sum / divisor);
        out[i] = avg < -32768 ? -32768 : avg > 32767 ? 32767 : avg;
      }
      for (const b of bufs) b.splice(0, mixLen);
      try {
        this.send(out.buffer);
      } catch (err) {
        this.listeners.error?.(err as Error);
        return;
      }
    }
  }

  /**
   * Fill in words whose per-word VAD attribution was `"unknown"` by looking
   * at the dominant non-`"unknown"` channel among ±N neighbors in the same
   * turn. Words with no non-`"unknown"` neighbors stay `"unknown"`. Confident
   * per-word VAD decisions are never modified.
   *
   * Local temporal heuristic — ignores `speaker_label`, so it works even when
   * AAI's diarization re-uses the same label for two physically distinct
   * voices. Each resolved word gets `channelResolved: true` so downstream
   * renderers can distinguish inferred channels from directly-measured ones.
   */
  private resolveUnknownChannelsByWindow(turn: TurnEvent): void {
    if (!this.attributionParams) return;
    const window = this.attributionParams.resolutionWindowWords;
    const words = turn.words;
    let mutated = false;

    for (let i = 0; i < words.length; i++) {
      if (words[i].channel !== "unknown") continue;
      const tally = new Map<string, number>();
      const lo = Math.max(0, i - window);
      const hi = Math.min(words.length - 1, i + window);
      for (let j = lo; j <= hi; j++) {
        if (j === i) continue;
        const ch = words[j].channel;
        if (!ch || ch === "unknown") continue;
        tally.set(ch, (tally.get(ch) ?? 0) + 1);
      }
      if (tally.size === 0) continue;

      // Pick the dominant neighbor channel. Ties → leave `"unknown"` (rare;
      // would require an equal count of mic and system neighbors).
      let top: string | undefined;
      let topCount = 0;
      let tied = false;
      for (const [name, count] of tally) {
        if (count > topCount) {
          top = name;
          topCount = count;
          tied = false;
        } else if (count === topCount) {
          tied = true;
        }
      }
      if (top && !tied) {
        words[i].channel = top;
        words[i].channelResolved = true;
        mutated = true;
      }
    }

    // Recompute the rollup only if any per-word channel changed.
    if (mutated) turn.channel = rollUpTurnChannel(words);
  }

  /**
   * Fill `"unknown"` words by looking up the speaker's session-wide channel
   * evidence. For each `speaker_label`, sums active VAD frame RMS per channel
   * across every word the speaker has uttered to date. A speaker is
   * "resolvable" if their total evidence clears
   * `speakerHistoryMinRmsEvidence` and their top channel exceeds the
   * runner-up by `speakerHistoryDominanceRatio`.
   *
   * Only touches `"unknown"` words. Confident per-word VAD decisions are
   * never modified. `speaker_label` is never modified.
   */
  private resolveUnknownChannelsBySpeakerHistory(turn: TurnEvent): void {
    if (!this.timeline || !this.attributionParams || !this.speakerHistory)
      return;
    const minEvidence = this.attributionParams.speakerHistoryMinRmsEvidence;
    const dominanceRatio = this.attributionParams.speakerHistoryDominanceRatio;

    // 1. Accumulate evidence from this turn's words.
    for (const w of turn.words) {
      if (!w.speaker) continue;
      const frames = this.timeline.framesInWindow(w.start, w.end);
      let entry = this.speakerHistory.get(w.speaker);
      if (!entry) {
        entry = new Map();
        this.speakerHistory.set(w.speaker, entry);
      }
      for (const f of frames) {
        if (!f.active) continue;
        entry.set(f.channel, (entry.get(f.channel) ?? 0) + f.rms);
      }
    }

    // 2. Fill unknown words whose speakers have dominant evidence.
    let mutated = false;
    for (const w of turn.words) {
      if (w.channel !== "unknown" || !w.speaker) continue;
      const entry = this.speakerHistory.get(w.speaker);
      if (!entry || entry.size === 0) continue;
      let total = 0;
      let topName: string | undefined;
      let topScore = 0;
      let runnerScore = 0;
      for (const [name, score] of entry) {
        total += score;
        if (score > topScore) {
          runnerScore = topScore;
          topScore = score;
          topName = name;
        } else if (score > runnerScore) {
          runnerScore = score;
        }
      }
      if (total < minEvidence) continue;
      if (runnerScore > 0 && topScore < dominanceRatio * runnerScore) continue;
      if (topName) {
        w.channel = topName;
        w.channelResolved = true;
        mutated = true;
      }
    }

    if (mutated) turn.channel = rollUpTurnChannel(turn.words);
  }

  /**
   * Update the streaming configuration mid-stream.
   * @param config - The fields to update, by their snake_case wire names or
   * the camelCase names of the connection params. Unrecognized keys are sent
   * unchanged, with a warning.
   */
  updateConfiguration(config: StreamingUpdateConfigurationParams) {
    const {
      min_end_of_turn_silence_when_confident,
      min_turn_silence,
      ...rest
    } = toUpdateConfigurationFields(config) as Omit<
      StreamingUpdateConfiguration,
      "type"
    >;
    if (min_end_of_turn_silence_when_confident !== undefined) {
      if (min_turn_silence !== undefined) {
        console.warn(
          "[Deprecation Warning] Both `min_end_of_turn_silence_when_confident` and `min_turn_silence` are set. Using `min_turn_silence`; `min_end_of_turn_silence_when_confident` is deprecated.",
        );
      } else {
        console.warn(
          "[Deprecation Warning] `min_end_of_turn_silence_when_confident` is deprecated and will be removed in a future release. Please use `min_turn_silence` instead.",
        );
      }
    }
    const effective =
      min_turn_silence ?? min_end_of_turn_silence_when_confident;
    const message: StreamingUpdateConfiguration = {
      type: "UpdateConfiguration",
      ...rest,
      ...(effective !== undefined ? { min_turn_silence: effective } : {}),
    };
    this.send(JSON.stringify(message));
  }

  /**
   * Force the current turn to end immediately.
   */
  forceEndpoint() {
    const message: StreamingForceEndpoint = {
      type: "ForceEndpoint",
    };
    this.send(JSON.stringify(message));
  }

  /**
   * Reset the server's inactivity timer. Only needed when the session was
   * created with `inactivityTimeout` and no audio is being sent.
   */
  keepAlive() {
    const message: StreamingKeepAlive = {
      type: "KeepAlive",
    };
    this.send(JSON.stringify(message));
  }

  /**
   * Awaits the session-termination frame, bounded by `timeoutMs`. Resolves
   * with the frame, or `undefined` when the timeout or a socket close comes
   * first.
   */
  private async waitForTermination(
    sessionTerminated: Promise<TerminationEvent | undefined>,
    timeoutMs: number,
  ): Promise<TerminationEvent | undefined> {
    if (timeoutMs <= 0) {
      return sessionTerminated;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        sessionTerminated,
        new Promise<undefined>((resolve) => {
          timer = setTimeout(() => resolve(undefined), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      this.sessionTerminatedResolve = undefined;
    }
  }

  private send(data: BufferLike) {
    if (!this.socket || this.socket.readyState !== this.socket.OPEN) {
      throw new Error("Socket is not open for communication");
    }
    this.socket.send(data);
  }

  /**
   * Close the connection to the server.
   * @param waitForSessionTermination - Wait for the server's `Termination`
   * frame before closing the socket. While waiting you still receive the final
   * transcript and the session information.
   * @param terminationTimeout - How long to wait for that frame, in
   * milliseconds. `0` waits indefinitely. The socket closes either way.
   * @returns The `Termination` frame (`audio_duration_seconds`,
   * `session_duration_seconds`), or `undefined` when `close()` did not wait
   * for it or it did not arrive before the timeout or the socket closed.
   * The `close` listener is called before this resolves, unless the session
   * never opened or the socket had already closed and reported it.
   */
  async close(
    waitForSessionTermination = true,
    terminationTimeout = DEFAULT_TERMINATION_TIMEOUT_MS,
  ): Promise<TerminationEvent | undefined> {
    let termination: TerminationEvent | undefined;
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = undefined;
      // Best-effort: drain any final partial mix so the server gets the tail.
      // Bypass the 50ms floor here since this is the last flush; if the tail
      // is <50ms the server will reject that single message, but we'd lose
      // the audio either way.
      this.flushMix(true);
    }
    if (this.socket) {
      if (this.socket.readyState === this.socket.OPEN) {
        if (waitForSessionTermination) {
          const sessionTerminatedPromise = new Promise<
            TerminationEvent | undefined
          >((resolve) => {
            this.sessionTerminatedResolve = resolve;
          });
          this.socket.send(terminateSessionMessage);
          termination = await this.waitForTermination(
            sessionTerminatedPromise,
            terminationTimeout,
          );
        } else {
          this.socket.send(terminateSessionMessage);
        }
      }
      if (this.socket?.removeAllListeners) {
        this.socket.removeAllListeners();
        // Closing a still-CONNECTING socket (close() racing connect()) makes
        // `ws` emit `error` on the next tick; keep a sink attached so that
        // emit cannot become an uncaughtException.
        this.socket.onerror = () => {};
      }
      this.socket.close();
      // The socket's own close event is detached above, so report the
      // client-initiated close here, before the listeners are cleared.
      this.emitClose(
        1000,
        termination ? "Session ended" : "Closed by the client",
      );
    }

    this.listeners = {};
    this.socket = undefined;
    return termination;
  }
}
