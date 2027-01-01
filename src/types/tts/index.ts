import type { TextToSpeechError } from "../../utils/errors/tts";
import type { LiteralUnion } from "../helpers";

/**
 * Types of the Text-to-Speech API: the HTTP route `POST /v1/speech` and the
 * WebSocket session on `/v1/ws`. Request bodies and server frames keep the
 * API's snake_case names; values the SDK derives (response headers, session
 * parameters) are camelCase, as elsewhere in this SDK.
 */

/** Codec of the audio the API returns. */
export type TextToSpeechEncoding =
  | "pcm_s16le"
  | "pcm_mulaw"
  | "pcm_alaw"
  | "mp3";

/** Container of a PCM or G.711 response on the HTTP route. */
export type TextToSpeechContainer = "raw" | "wav";

/** Sample rates the API produces, in Hz. */
export type TextToSpeechSampleRate =
  | 8000
  | 16000
  | 22050
  | 24000
  | 44100
  | 48000;

/**
 * MP3 bit rates the API accepts, in bits per second. At most 64000 at a
 * `sample_rate` of 8000.
 */
export type TextToSpeechMp3BitRate = 32000 | 48000 | 64000 | 96000 | 128000;

/**
 * The language, by its English name: `english` (the default), `spanish`,
 * `german`, `french`, `italian` or `portuguese`, which both models speak,
 * and `japanese`, `vietnamese`, `chinese`, `swedish`, `dutch`, `russian`,
 * `danish`, `hindi`, `arabic`, `norwegian`, `romanian`, `finnish`, `korean`,
 * `urdu`, `catalan`, `hebrew`, `turkish`, `cantonese` or `afrikaans`, which
 * only `assemblyai-tts-1-1` speaks. Case-insensitive.
 */
export type TextToSpeechLanguage =
  | "english"
  | "spanish"
  | "german"
  | "french"
  | "italian"
  | "portuguese"
  | "japanese"
  | "vietnamese"
  | "chinese"
  | "swedish"
  | "dutch"
  | "russian"
  | "danish"
  | "hindi"
  | "arabic"
  | "norwegian"
  | "romanian"
  | "finnish"
  | "korean"
  | "urdu"
  | "catalan"
  | "hebrew"
  | "turkish"
  | "cantonese"
  | "afrikaans";

/**
 * The models of the Text-to-Speech API. `assemblyai-tts-1-1` speaks all 25
 * languages of `TextToSpeechLanguage` and is the default model of each.
 * `assemblyai-tts-1` speaks the first six.
 */
export type TextToSpeechModel = "assemblyai-tts-1" | "assemblyai-tts-1-1";

/** Options shared by an HTTP request and a session: the voice and the audio. */
export type TextToSpeechVoiceOptions = {
  /**
   * The voice: a voice of the AssemblyAI voice library by its slug, such as
   * `aai-montgomery`, `aai-alba` or `aai-michael`; a voice's ID (a UUID); or
   * the slug of one of the account's own cloned voices. The dashboard shows
   * the value that names each voice. Defaults to the default voice of the
   * language (English when `language` is left out), such as
   * `aai-antonioluis` in Spanish, `aai-magdalena` in German, `aai-giada` in
   * Italian, `aai-nelson` in Portuguese and `aai-donatien` in French. The
   * defaults may change: name a voice to keep the same one.
   */
  voice_id?: string;
  /**
   * The model to run on: `assemblyai-tts-1-1` or `assemblyai-tts-1`.
   * Defaults to the region's default model of the language,
   * `assemblyai-tts-1-1` in every language. Leave it out unless you need a
   * particular model, such as `assemblyai-tts-1` for one of the six
   * languages it speaks. A library voice of a language only
   * `assemblyai-tts-1-1` speaks works only on that model: with
   * `assemblyai-tts-1` it is refused `voice_not_paired`.
   */
  model_id?: LiteralUnion<TextToSpeechModel, string>;
  /**
   * Defaults to the voice's own language (English for `aai-montgomery`). Each model
   * speaks a voice in any of its languages, usually best in the voice's own.
   */
  language?: LiteralUnion<TextToSpeechLanguage, string>;
  /** Output sample rate in Hz. Defaults to 24000. */
  sample_rate?: TextToSpeechSampleRate;
  /** Output codec. Defaults to `pcm_s16le`. A session streams PCM or G.711 only. */
  encoding?: LiteralUnion<TextToSpeechEncoding, string>;
  /**
   * `true` renews the biometric consent of the cloned voice in `voice_id`; a
   * cloned voice expires 60 days after its consent was last given. Needs
   * `voice_id` (`422 invalid_parameter` without it). Refused with `not_owner`
   * (422, `param: "extend_biometric_consent"`) on a voice the account does
   * not own, and with `biometric_terms_not_accepted` (403, not retryable)
   * until the account accepts the biometric data terms on the data controls
   * page of the AssemblyAI dashboard. `voiceExpiresAt` on the response shows
   * the new expiry after `synthesize()`; after `stream()` it is the expiry as
   * the request started, because the headers leave with the first audio.
   */
  extend_biometric_consent?: boolean;
};

