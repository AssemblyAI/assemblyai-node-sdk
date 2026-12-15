import { LiteralUnion } from "../helpers";

/**
 * The speech models available on the synchronous transcription API.
 */
export type SyncSpeechModel = LiteralUnion<"universal-3-5-pro", string>;

/**
 * The default speech model for synchronous transcription.
 */
export const defaultSyncSpeechModel: SyncSpeechModel = "universal-3-5-pro";

/**
 * Audio input for synchronous transcription: a local file path or
 * data URL (file system access requires Node.js, Bun, or Deno), raw audio
 * bytes, a Blob/File, or a readable stream.
 *
 * URLs are not accepted — the sync API has no URL ingestion; use
 * `client.transcripts` for URL or asynchronous transcription.
 */
export type SyncAudioInput =
  | string
  | Uint8Array
  | ArrayBuffer
  | Blob
  | ReadableStream<Uint8Array>
  | NodeJS.ReadableStream;

/**
 * Audio for a live upload (`client.sync.transcribeLive()`): pieces delivered
 * as the producer has them ready — an async iterable (Node streams included),
 * a sync iterable, or a web `ReadableStream` of `Uint8Array` chunks.
 *
 * Audio you already hold whole (bytes, a Blob, a file path) belongs in
 * `client.sync.transcribe()`, which is faster for it; the live route rejects
 * those by name.
 */
export type SyncLiveAudioInput =
  | AsyncIterable<Uint8Array>
  | Iterable<Uint8Array>
  | ReadableStream<Uint8Array>
  | NodeJS.ReadableStream;

/**
 * Options for a synchronous transcription request.
 *
 * `sample_rate` and `channels` are required only for raw PCM audio — WAV
 * carries them in its header. `model` is sent as the `X-AAI-Model` routing
 * header and is never included in the request body.
 */
export type SyncTranscriptionConfig = {
  /**
   * The sync speech model to route to, sent as the `X-AAI-Model` header.
   * Defaults to `"universal-3-5-pro"`.
   */
  model?: SyncSpeechModel;
  /**
   * Custom transcription instruction. Maximum 6000 characters — longer
   * prompts are rejected.
   */
  prompt?: string;
  /**
   * Terms to bias the decoder towards. Whitespace is stripped and empty
   * terms are dropped. Maximum 100 terms and 8000 characters in total —
   * longer lists are rejected.
   */
  keyterms_prompt?: string[];
  /**
   * Prior turns from the same conversation, oldest first, most recent last.
   * A single string is treated as one turn. Capped at 500 turns and 16000
   * characters in total — over-cap context is trimmed (oldest turns dropped
   * first), not rejected.
   */
  conversation_context?: string | string[];
  /**
   * ISO 639-1 codes for the language(s) of the audio, plus `en_au` and
   * `en_uk` for English with Australian or British spelling — a single-element
   * array (e.g. `["es"]`) for monolingual audio, or several codes (e.g.
   * `["en", "es"]`) for multilingual audio. Ignored when `prompt` is set.
   * Defaults to English. Supported: en, en_au, en_uk, es, de, fr, it, pt,
   * tr, nl, sv, no, da, fi, hi, vi, ar, he, ja, ur, zh, ko, ca, gl, ru, ro,
   * et, fa, yue, af, mr, zu, xh, nn.
   */
  language_codes?: string[];
  /**
   * The source sample rate in Hz. Required for raw PCM audio; ignored for
   * WAV.
   */
  sample_rate?: number;
  /**
   * The channel count (1 for mono, 2 for stereo). Required for raw PCM
   * audio; ignored for WAV.
   */
  channels?: number;
  /**
   * Whether to compute per-word `start`/`end` timestamps. When `true`,
   * words carry accurate timestamps at a small latency cost. Defaults to
   * `false`: no timestamps are returned.
   */
  timestamps?: boolean;
  /**
   * Whether to label each word with its speaker (`SyncWord.speaker` and
   * `SyncWord.speaker_confidence`). Turns on `timestamps`, which the labels
   * need. Defaults to `false`.
   *
   * A labelled `transcribe()` sends the audio in one request to
   * `POST /v1/transcribe`, where diarization runs alongside transcription, so
   * the request takes the longer of the two. On a live upload
   * (`transcribeLive()`, `openLive()`) diarization starts once the audio
   * ends, so the wait after the last chunk includes it.
   */
  speaker_labels?: boolean;
};

