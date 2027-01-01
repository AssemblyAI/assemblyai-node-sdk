# Changelog

## [4.45.2]

- Deprecate the streaming speech model `whisper-rt`, which retires on March 31, 2027. A connection that uses it now logs a deprecation warning. Use `assemblyai-stt-3-7-realtime` instead. It supports fewer languages, so check that yours is covered before switching

## [4.45.1]

- Fix `TextToSpeechSession` dropping audio of a long reply that is played at normal speed while it is read
- Fix `speak()` and `audio()` throwing right after `cancel()` while the loop of the cancelled reply had not ended
- `TextToSpeechSession.close()` no longer throws an error that the `error` listener received
- `TextToSpeechSession` notices a connection that died without being closed: on Node.js, Deno and Bun it pings the API every 10 seconds and ends with a retryable 1006 after 20 to 30 seconds without an answer
- Fix a Text-to-Speech `timeout` or `connectTimeout` of `0` or `Infinity` failing at once: both now mean no limit
- Fix `StreamingTranscriber` and `TextToSpeechSession` on Cloudflare Workers, where no session could open
- Fix the SDK not loading on Cloudflare Workers where `process` has no `versions` (#73)
- Fix `client.tts.createTemporaryToken()` waiting up to 300 seconds for an answer that never comes: it now gives up after 30 seconds, and takes `timeout` (milliseconds, `0` for no limit) and `signal` like `synthesize()` and `stream()`
- Rename the word timings setting of a Text-to-Speech session to the API's current name: the session option `wordTimestamps` (sent as `word_timestamps`), the `wordTimestamps` event and its type `TtsWordTimestampsEvent` (`type: "WordTimestamps"`, with the same `flush_id`, `audio_start_ms` and `words` as before). The session now always sends `word_timestamps`, never `word_boundaries`, so the API answers with `WordTimestamps` frames and with the `word_timestamps` and `word_timestamps_requested` keys in `Begin.configuration`. Word timings stay off unless asked for. `wordBoundaries`, the `wordBoundaries` event and `TtsWordBoundariesEvent` are deprecated and keep working: the option is sent as `word_timestamps`, a `wordBoundaries` listener receives every word timings event with `type: "WordBoundaries"`, and `Begin.configuration` carries the word timings keys under both names. `wordTimestamps` and `wordBoundaries` with different values throw when the session is created. A session still reads the `WordBoundaries` frames and the earlier `Begin` keys of an API that predates `word_timestamps`. The snake_case warning now also names `word_timestamps`, and points `word_boundaries` at `wordTimestamps`

## [4.45.0]

- Change the default LLM Gateway host to the regional `https://llmgw.us.assemblyai.com` (was `https://llm-gateway.assemblyai.com`). For the EU data zone, set `llmGatewayBaseUrl` to `https://llmgw.eu.assemblyai.com`

## [4.44.2]

- Fix `client.streaming.transcriber()` ignoring the client's `streamingBaseUrl`: it connected to `streaming.assemblyai.com` even when a data zone was set. The transcriber now connects to the `streamingBaseUrl` host, unless `websocketBaseUrl` is given. `streamingBaseUrl` can be an `https://` or a `wss://` URL, for `createTemporaryToken()` as well

## [4.44.1]

- Add resumable speaker labels to streaming: `resumable` (sent as `resumable`) keeps a `speakerLabels` session's speaker state for 3 minutes after it ends, and `resumeId` (sent as `resume_id`) resumes it from an earlier session's `Begin.id` so the same speakers keep the same labels. `BeginEvent` gains `resumed`, present only for a session opened with `resumeId`; when `false`, a `Warning` with code 4002 says why

## [4.44.0]

- Add the Diarization API: `client.diarization.diarize({ audio, transcript?, config?, contentType? }, { timeout?, signal? })` posts audio, and optionally a transcript with word timings in ms, to `/v1/diarize` and returns `DiarizationResponse` (`words` and `utterances` with speaker labels, `segments`, `speakers`, `audio_duration_ms`, `session_id`, `request_time_ms`). A `SyncTranscriptResponse` can be passed as the transcript; without one only `segments` and `speakers` are filled. The audio content type is inferred from the file extension (`audio/wav`, `audio/mpeg`, `audio/aac`, `audio/flac`, `audio/ogg`, `audio/mp4`, `audio/webm`, raw `audio/pcm` with `config.sample_rate` and `channels`). Failures throw `DiarizationError` (`status`, `errorCode`, `retryAfter`). A request times out after 630 s unless `timeout` is set, and a transcript where no word has `start` and `end` throws before the upload. New client option `diarizationBaseUrl` (default `https://diarization.assemblyai.com`; `https://diarization.us.assemblyai.com` and `https://diarization.eu.assemblyai.com` for the data zones)

## [4.43.8]

- Fix the User-Agent on Deno: the SDK reported `runtime_env=Node/<version>` (Deno's Node compatibility version) because the Deno check tested `process.versions.bun`. On Deno it now reports `runtime_env=Deno/<version>`, or leaves `runtime_env` out when `navigator.userAgent` already names Deno, as on Node 21+

## [4.43.7]

- Add the Text-to-Speech model `assemblyai-tts-1-1`, which speaks 25 languages, to the known values of `model_id` and the session's `modelId` (new type `TextToSpeechModel`), and its 19 new languages to `TextToSpeechLanguage`: `japanese`, `vietnamese`, `chinese`, `swedish`, `dutch`, `russian`, `danish`, `hindi`, `arabic`, `norwegian`, `romanian`, `finnish`, `korean`, `urdu`, `catalan`, `hebrew`, `turkish`, `cantonese` and `afrikaans`. `assemblyai-tts-1-1` is the API's default model in every language, so `model_id` can be left out. Both fields still take any string, which the SDK sends as given; no runtime change
- Fix the documented default voice: a Text-to-Speech request or session without a voice speaks with the default voice of its language (`aai-kyla` in English, also when `language` is left out), not `aai-jane` as the `voice_id` JSDoc and the README said. Docs only; no code change

## [4.43.6]

- Update the supported languages list for `SyncTranscriptionConfig.language_codes` to match the sync API. Docs only; no code change

## [4.43.5]

- Add optional `post_speech_ms` to `SyncTranscriptResponse`: on a live upload (`transcribeLive()`, `openLive()`), the milliseconds from the last audio byte the server received to the finished transcript. `request_time_ms` on a live upload includes the recording. `undefined` on `transcribe()` and from servers that predate the field

## [4.43.4]

- Add `assemblyai-stt-3-7-realtime` (note taking) and `assemblyai-stt-3-7-realtime-agent` (voice agents) to the streaming `speechModel` options (`StreamingSpeechModel`)
- Add `"manual"` to the streaming `StreamingMode` type: the client ends each turn with `forceEndpoint()`. Only `assemblyai-stt-3-7-realtime-agent` supports it

## [4.43.3]

- `StreamingTranscriber` emits a `termination` event with the server's `Termination` message (`TerminationEvent`: `audio_duration_seconds`, `session_duration_seconds`), and `close()` resolves with it, or with `undefined` when it did not wait for the message or the message did not arrive before the timeout or the socket closed. `close()` now calls the `close` listener for a client-initiated close (code `1000`, reason `"Session ended"` or `"Closed by the client"`) before it clears the listeners; it is called once per session. Code that types `close()`'s result as `Promise<void>` must widen it to `Promise<TerminationEvent | undefined>`

## [4.43.2]

- `StreamingTranscriber.updateConfiguration()` takes `mode`, `max_turn_duration` and `continuous_partials`, which the streaming API accepts mid-stream, and takes each field by its camelCase connection-param name (`maxTurnSilence`, `keytermsPrompt`, ...) as well as its snake_case name, sending it as the snake_case field. The API ignored camelCase names before, so `updateConfiguration({ maxTurnSilence: 1500 })` from plain JavaScript changed nothing. When both names of a field are given with different values, the snake_case value is sent, with a warning. Unrecognized keys are still sent, with a warning. `format_turns` and `filter_profanity` are deprecated on `StreamingUpdateConfiguration` and warn when sent, since the API does not apply them mid-stream. New type `StreamingUpdateConfigurationParams`

## [4.43.1]

- `client.tts.synthesize()` and `client.tts.stream()` send the camelCase names `voiceId`, `modelId`, `sampleRate`, `bitRate` and `extendBiometricConsent`, which plain JavaScript can pass, as their snake_case request fields (`voice_id`, ...) and warn once. The API ignored them before, so such a request got the default voice, model or sample rate. These values now reach the API, so a value it refuses (a `sampleRate` outside the supported set, `bitRate` without the `mp3` encoding, `extendBiometricConsent` on a voice the account does not own) fails with the same `TextToSpeechError` as its snake_case spelling, where before the request used the default. When a request gives both names of a field with different values, the snake_case value is sent, with a warning once. A `TextToSpeechSession` warns once on the snake_case names it ignores (`voice_id`, `model_id`, `sample_rate`, `extend_biometric_consent`, `word_boundaries`, `inactivity_timeout`)

## [4.43.0]

- Add `client.llmGateway.decisions(request)` for the LLM Gateway's `/v1/decisions` endpoint: answers `predicate`, `choice`, and `score` questions about an input in one request. New types `DecisionRequest`, `DecisionQuestion`, `DecisionResponse`, `DecisionAnswer`, `DecisionProbability`, and `DecisionUsage`; untyped request fields are still sent by name

## [4.42.1]

- Add `"veterinary-v1"` to the streaming `StreamingDomain` type, so `domain: "veterinary-v1"` type checks on `StreamingTranscriber`. The streaming API already accepted it; only the SDK type rejected it

## [4.42.0]

- Add Text-to-Speech: `client.tts.synthesize(request)` returns one text's complete audio (`TextToSpeechResponse`: `audio` plus the response headers as `requestId`, `region`, `model`, `voiceId`, `encoding`, `sampleRate`, `billedCharacters`, `audioDurationMs`, ...), `client.tts.stream(request)` returns it as the API generates it (`TextToSpeechStream`, an async iterable over a web `ReadableStream`), and `client.tts.session(params)` opens a WebSocket `TextToSpeechSession` for voice agents: `connect()`, `generate()` / `flush()` / `audio()`, `speak()`, `cancel()`, `keepAlive()`, `close()`, with `on("audio" | "flushDone" | "wordBoundaries" | "cancelled" | "termination" | "error" | "close", ...)`. Requests take the API's fields (`text`, `voice_id`, `model_id`, `language`, `sample_rate`, `encoding`, `container`, `bit_rate`); failures throw `TextToSpeechError` (`status`, `errorCode`, `param`, `requestId`, `retryable`, `retryAfter`, `errors`, `closeCode`, `body`). New client option `ttsBaseUrl` (default `https://tts.us.assemblyai.com`); `client.tts.createTemporaryToken()` mints a token for browser sessions. Text sent while `connect()` is pending is held and sent the moment the socket opens, so it need not wait for `Begin`

## [4.41.7]

- Add `summarization` to the speech understanding feature requests and responses (`SummarizationRequest`, `SummarizationResponse`): `summary_type`, `headline_length`, `approximate_chapters` and `effort`. The feature was already accepted by the API but missing from the SDK types, so setting it failed to type check

## [4.41.6]

- Add `rewrite_mode` to `DictationConfig` — the model tier that runs the dictation rewrite: `"fast"` (the server default) or `"smart"`, which follows detailed formatting instructions more reliably at higher latency. Unset, it is not sent. The `DictationRewriteMode` type is exported from the package root

## [4.41.5]

- Add `speakerLabelsRevisionIntervalMs` streaming param (sent as `speaker_labels_revision_interval_ms`) — the cadence, in ms of audio time, at which the server emits mid-stream `speakerRevision` events when `speakerLabels` is enabled. Unset or `0` sends only the end-of-stream revision; non-zero values are clamped server-side to 120 000–300 000 ms. The first mid-stream revision needs ~120 s of streamed speech, and one is sent only when some earlier turn's label changed

## [4.41.4]

- Fix `RealtimeTranscriber.connect()` promise hanging indefinitely when a socket error or unexpected close occurs before `SessionBegins`. The promise now rejects, and the socket reference is discarded so that connections can be safely retried.

## [4.41.3]

- Export the helper types (`LiteralUnion`) from the package root, so a downstream TypeScript package can export a value typed by `Transcript.language_code`, `TranscriptParams.language_code` or `SyncSpeechModel` without its declaration emit failing with TS2742 (the internal path `assemblyai/dist/types/helpers` is not in the `exports` map). No runtime change

## [4.41.2]

- Add opt-in `acknowledgeSilence` streaming param — when enabled, the server emits a `Silence` message roughly once per second while no speech is transcribed, surfaced via the new `silence` event with `start_ms` and `end_ms` (session-audio positions on the same clock as word timestamps). Requires a U3Pro streaming model, and is also settable mid-stream via `updateConfiguration({ acknowledge_silence })`

## [4.41.1]

- Add `universal-3-6` to the streaming `speechModel` options (`StreamingSpeechModel`)

## [4.41.0]

- `client.sync.transcribe()` now sends audio over the same live connection as `transcribeLive()` / `openLive()`: `POST /v1/transcribe/live` (also served at `/v1/transcribe/stream`), chunked multipart, `config` first (always present, `{}` when empty) then `audio`. A clip already held is sent as a single chunk. There is no separate buffered request any more — nothing posts to `/v1/transcribe`
- `transcribe()`'s third argument (`SyncTranscribeOptions`) is now `{ timeout, signal }`, matching the live methods: `timeout` (default 180 000 ms, was 60 000) is a total deadline from the start of the request spanning the upload and the transcription, and `signal` (an `AbortSignal`) drops the request when aborted. `warm()` is unchanged
- Raise sync config caps to match the service: `prompt` to 6000 characters (was 4096), `keyterms_prompt` to 100 terms and 8000 characters total (was 2048 characters, uncapped terms), and `conversation_context` to 500 turns / 16 000 characters (was 100 / 4096) — still trimmed oldest-first rather than rejected. Over-cap `prompt`/`keyterms_prompt` are still rejected before any request is sent
- Raise dictation config caps to match the service: `stt_prompt` to 6000 characters (was 4096) and `keyterms_prompt` to 100 terms and 8000 characters total (was 2048, uncapped terms); `llm_instruction` is unchanged at 2048
- A failure body of the form `{"error": "...", "error_code": "..."}` now surfaces that `error` string as the thrown error's message, for both `SyncTranscriptError` and `DictationError`
- Multipart file names are now escaped per the HTML5 form-encoding rules, so a `"`, backslash or control character in a file name can no longer break out of the part header

## [4.40.0]

- Add `client.dictation` — dictation transcription for short spoken notes: `transcribeLive(audio, config?, options?)` uploads audio as it is spoken and resolves with one finished transcript, `openLive(config?, options?)` is the push-style counterpart for callback-driven sources, and `warm()` opens the connection ahead of the request. Targets `dictation.assemblyai.com`, overridable with the new `dictationBaseUrl` client option. Audio is WAV or raw 16-bit PCM, up to 120 s
- Add `DictationLiveSession` (`write()`, `close()`, `result()`, `abort()`, `closed`, `stream()`), exported from the package root with `DictationTranscriber`, `DictationError`, and the `DictationAudioInput`, `DictationConfig`, `DictationLiveOptions`, `DictationWord` and `DictationResponse` types. `session.write()` drops a chunk written after the session ended rather than throwing, so a capture callback that outlives teardown cannot crash the process
- `DictationConfig` takes `sample_rate` + `channels` (raw PCM), `language_codes`, `stt_prompt` (max 4096 chars, steers the decoder), `keyterms_prompt` (max 2048 chars total) and `llm_instruction` (max 2048 chars, a follow-up LLM pass whose rewrite comes back as `llm_response` while the raw transcript stays in `text`). Read `result.final_text` for the one to show the user — the rewrite when there is one, the transcript otherwise. Failures throw the new `DictationError` (`.status`, `.errorCode`, `.retryAfter` on 429/503). `options.timeout` (default 300 000 ms) is a total deadline spanning the upload, the transcription and the LLM pass

## [4.39.0]

- Add `client.sync.transcribeLive(audio, config?, options?)` — sync transcription that uploads audio while it is still being recorded, from an async iterable (Node streams included), a sync iterable, or a web `ReadableStream`. The request starts before the audio exists, so authorization, the upload and every speech segment but the last resolve while the caller is still recording. Audio already held whole (bytes, a Blob, a path) is rejected by name — it belongs in `transcribe()`, which is faster for it
- Add `client.sync.openLive(config?, options?)` — the push-style counterpart, for sources that deliver audio through a callback. Returns the new `SyncLiveSession` (`write()`, `close()`, `result()`, `abort()`, `closed`, `stream()`), exported from the package root alongside the `SyncLiveAudioInput` and `SyncLiveOptions` types. Both live methods take a `timeout` (default 180 000 ms) that is a total deadline spanning the upload, and an optional `signal`. `session.write()` is safe to call from a capture callback: after the session ends it drops the chunk rather than throwing, so a callback that outlives teardown cannot crash the process

## [4.38.0]

- Add `client.llmGateway` for the LLM Gateway API: `chatCompletions()` (OpenAI-compatible, non-streaming only for now), `listModels()`, `understanding()`, and `validateUnderstanding()` for Speech Understanding. Targets `llm-gateway.assemblyai.com`, overridable with the new `llmGatewayBaseUrl` client option. Failures throw the new `LlmGatewayError` (`.status`, `.requestId`, `.errors`)

## [4.37.1]

- Add `universal-3-6-pro` to the streaming `speechModel` options (`StreamingSpeechModel`)

## [4.37.0]

- Remove LeMUR support — the LeMUR API has been shut down and its endpoints answer 404. `client.lemur`, `LemurService`, and all Lemur request/response types are removed. For LeMUR-style workloads, use the LLM Gateway (`llm-gateway.assemblyai.com/v1/chat/completions`); it takes transcript text rather than `transcript_ids`

## [4.36.8]

- Fix an uncaught exception that killed the process when a still-connecting socket was torn down — on a connection-attempt timeout or a `close()` racing `connect()`, `ws` emits `error` on the next tick after the SDK had removed all listeners. Teardown now keeps an error sink attached, and a timed-out `connect()` rejects into the caller's `catch` instead of crashing first

## [4.36.7]

- Fix `StreamingTranscriber.close()` and `RealtimeTranscriber.close()` hanging forever when the socket closes without a `Termination` message — `onclose` now releases the pending wait, and the wait is bounded by a new optional `terminationTimeout` parameter on `close()` (5000ms default; `0` waits indefinitely). The socket is closed either way

## [4.36.6]

- Add `effort` to the speech understanding feature requests (`SpeakerIdentificationRequest`, `TranslationRequest`, `CustomFormattingRequest`) — `"low"` (default) or `"medium"`, set per task, typed as the new `SpeechUnderstandingEffort`. The field was already accepted by the API but missing from the SDK types, so setting it failed to type check

## [4.36.4]

- Add `aac` to the streaming `encoding` options — accepts an AAC stream in ADTS framing. Like `opus`/`ogg_opus`, AAC is self-describing, so `sampleRate` is optional for it (it remains required for PCM encodings and for dual-channel mode)
- Add opt-in `sessionHeartbeat` streaming param — when enabled, the server emits a periodic `Heartbeat` message, surfaced via the new `heartbeat` event with `total_audio_received_ms`, `total_duration_ms`, `realtime_factor`, and `max_speech_probability`. Requires the `universal-3-5-pro` streaming model

## [4.36.3]

- Target the canonical `/v1` sync API routes (`/v1/transcribe`, `/v1/warm`); the unprefixed paths remain served for older SDK versions

## [4.36.2]

- Add opt-in `timestamps` sync config option — when `true`, sync words carry accurate `start`/`end` timings at a small latency cost. By default no timings are computed or returned; `SyncWord.start`/`end` are now optional and absent unless requested

## [4.36.1]

- Rename the sync transcription surface introduced in 4.36.0 (never published under the old names): `client.direct` → `client.sync`, `Direct*` types → `Sync*`, `directBaseUrl` → `syncBaseUrl`; `word_boost` → `keyterms_prompt`
- The default sync speech model is now `universal-3-5-pro` (sent as the `X-AAI-Model` routing header)

## [4.36.0]

- Add `client.sync` — synchronous transcription: audio in, transcript out, one request against the sync API host, with no job id or polling. Accepts a local file path, raw bytes, a Blob, or a readable stream (not URLs), plus config for `prompt`, `keyterms_prompt`, `conversation_context`, `language_codes`, and raw PCM (`sample_rate` + `channels`)
- Add `SyncTranscriber.warm()` — pre-opens the connection to the sync API so the next `transcribe()` skips the DNS + TCP + TLS handshake
- Add `SyncTranscriptError` with `status`, machine-readable `errorCode`, and `retryAfter` (seconds) on 429/503 responses
- Add `syncBaseUrl` client option (defaults to `https://sync.assemblyai.com`)

## [4.35.4]

- `sampleRate` is now optional when `encoding` is `opus` or `ogg_opus` (the Opus stream is self-describing and the server ignores the value). It remains required for PCM encodings and for dual-channel mode; omitting it there now throws at construction time

## [4.35.3]

- Allow `language_codes` in `updateConfiguration()` — re-steer the transcription language mid-stream without reconnecting; pass `[]` to clear steering and restore the model's default multilingual code-switching (Universal-3.5 Pro Streaming only)

## [4.35.2]

- Add `opus` and `ogg_opus` streaming `encoding` values — accepts compressed Opus audio (raw packet-per-message or Ogg-encapsulated). `sampleRate` is ignored for both; the Opus stream is self-describing

## [4.35.1]

- Add `languageCodes` streaming parameter — steers transcription toward a set of languages (Universal-3.5 Pro Streaming only). Recommended replacement for `languageCode`, which is now deprecated but still supported

## [4.34.6]

- Add `keepAlive()` method to `StreamingTranscriber` — sends a `KeepAlive` message to reset the server's inactivity timer when `inactivityTimeout` is configured

## [4.33.0]

- Add streaming parameters to match the Python SDK:
  - `voiceFocus` and `voiceFocusThreshold` (replaces the unreleased `noiseSuppressionModel` / `noiseSuppressionThreshold`)
  - `continuousPartials` (U3Pro speech models only)
  - `customerSupportAudioCapture` — internal/unstable; sent on the wire as `_customer_support_audio_capture` to mirror the server's stability marker. Records session audio for AssemblyAI support; only enable when coordinating with support
  - `includePartialTurns` — explicitly include or exclude partial (non-final) turns
  - `redactPii`, `redactPiiPolicies`, `redactPiiSub` — server-side PII redaction on final turns
  - `webhookUrl`, `webhookAuthHeaderName`, `webhookAuthHeaderValue`
- Add `StreamingPiiPolicy` and `StreamingPiiSubstitution` exported types. `StreamingPiiPolicy` covers the full server-side `AAIEntities` enum (65 entities)
- Add `speaker` field to `StreamingWord`

## [4.20.0]

- Add `on_low_language_confidence` property to `LanguageDetectionOptions`
  > Controls behavior when language confidence is below threshold. Either "error" (default) or "fallback".
  > When set to "fallback", the transcription will use the fallback language instead of erroring when confidence is low.

## [4.8.0]

- Add `multichannel` property to `TranscriptParams`
- Add `multichannel` and `audio_channels` property to `Transcript`
- Add `channel` property to `TranscriptWord`, `TranscriptUtterance`, `TranscriptSentence`, and `SentimentAnalysisResult`

## [4.7.1]

- Log a warning when a user tries to use API key authentication in the browser to connect to the real-time Streaming STT API.
- Update dependencies
- Use assembly.ai short URL for sample files

## [4.7.0]

- Add `language_confidence_threshold` to `Transcript`, `TranscriptParams`, and `TranscriptOptionalParams`.
  > The confidence threshold for the automatically detected language.
  > An error will be returned if the language confidence is below this threshold.
- Add `language_confidence` to `Transcript`
  > The confidence score for the detected language, between 0.0 (low confidence) and 1.0 (high confidence)

Using these new fields you can determine the confidence of the language detection model (enable by setting `language_detection` to `true`), and fail the transcript if it doesn't meet your desired threshold.

[Learn more about the new automatic language detection model and feature improvements on our blog.](https://www.assemblyai.com/blog/ald-improvements)

## [4.6.2]

- Change `RealtimeErrorType` from enum to const object.
- Add `RealtimeErrorTypeCodes` which is a union of `RealtimeErrorType` values

## [4.6.1]

- Remove `conformer-2` from `SpeechModel` union type.
- Remove conformer-2 deprecation warning

## [4.6.0]

- Add more TSDoc comments for `RealtimeService` documentation
- Add new LeMUR models
- Add `TranscriptWebhookNotification` which is a union of `TranscriptReadyNotification` or `RedactedAudioNotification`
- Add `RedactedAudioNotification` which represents the body of the PII redacted audio webhook notification.

## [4.5.0]

- You can now retrieve previous LeMUR responses using `client.lemur.getResponse<LemurTask>("YOUR_REQUEST_ID")`.
- LeMUR functions now return `usage` with the number of `input_tokens` and `output_tokens`.

## [4.4.7]

- Rename `TranscriptService.redactions` function to `TranscriptService.redactedAudio`.
- Add `TranscriptService.redactedAudioFile` function.
- Add `workerd` export to fix `cache` issue with `fetch` on Cloudflare Workers.

## [4.4.6]

- Fix Rollup exports so \_\_SDK_VERSION\_\_ is properly replaced with the version of the SDK.

## [4.4.5]

- Add new `PiiPolicy` enum values

## [4.4.4]

- Add an export that only includes the Streaming STT code. You can use the export
  - by importing `assemblyai/streaming`,
  - or by loading the `assemblyai.streaming.umd.js` file, or `assemblyai.streaming.umd.min.js` file in a script-tag.
- Add new `EntityType` enum values

## [4.4.3] - 2024-05-09

- Add react-native exports that resolve to the browser version of the library.

## [4.4.2] - 2024-05-03

### Changed

- Caching is disabled for all HTTP request made by the SDK
- Accept data-URIs in `client.files.upload(dataUri)`, `client.transcripts.submit(audio: dataUri)`, `client.transcripts.transcribe(audio: dataUri)`.
- Change how the WebSocket libraries are imported for better compatibility across frameworks and runtimes.
  The library no longer relies on a internal `#ws` import, and instead compiles the imports into the dist bundles.
  Browser builds will use the native `WebSocket`, other builds will use the `ws` package.

## [4.4.1] - 2024-04-16

### Changed

- Deprecate `enableExtraSessionInformation` parameter in `CreateRealtimeTranscriberParams` type

## [4.4.0] - 2024-04-12

### Added

- Add `disablePartialTranscripts` parameter to `CreateRealtimeTranscriberParams`
- Add `enableExtraSessionInformation` parameter to `CreateRealtimeTranscriberParams`
- Add `session_information` event to `RealtimeTranscriber.on()`

### Changed

- ⚠️ Deprecate `conformer-2` literal for `TranscriptParams.speech_model` property

### Fixed

- Add missing `status` property to `AutoHighlightsResult`

## [4.3.4] - 2024-04-02

### Added

- `SpeechModel.Best` enum
- `TranscriptListItem.error` property

### Changed

- Make `PageDetails.prev_url` nullable
- Rename Realtime to Streaming inside code documentation
- More inline code documentation

### Fixed

- Rename `SubstitutionPolicy` literal "entity_type" to "entity_name"
- Fix the pagination example in "List transcripts" sample on README

## [4.3.3] - 2024-03-18

### Added

- GitHub action to generate API reference
- Generate API reference with Typedoc and host on GitHub Pages

### Changed

- Add `conformer-2` to `SpeechModel` type
- Change `language_code` field to accept any string
- Move from JSDoc to TSDoc
- Update `ws` to 8.13.0
- Update dev dependencies (no public facing changes)

## [4.3.2] - 2024-03-08

### Added

- Add `audio_url` property to `TranscribeParams` in addition to the `audio` property. You can use one or the other. `audio_url` only accepts a URL string.
- Add `TranscriptReadyNotification` type for the transcript webhook body.

### Changed

- Update codebase to use TSDoc
- Update README.md with more samples

## [4.3.0] - 2024-02-15

### Added

- Add `RealtimeTranscriber.configureEndUtteranceSilenceThreshold` function
- Add `RealtimeTranscriber.forceEndUtterance` function
- Add `end_utterance_silence_threshold` property to `CreateRealtimeTranscriberParams` and `RealtimeTranscriberParams` types.

## [4.2.3] - 2024-02-13

### Added

- Add `speech_model` field to `TranscriptParams` and add `SpeechModel` type.

## [4.2.2] - 2024-01-29

### Changed

- Windows paths passed to `client.transcripts.transcribe` and `client.transcripts.submit` will work as expected.

## [4.2.1] - 2024-01-23

### Added

- Add `answer_format` to `LemurActionItemsParams` type

### Changed

- Rename `RealtimeService` to `RealtimeTranscriber`, `RealtimeServiceFactory` to `RealtimeTranscriberFactory`, `RealtimeTranscriberFactory.createService()` to `RealtimeTranscriberFactory.transcriber()`. Deprecated aliases are provided for all old types and functions for backwards compatibility.
- Restrict the type for `redact_pii_audio_quality` from `string` to `RedactPiiAudioQuality` an enum string.

## [4.2.0] - 2024-01-11

### Added

- Add `content_safety_confidence` to `TranscriptParams` & `TranscriptOptionalParams`.

### Changed

- The `RealtimeService` now sends audio as binary instead of a base64-encoded JSON object.

## [4.1.0] - 2023-12-22

### Added

- Add `"anthropic/claude-2-1"` to `LemurModel` type
- Add `encoding` option to the real-time service and factory. `encoding` can be `"pcm_s16le"` or `"pcm_mulaw"`.
- `"pcm_mulaw"` is a newly supported audio encoding for the real-time service.

### Changed

- Allow any string into `final_model` for LeMUR requests

## [4.0.1] - 2023-12-14

### Added

- Add `"assemblyai/mistral-7b"` to `LemurModel` type

### Changed

- Update types with `@example`
- Update types with `Format: uuid` if applicable

## [4.0.0] - 2023-12-08

### Added

- Add `node`, `deno`, `bun`, `browser`, and `workerd` (Cloudflare Workers) exports to package.json. These exports are compatible versions of the SDK, with a few limitations in some cases. For more details, consult the [SDK Compatibility document](./docs/compat.md).
- Add `dist/assemblyai.umd.js` and `dist/assemblyai.umd.min.js`. You can reference these script files directly in the browser and the SDK will be available at the global `assemblyai` variable.

### Changed

- `RealtimeService.sendAudio` accepts audio via type `ArrayBufferLike`.
- **Breaking**: `RealtimeService.stream` returns a [WHATWG Streams Standard stream](https://nodejs.org/api/webstreams.html), instead of a Node stream. In the browser, the native web standard stream will be used.
- `ws` is used as the WebSocket client as before, but in the browser, the native WebSocket client is used.
- Rename Node SDK to JavaScript SDK as the SDK is compatible with more runtimes now.

## [3.1.1] - 2023-11-21

### Added

- Add `client.transcripts.transcribe` function to transcribe an audio file with polling until transcript status is `completed` or `error`. This function takes an `audio` option which can be an audio file URL, path, stream, or buffer.
- Add `client.transcripts.submit` function to queue a transcript. You can use `client.transcripts.waitUntilReady` to poll the transcript returned by `submit`. This function also takes an `audio` option which can be an audio file URL, path, stream, or buffer.

### Changed

- Deprecated `client.transcripts.create` in favor of `transcribe` and `submit`, to be more consistent with other AssemblyAI SDKs.
- Renamed types
  - Renamed `Parameters` type suffix with `Params` type suffix
  - Renamed `CreateTranscriptParameters` to `TranscriptParams`
  - Renamed `CreateTranscriptOptionalParameters` to `TranscriptOptionalParams`.
- Added deprecated aliases for the forementioned types
- Improved type docs

## [3.1.0] - 2023-11-16

### Added

- Add `AssemblyAI.transcripts.waitUntilReady` function to wait until a transcript is ready, meaning `status` is `completed` or `error`.
- Add `chars_per_caption` parameter to `AssemblyAI.transcripts.subtitles` function.
- Add `input_text` property to LeMUR functions. Instead of using `transcript_ids`, you can use `input_text` to provide custom formatted transcripts as input to LeMUR.

### Changed

- Change default timeout from 3 minutes to infinite (-1). Fixes [#17](https://github.com/AssemblyAI/assemblyai-node-sdk/issues/17)

### Fixed

- Correctly serialize the keywords for `client.transcripts.wordSearch`.
- Use more widely compatible syntax for wildcard exporting types. Fixes [#18](https://github.com/AssemblyAI/assemblyai-node-sdk/issues/18).

## [3.0.1] - 2023-10-30

### Changed

- The SDK uses `fetch` instead of Axios. This removes the Axios dependency. Axios relies on XMLHttpRequest which isn't supported in Cloudflare Workers, Deno, Bun, etc. By using `fetch`, the SDK is now more compatible on the forementioned runtimes.

### Fixed

- The SDK uses relative imports instead of using path aliases, to make the library transpilable with tsc for consumers. Fixes [#14](https://github.com/AssemblyAI/assemblyai-node-sdk/issues/14).
- Added `speaker` property to the `TranscriptUtterance` type, and removed `channel` property.

## [3.0.0] - 2023-10-24

### Changed

- `AssemblyAI.files.upload` accepts streams and buffers, in addition to a string (path to file).

### Removed

- **Breaking**: The module does not have a default export anymore, because of inconsistent functionality across module systems. Instead, use `AssemblyAI` as a named import like this: `import { AssemblyAI } from 'assemblyai'`.

## [2.0.2] - 2023-10-13

### Added

- `AssemblyAI.transcripts.wordSearch` searches for keywords in the transcript.
- `AssemblyAI.lemur.purgeRequestData` deletes data related to your LeMUR request.
- `RealtimeService.stream` creates a writable stream that you can write audio data to instead of using `RealtimeService.sendAudio``.

### Fixed

- The AssemblyAI class would be exported as default named export instead in certain module systems.

## [2.0.1] - 2023-10-10

Re-implement the Node SDK in TypeScript and add all AssemblyAI APIs.

### Added

- Transcript API client
- LeMUR API client
- Real-time transcript client