/**
 * The body of `POST /v1/speech`. From plain JavaScript, the client also
 * takes the camelCase names `voiceId`, `modelId`, `sampleRate`, `bitRate`
 * and `extendBiometricConsent`: each is sent as its snake_case field, with a
 * warning once per process, and the API checks it as that field. When both
 * names are given with different values, the snake_case value is sent.
 */
export type TextToSpeechRequest = TextToSpeechVoiceOptions & {
  /** 1 to 5,000 characters. */
  text: string;
  /** `raw` (the default) or `wav`, with a PCM or G.711 encoding only. */
  container?: TextToSpeechContainer;
  /**
   * MP3 bit rate in bits per second: 32000, 48000, 64000 (the default),
   * 96000 or 128000; at most 64000 at a `sample_rate` of 8000. With
   * `encoding: "mp3"` only.
   */
  bit_rate?: TextToSpeechMp3BitRate;
};

/** Per-request options of the HTTP client. */
export type TextToSpeechRequestOptions = {
  /**
   * Milliseconds until the request is aborted with a `DOMException` named
   * `TimeoutError`. For `synthesize()` the whole request, 610 000 by default
   * (the response waits for the complete audio; the API caps a request at
   * 600 seconds). For `stream()` the wait for the headers and first audio,
   * 30 000 by default; each later read of the body is bounded by
   * `readTimeout` instead. `0` or `Infinity` turns it off.
   *
   * On Node, the built-in `fetch` also gives up after 300 seconds without
   * response headers (undici's `headersTimeout`), so a `synthesize()` longer
   * than that fails with a `TypeError` first. For longer requests use
   * `stream()`, or raise that limit with
   * `setGlobalDispatcher(new Agent({ headersTimeout: 610_000 }))` from the
   * `undici` package.
   */
  timeout?: number;
  /**
   * For `stream()`: milliseconds a read of the body may wait for audio,
   * 30 000 by default; `0` turns it off. Only the time a read spends waiting
   * counts, so playback at its own pace never trips it. A body that stalls
   * without being reset (a dropped NAT mapping, a hung proxy) then ends with
   * the same retryable `TextToSpeechError` as a cut, and the connection is
   * released.
   */
  readTimeout?: number;
  /**
   * An external abort signal, combined with the timeout. Aborting it rejects
   * the request with the signal's reason; for `stream()` it also stops the
   * download of the body, and the iteration throws that reason. One signal
   * can serve many requests: each detaches from it when it ends.
   */
  signal?: AbortSignal;
};

/** What the response headers of a `200` say about the audio. */
export type TextToSpeechResponseInfo = {
  /** The request's id (`X-Request-Id`). Quote it in support requests. */
  requestId?: string;
  /** The region that served the request, such as `us-east-1`. */
  region?: string;
  /** The model that spoke, such as `assemblyai-tts-1` or `assemblyai-tts-1-1`. */
  model?: string;
  /** The voice that spoke: the request's `voice_id`, or the default voice's slug. */
  voiceId?: string;
  language?: string;
  /** The codec used, in canonical form (`pcm_mulaw`, never `mulaw`). */
  encoding?: string;
  sampleRate?: number;
  /** `raw` or `wav`; absent for MP3. */
  container?: string;
  bitRate?: number;
  /** The response's `Content-Type`, such as `audio/pcm;rate=24000;channels=1`. */
  contentType?: string;
  /**
   * For a cloned voice of the account: its expiry as a Unix time in seconds,
   * after the request's consent renewal on `synthesize()`. On a stream, the
   * value as the stream started: the headers leave with the first audio,
   * before any renewal.
   */
  voiceExpiresAt?: number;
  /**
   * The characters the request bills. On a stream, the value as the stream
   * started: the headers leave with the first audio, before the outcome is
   * known, so a body cut by a server failure bills 0 instead.
   */
  billedCharacters?: number;
  /** The audio's duration in milliseconds, on a complete response. */
  audioDurationMs?: number;
  /**
   * Body fields the API did not recognize and ignored
   * (`X-TTS-Unknown-Params`), such as a misspelled `samplerate` for
   * `sample_rate`. The API lists at most 16, sorted, and shows a name it
   * cannot echo as `<invalid>`. Absent when every field was known.
   */
  unknownParams?: string[];
};