/**
 * Client-side options for a synchronous transcription request.
 * These are not sent to the server.
 */
export type SyncTranscribeOptions = {
  /**
   * The request deadline in milliseconds, measured from the start of the
   * request. Spans the upload and the transcription. Defaults to 180 000;
   * the sync API caps audio at 120 seconds.
   */
  timeout?: number;
  /**
   * An `AbortSignal` that drops the request when aborted.
   */
  signal?: AbortSignal;
};

/**
 * Client-side options for a live upload (`transcribeLive()` / `openLive()`).
 * These are not sent to the server.
 */
export type SyncLiveOptions = {
  /**
   * The request deadline in milliseconds, measured from the start of the
   * request. Spans the upload and the transcription. Defaults to 180 000;
   * the sync API caps audio at 120 seconds.
   */
  timeout?: number;
  /**
   * An `AbortSignal` that drops the request when aborted. `openLive()`
   * sessions manage their own; pass one here to cancel a `transcribeLive()`
   * call from outside.
   */
  signal?: AbortSignal;
};

/**
 * A single word in a sync transcript.
 *
 * `start`/`end` are in milliseconds and present only when the request set
 * `timestamps: true` or `speaker_labels: true`; otherwise they are omitted.
 * `speaker` and `speaker_confidence` are present only when the request set
 * `speaker_labels: true`.
 */
export type SyncWord = {
  /** The text of the word. */
  text: string;
  /**
   * The start time of the word in milliseconds. Absent unless `timestamps`
   * or `speaker_labels` was requested, and on a word the aligner could not
   * time.
   */
  start?: number;
  /**
   * The end time of the word in milliseconds. Absent unless `timestamps`
   * or `speaker_labels` was requested, and on a word the aligner could not
   * time.
   */
  end?: number;
  /** The confidence score of the word, in the range 0-1. */
  confidence: number;
  /**
   * The speaker of the word: a letter, `A` for the first speaker heard, then
   * `B`, and so on. Absent unless `speaker_labels` was requested.
   */
  speaker?: string;
  /**
   * The confidence of the `speaker` label, in the range 0-1. Absent unless
   * `speaker_labels` was requested, and on a word diarization has no
   * confidence for.
   */
  speaker_confidence?: number;
};

/**
 * The result of a synchronous transcription request.
 */
export type SyncTranscriptResponse = {
  /** The full transcript text. */
  text: string;
  /**
   * Per-word confidence, plus `start`/`end` timings when the request set
   * `timestamps: true`, and timings and speakers when it set
   * `speaker_labels: true`.
   */
  words: SyncWord[];
  /** The overall transcript confidence, in the range 0-1. */
  confidence: number;
  /** The total audio duration in milliseconds. */
  audio_duration_ms: number;
  /**
   * The server-generated UUID for this request. Record it to correlate a
   * request with support.
   */
  session_id: string;
  /**
   * The end-to-end server-side request time in milliseconds. `undefined`
   * when the server predates the field.
   */
  request_time_ms?: number;
  /**
   * Live uploads only (`transcribeLive`, `openLive`): milliseconds from the
   * last audio byte the server received to the finished transcript.
   * `request_time_ms` on a live upload includes the recording, so compare
   * latency with this field. With `speaker_labels` it includes diarization.
   * `undefined` on `transcribe` and from servers that predate the field.
   */
  post_speech_ms?: number;
};