/** The result of `synthesize()`: the whole audio, with its headers. */
export type TextToSpeechResponse = TextToSpeechResponseInfo & {
  /** The audio in the requested encoding and container, complete. */
  audio: Uint8Array;
};

/**
 * Parameters of `createTemporaryToken()`. The token is a short-lived
 * credential for a session or an HTTP request made from a user's device:
 * mint a new one for every connection, reconnects included, and for every
 * HTTP request, and keep `expires_in_seconds` short.
 */
export type TextToSpeechTokenParams = {
  /** 1 to 600 seconds the token can wait before it opens a session. */
  expires_in_seconds: number;
  /** At least 60: caps the duration of the session the token opens. */
  max_session_duration_seconds?: number;
};

/** Per-request options of `createTemporaryToken()`. */
export type TextToSpeechTokenRequestOptions = {
  /** The token host to use instead of the one of the client's zone. */
  tokenBaseUrl?: string;
  /**
   * Milliseconds until the request is aborted with a `DOMException` named
   * `TimeoutError`, 30 000 by default. `0` or `Infinity` turns it off.
   */
  timeout?: number;
  /**
   * An external abort signal, combined with the timeout. Aborting it rejects
   * the request with the signal's reason. One signal can serve many requests:
   * each detaches from it when it ends.
   */
  signal?: AbortSignal;
};

/**
 * Parameters of a `TextToSpeechSession`, in camelCase. The session ignores
 * the snake_case names (`voice_id`, `sample_rate`, ...) and warns once per
 * process when it gets one.
 */
export type TextToSpeechSessionParams = {
  /** See `TextToSpeechVoiceOptions.voice_id`. */
  voiceId?: string;
  /** See `TextToSpeechVoiceOptions.model_id`. */
  modelId?: LiteralUnion<TextToSpeechModel, string>;
  language?: LiteralUnion<TextToSpeechLanguage, string>;
  /** Defaults to 24000. */
  sampleRate?: TextToSpeechSampleRate;
  /** `pcm_s16le` (default), `pcm_mulaw` or `pcm_alaw`. A session has no MP3 or container. */
  encoding?: LiteralUnion<Exclude<TextToSpeechEncoding, "mp3">, string>;
  /**
   * Whether the API sends each request's word timings, as `wordTimestamps`
   * events. Off by default here. Sent as `word_timestamps`.
   */
  wordTimestamps?: boolean;
  /**
   * The earlier name of `wordTimestamps`, also sent as `word_timestamps`.
   * When both are given with different values, the session throws.
   * @deprecated Use `wordTimestamps`.
   */
  wordBoundaries?: boolean;
  /**
   * Seconds (5 to 120, default 120) without a frame in either direction
   * after which the API closes the session (3006 `inactivity_timeout`,
   * retryable). See `keepAlive()`.
   */
  inactivityTimeout?: number;
  /**
   * `true` renews the biometric consent of the cloned voice in `voiceId`.
   * Needs `voiceId`. `connect()` is refused with `not_owner` (close 3006,
   * `param: "extend_biometric_consent"`) on a voice the account does not
   * own, and with `biometric_terms_not_accepted` (close 3006, not retryable)
   * until the account accepts the biometric data terms on the data controls
   * page of the AssemblyAI dashboard. The `Termination` summary's
   * `voice_expires_at` shows the new expiry.
   */
  extendBiometricConsent?: boolean;
  /**
   * A temporary token, for a session opened on a user's device. It is sent
   * instead of the API key and opens one connection: to reconnect, pass a
   * new token to `connect({ token })`. The API may refuse a token it has
   * already seen, and always refuses an expired one, with close code 1008
   * (`unauthorized`).
   */
  token?: string;
  /** The API key; the client's key is used when neither this nor `token` is given. */
  apiKey?: string;
  /** Defaults to `wss://tts.us.assemblyai.com/v1/ws`; `wss://tts.eu.assemblyai.com/v1/ws` for the EU zone. */
  websocketBaseUrl?: string;
  /** Milliseconds to wait for the handshake and `Begin`. Defaults to 10 000. */
  connectTimeout?: number;
  /**
   * Milliseconds without a message from the API after which `close()` stops
   * waiting for `Termination` and drops the audio still to come; `0` waits
   * indefinitely. Defaults to 35 000, a little over the API's own 30 s limit
   * for a stalled drain.
   */
  terminateTimeout?: number;
};

/** The first frame of a session: it is open and configured. */
export type TtsBeginEvent = {
  type: "Begin";
  /** The session id. Quote it in support requests. */
  id: string;
  /** Unix time in seconds at which the session's maximum duration ends. */
  expires_at: number;
  /**
   * The session as created: effective parameters, `model`, `voice_id`,
   * `limits` and more. The SDK fills in the word timings keys under both
   * names, whichever names the API sent.
   */
  configuration: Record<string, unknown> & {
    /**
     * Whether the session sends word timings. `false` with
     * `word_timestamps_requested: true` means the API could not supply them
     * for this session.
     */
    word_timestamps?: boolean;
    /** Whether the session asked for word timings. */
    word_timestamps_requested?: boolean;
    /** @deprecated Use `word_timestamps`, which has the same value. */
    word_boundaries?: boolean;
    /** @deprecated Use `word_timestamps_requested`, which has the same value. */
    word_boundaries_requested?: boolean;
  };
};

/** A piece of a request's audio. */
export type TtsAudioEvent = {
  type: "Audio";
  /** Raw codec bytes, decoded from the frame's base64. */
  audio: Uint8Array;
  /** The request the audio belongs to. */
  flush_id: number;
};

/** A request's audio has all been delivered. */
export type TtsFlushDoneEvent = {
  type: "FlushDone";
  flush_id: number;
  /** The playback duration of the request's audio; `0` for nothing to speak. */
  audio_duration_ms: number;
};

export type TtsWord = {
  /**
   * One unit of the request's text, verbatim, punctuation attached: a
   * whitespace-delimited token, except in `japanese`, `chinese` and
   * `cantonese`, where each Han, hiragana or katakana character is a unit of
   * its own and a run of other letters or digits stays whole (`我用iPhone15`
   * gives `我`, `用`, `iPhone15`). In every language the words joined give
   * the text without its whitespace.
   */
  word: string;
  /** Milliseconds on the session's whole audio timeline; subtract `audio_start_ms` for the request's. */
  start: number;
  end: number;
  confidence: number;
};

/**
 * Word timings of a request, best effort, after its `FlushDone`. In
 * Japanese, Chinese and Cantonese a long request often gets no timings:
 * flush every sentence or two to keep them.
 */
export type TtsWordTimestampsEvent = {
  type: "WordTimestamps";
  flush_id: number;
  /** Where the request's audio starts on the session's timeline. */
  audio_start_ms: number;
  words: TtsWord[];
};

/**
 * The same word timings as `TtsWordTimestampsEvent`, under the earlier name
 * that the `wordBoundaries` listener receives.
 * @deprecated Use `TtsWordTimestampsEvent` and the `wordTimestamps` event.
 */
export type TtsWordBoundariesEvent = Omit<TtsWordTimestampsEvent, "type"> & {
  type: "WordBoundaries";
};

/** The answer to a `Cancel`. */
export type TtsCancelledEvent = {
  type: "Cancelled";
  /** Audio streamed for the cancelled request before it stopped. */
  audio_duration_seconds: number;
};

/** The session's summary, after `Terminate`. */
export type TtsTerminationEvent = {
  type: "Termination";
  session_duration_seconds: number;
  /** The billed characters. */
  total_input_char_length: number;
  audio_duration_seconds: number;
  voice_expires_at?: number | null;
};

/** The frame that precedes a failure close. */
export type TtsErrorMessage = {
  type: "Error";
  /** The WebSocket close code that follows. */
  error_code: number;
  error: string;
  /** The stable cause, such as `voice_not_found` or `rate_limited`. */
  error_type: string;
  retryable: boolean;
  param: string | null;
  retry_after_seconds: number | null;
};

export type TextToSpeechSessionEvents =
  | "begin"
  | "audio"
  | "flushDone"
  | "wordTimestamps"
  // Deprecated: the earlier name of `wordTimestamps`.
  | "wordBoundaries"
  | "cancelled"
  | "termination"
  | "error"
  | "close";

export type TextToSpeechSessionListeners = {
  begin?: (event: TtsBeginEvent) => void;
  audio?: (event: TtsAudioEvent) => void;
  flushDone?: (event: TtsFlushDoneEvent) => void;
  wordTimestamps?: (event: TtsWordTimestampsEvent) => void;
  /** @deprecated Use `wordTimestamps`, which receives the same events. */
  wordBoundaries?: (event: TtsWordBoundariesEvent) => void;
  cancelled?: (event: TtsCancelledEvent) => void;
  termination?: (event: TtsTerminationEvent) => void;
  error?: (error: TextToSpeechError) => void;
  close?: (code: number, reason: string) => void;
};
