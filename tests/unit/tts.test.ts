import { getEventListeners } from "events";
import fetchMock from "jest-fetch-mock";
import {
  AssemblyAI,
  TextToSpeechError,
  TextToSpeechLanguage,
  TextToSpeechModel,
  TextToSpeechRequest,
  TextToSpeechStream,
} from "../../src";
import {
  createClient,
  defaultApiKey,
  defaultBaseUrl,
  requestMatches,
} from "./utils";

fetchMock.enableMocks();

const audio = new Uint8Array(960).map((_, i) => i % 7);
const okHeaders = {
  "content-type": "audio/pcm;rate=24000;channels=1",
  "x-request-id": "req-1",
  "x-tts-region": "us-east-1",
  "x-tts-model": "assemblyai-tts-1",
  "x-tts-voice-id": "aai-jane",
  "x-tts-language": "english",
  "x-tts-encoding": "pcm_s16le",
  "x-tts-sample-rate": "24000",
  "x-tts-container": "raw",
  "x-tts-billed-characters": "12",
  "x-tts-audio-duration-ms": "20",
};

let client: AssemblyAI;

const mockAudio = (headers: Record<string, string> = okHeaders) =>
  fetchMock.doMockOnceIf(
    requestMatches({ url: "/v1/speech", method: "POST" }),
    () =>
      Promise.resolve({
        status: 200,
        headers,
        body: Buffer.from(audio) as unknown as string,
      }),
  );

const sentBody = (call = 0) =>
  JSON.parse(fetchMock.mock.calls[call][1]!.body as string);

/**
 * Runs `test` with a client of a fresh copy of the SDK, whose once per
 * process warnings have not fired yet, and with `console.warn` recorded.
 */
async function withFreshClient(
  test: (fresh: AssemblyAI, warn: jest.SpyInstance) => Promise<void>,
) {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await jest.isolateModulesAsync(async () => {
      const { AssemblyAI: FreshAssemblyAI } = await import("../../src");
      const fresh = new FreshAssemblyAI({
        ttsBaseUrl: defaultBaseUrl,
        apiKey: defaultApiKey,
      });
      await test(fresh, warn);
    });
  } finally {
    warn.mockRestore();
  }
}

describe("tts", () => {
  beforeEach(() => {
    fetchMock.resetMocks();
    fetchMock.doMock();
    client = createClient();
  });

  it("synthesize posts a buffered request and returns the audio with its headers", async () => {
    mockAudio();
    const response = await client.tts.synthesize({ text: "Hello there." });
    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:1234/v1/speech");
    const init = fetchMock.mock.calls[0][1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe(
      defaultApiKey,
    );
    expect(sentBody()).toEqual({ text: "Hello there.", stream: false });
    expect(Buffer.from(response.audio)).toEqual(Buffer.from(audio));
    expect(response).toMatchObject({
      requestId: "req-1",
      region: "us-east-1",
      model: "assemblyai-tts-1",
      voiceId: "aai-jane",
      language: "english",
      encoding: "pcm_s16le",
      sampleRate: 24000,
      container: "raw",
      billedCharacters: 12,
      audioDurationMs: 20,
    });
    expect(response.bitRate).toBeUndefined();
  });

  it("sends the request fields as given", async () => {
    mockAudio();
    await client.tts.synthesize({
      text: "Hola.",
      voice_id: "aai-juan",
      model_id: "assemblyai-tts-1",
      sample_rate: 8000,
      encoding: "pcm_mulaw",
      container: "wav",
    });
    expect(sentBody()).toEqual({
      text: "Hola.",
      voice_id: "aai-juan",
      model_id: "assemblyai-tts-1",
      sample_rate: 8000,
      encoding: "pcm_mulaw",
      container: "wav",
      stream: false,
    });
  });

  // Typed with the SDK's own unions, so a language or model missing from
  // them fails to compile.
  const newLanguages: TextToSpeechLanguage[] = [
    "japanese",
    "vietnamese",
    "chinese",
    "swedish",
    "dutch",
    "russian",
    "danish",
    "hindi",
    "arabic",
    "norwegian",
    "romanian",
    "finnish",
    "korean",
    "urdu",
    "catalan",
    "hebrew",
    "turkish",
    "cantonese",
    "afrikaans",
  ];
  const newModel: TextToSpeechModel = "assemblyai-tts-1-1";

  it.each(newLanguages)(
    "sends assemblyai-tts-1-1 and %s as given",
    async (language) => {
      // Given a language that only the 25-language model speaks
      mockAudio({
        ...okHeaders,
        "x-tts-model": newModel,
        "x-tts-language": language,
      });

      // When a request names both
      const response = await client.tts.synthesize({
        text: "Hi.",
        voice_id: "aai-jane",
        model_id: newModel,
        language,
      });

      // Then the body carries them unchanged and the response reports them
      expect(sentBody()).toEqual({
        text: "Hi.",
        voice_id: "aai-jane",
        model_id: newModel,
        language,
        stream: false,
      });
      expect(response.model).toBe(newModel);
      expect(response.language).toBe(language);
    },
  );

  it("sends a model or language it does not know, for the API to check", async () => {
    mockAudio();
    await client.tts.synthesize({
      text: "Hi.",
      model_id: "assemblyai-tts-9",
      language: "klingon",
    });
    expect(sentBody()).toMatchObject({
      model_id: "assemblyai-tts-9",
      language: "klingon",
    });
  });

  it("takes the voice id from X-TTS-Voice-Id only", async () => {
    const withoutVoiceId: Record<string, string> = { ...okHeaders };
    delete withoutVoiceId["x-tts-voice-id"];
    mockAudio({ ...withoutVoiceId, "x-tts-voice": "jane" });
    mockAudio({ ...okHeaders, "x-tts-voice-id": "aai-isaiah-2" });
    expect(
      (await client.tts.synthesize({ text: "Hi.", voice_id: "aai-jane" }))
        .voiceId,
    ).toBeUndefined();
    const speech = await client.tts.stream({ text: "Hi." });
    expect(speech.info.voiceId).toBe("aai-isaiah-2");
    await speech.cancel();
  });

  it("reads X-TTS-Unknown-Params and warns once per process", async () => {
    await withFreshClient(async (fresh, warn) => {
      mockAudio({ ...okHeaders, "x-tts-unknown-params": "samplerate" });
      mockAudio({ ...okHeaders, "x-tts-unknown-params": "foo,,samplerate" });
      mockAudio(okHeaders);
      // A request held in a variable gets no excess-property check.
      const request = { text: "Hi.", samplerate: 8000 };
      const first = await fresh.tts.synthesize(request);
      expect(first.unknownParams).toEqual(["samplerate"]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain(
        "ignored unknown request fields: samplerate",
      );
      const speech = await fresh.tts.stream(request);
      expect(speech.info.unknownParams).toEqual(["foo", "samplerate"]);
      await speech.cancel();
      const clean = await fresh.tts.synthesize({ text: "Hi." });
      expect(clean.unknownParams).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    ["voiceId", "voice_id", "aai-alba"],
    ["modelId", "model_id", "assemblyai-tts-1"],
    ["sampleRate", "sample_rate", 8000],
    ["bitRate", "bit_rate", 32000],
    ["extendBiometricConsent", "extend_biometric_consent", true],
  ])(
    "a camelCase %s has the same effect as %s",
    async (alias, field, value) => {
      await withFreshClient(async (fresh, warn) => {
        // Given a request from plain JavaScript that uses the camelCase name
        const request = { text: "Hi.", [alias]: value } as TextToSpeechRequest;
        mockAudio();
        mockAudio();
        mockAudio();

        // When it is synthesized and streamed, and synthesized again with the snake_case name
        await fresh.tts.synthesize(request);
        await (await fresh.tts.stream(request)).cancel();
        await fresh.tts.synthesize({
          text: "Hi.",
          [field]: value,
        } as TextToSpeechRequest);

        // Then every body carries the snake_case field only, and the SDK warned once
        expect(sentBody(0)).toEqual({
          text: "Hi.",
          [field]: value,
          stream: false,
        });
        expect(sentBody(1)).toEqual({
          text: "Hi.",
          [field]: value,
          stream: true,
        });
        expect(sentBody(2)).toEqual(sentBody(0));
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toBe(
          `TextToSpeechService: request fields are snake_case; sent ${alias} as ${field}.`,
        );
      });
    },
  );

  it("keeps the snake_case value when both names are given with different values, and warns", async () => {
    await withFreshClient(async (fresh, warn) => {
      // Given a request whose camelCase alias already warned once
      mockAudio();
      await fresh.tts.synthesize({
        text: "Hi.",
        sampleRate: 8000,
      } as TextToSpeechRequest);
      expect(warn).toHaveBeenCalledTimes(1);

      // When requests name the voice twice, with different values
      const request = {
        text: "Hi.",
        voice_id: "aai-jane",
        voiceId: "aai-alba",
      } as TextToSpeechRequest;
      mockAudio();
      mockAudio();
      await fresh.tts.synthesize(request);
      await fresh.tts.synthesize(request);

      // Then the snake_case value is sent without the alias, and the SDK warned once more
      expect(sentBody(1)).toEqual({
        text: "Hi.",
        voice_id: "aai-jane",
        stream: false,
      });
      expect(sentBody(2)).toEqual(sentBody(1));
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls[1][0]).toBe(
        "TextToSpeechService: the request gave voice_id and voiceId different values; " +
          "sent the snake_case value and ignored the camelCase one.",
      );
    });
  });

  it("sends a value given under both names once, and an alias without a value not at all", async () => {
    await withFreshClient(async (fresh, warn) => {
      // Given requests that repeat a value under its alias, or give an alias no value
      mockAudio();
      mockAudio();

      // When they are synthesized
      await fresh.tts.synthesize({
        text: "Hi.",
        voice_id: "aai-alba",
        voiceId: "aai-alba",
      } as TextToSpeechRequest);
      await fresh.tts.synthesize({
        text: "Hi.",
        voiceId: undefined,
        sampleRate: null,
      } as unknown as TextToSpeechRequest);

      // Then the first sends the value once as the snake_case field, and only it warns
      expect(sentBody(0)).toEqual({
        text: "Hi.",
        voice_id: "aai-alba",
        stream: false,
      });
      expect(sentBody(1)).toEqual({ text: "Hi.", stream: false });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("sent voiceId as voice_id");
    });
  });

  it("sends the alias when its snake_case field is null", async () => {
    await withFreshClient(async (fresh, warn) => {
      // Given a request whose snake_case field is null and whose alias has a value
      mockAudio();

      // When it is synthesized
      await fresh.tts.synthesize({
        text: "Hi.",
        voice_id: null,
        voiceId: "aai-alba",
      } as unknown as TextToSpeechRequest);

      // Then the body carries the alias's value as the snake_case field, and the SDK warned once
      expect(sentBody(0)).toEqual({
        text: "Hi.",
        voice_id: "aai-alba",
        stream: false,
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toBe(
        "TextToSpeechService: request fields are snake_case; sent voiceId as voice_id.",
      );
    });
  });

  it("stream keeps the snake_case value when both names are given with different values, and warns", async () => {
    await withFreshClient(async (fresh, warn) => {
      // Given a request that gives the sample rate under both names, with different values
      const request = {
        text: "Hi.",
        sample_rate: 16000,
        sampleRate: 8000,
      } as TextToSpeechRequest;
      mockAudio();

      // When it is streamed
      await (await fresh.tts.stream(request)).cancel();

      // Then the body carries the snake_case value without the alias, and the SDK warned once
      expect(sentBody(0)).toEqual({
        text: "Hi.",
        sample_rate: 16000,
        stream: true,
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toBe(
        "TextToSpeechService: the request gave sample_rate and sampleRate different values; " +
          "sent the snake_case value and ignored the camelCase one.",
      );
    });
  });

  it("stream asks for a streamed response and yields the body", async () => {
    mockAudio();
    const speech = await client.tts.stream({ text: "Hello there." });
    expect(sentBody()).toEqual({ text: "Hello there.", stream: true });
    expect(speech.info.model).toBe("assemblyai-tts-1");
    const chunks: Uint8Array[] = [];
    for await (const chunk of speech) chunks.push(chunk);
    expect(Buffer.concat(chunks.map((c) => Buffer.from(c)))).toEqual(
      Buffer.from(audio),
    );
  });

  it("stream bytes() collects the whole audio", async () => {
    mockAudio();
    const speech = await client.tts.stream({ text: "Hello there." });
    expect(Buffer.from(await speech.bytes())).toEqual(Buffer.from(audio));
  });

  it("stream refuses before sending on a runtime without a global ReadableStream", async () => {
    // React Native (the react-native condition) has no ReadableStream without a polyfill.
    const saved = globalThis.ReadableStream;
    // @ts-expect-error -- removed to emulate such a runtime
    delete globalThis.ReadableStream;
    try {
      mockAudio();
      const error = await client.tts
        .stream({ text: "Hello there." })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TextToSpeechError);
      expect((error as TextToSpeechError).retryable).toBe(false);
      expect((error as TextToSpeechError).message).toContain("synthesize()");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      globalThis.ReadableStream = saved;
    }
    expect(typeof globalThis.ReadableStream).toBe("function");
  });

  it("maps the error envelope to a TextToSpeechError", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v1/speech", method: "POST" }),
      () =>
        Promise.resolve({
          status: 422,
          headers: {
            "content-type": "application/json",
            "x-request-id": "req-2",
          },
          body: JSON.stringify({
            code: "invalid_parameter",
            message: "sample_rate: not in supported set",
            param: "sample_rate",
            request_id: "req-2",
            errors: [{ message: "not in supported set", param: "sample_rate" }],
            retryable: false,
            retry_after_seconds: null,
          }),
        }),
    );
    const promise = client.tts.synthesize({
      text: "Hi.",
      sample_rate: 12345 as never,
    });
    await expect(promise).rejects.toBeInstanceOf(TextToSpeechError);
    const error = (await promise.catch((e) => e)) as TextToSpeechError;
    expect(error.message).toBe("sample_rate: not in supported set");
    expect(error).toMatchObject({
      status: 422,
      errorCode: "invalid_parameter",
      param: "sample_rate",
      requestId: "req-2",
      retryable: false,
    });
    expect(error.errors).toEqual([
      { message: "not in supported set", param: "sample_rate" },
    ]);
    expect(error.body?.code).toBe("invalid_parameter");
  });

  it("reads Retry-After and rounds a fractional hint up", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v1/speech", method: "POST" }),
      () =>
        Promise.resolve({
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "17" },
          body: JSON.stringify({
            code: "rate_limited",
            message: "slow down",
            retryable: true,
            retry_after_seconds: 1.2,
          }),
        }),
    );
    const error = (await client.tts
      .stream({ text: "Hi." })
      .catch((e) => e)) as TextToSpeechError;
    expect(error.errorCode).toBe("rate_limited");
    expect(error.retryable).toBe(true);
    expect(error.retryAfter).toBe(2);
  });

  it("reports a non-JSON answer by its status and text", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v1/speech", method: "POST" }),
      () =>
        Promise.resolve({
          status: 502,
          headers: { "content-type": "text/html" },
          body: "<html>502 Bad Gateway</html>",
        }),
    );
    const error = (await client.tts
      .synthesize({ text: "Hi." })
      .catch((e) => e)) as TextToSpeechError;
    expect(error.status).toBe(502);
    expect(error.errorCode).toBeUndefined();
    expect(error.retryable).toBe(true);
    expect(error.message).toContain("Bad Gateway");
  });

  it("uses the ttsBaseUrl of the client", async () => {
    const eu = new AssemblyAI({
      apiKey: "k",
      ttsBaseUrl: "https://tts.eu.assemblyai.com/",
    });
    fetchMock.doMockOnceIf(
      (req) => req.url === "https://tts.eu.assemblyai.com/v1/speech",
      () =>
        Promise.resolve({
          status: 200,
          headers: okHeaders,
          body: Buffer.from(audio) as unknown as string,
        }),
    );
    const response = await eu.tts.synthesize({ text: "Hallo." });
    expect(response.audio.byteLength).toBe(audio.byteLength);
  });

  it("mints a temporary token on the token host", async () => {
    fetchMock.doMockOnceIf(
      (req) =>
        req.url ===
        "https://token.assemblyai.com/v1/token?product=tts&expires_in_seconds=60",
      JSON.stringify({ token: "tmp-token", expires_in_seconds: 60 }),
    );
    expect(
      await client.tts.createTemporaryToken({ expires_in_seconds: 60 }),
    ).toBe("tmp-token");
  });

  it.each([
    {
      ttsBaseUrl: "https://tts.eu.assemblyai.com/",
      tokenHost: "https://token.eu.assemblyai.com",
    },
    {
      ttsBaseUrl: "https://streaming-tts.eu.assemblyai.com",
      tokenHost: "https://token.eu.assemblyai.com",
    },
    {
      ttsBaseUrl: "https://tts.us.assemblyai.com",
      tokenHost: "https://token.us.assemblyai.com",
    },
    { ttsBaseUrl: undefined, tokenHost: "https://token.us.assemblyai.com" },
    {
      ttsBaseUrl: "https://tts.example.com",
      tokenHost: "https://token.assemblyai.com",
    },
  ])(
    "mints the token in the zone of ttsBaseUrl $ttsBaseUrl",
    async ({ ttsBaseUrl, tokenHost }) => {
      const zoned = new AssemblyAI({ apiKey: "k", ttsBaseUrl });
      fetchMock.mockResponseOnce(
        JSON.stringify({ token: "zone-token", expires_in_seconds: 60 }),
      );
      expect(
        await zoned.tts.createTemporaryToken({ expires_in_seconds: 60 }),
      ).toBe("zone-token");
      expect(fetchMock.mock.calls[0][0]).toBe(
        `${tokenHost}/v1/token?product=tts&expires_in_seconds=60`,
      );
    },
  );

  it("an explicit tokenBaseUrl wins over the client's zone", async () => {
    const eu = new AssemblyAI({
      apiKey: "k",
      ttsBaseUrl: "https://tts.eu.assemblyai.com",
    });
    fetchMock.mockResponseOnce(
      JSON.stringify({ token: "own-token", expires_in_seconds: 60 }),
    );
    expect(
      await eu.tts.createTemporaryToken(
        { expires_in_seconds: 60 },
        { tokenBaseUrl: "https://token.example.com/" },
      ),
    ).toBe("own-token");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://token.example.com/v1/token?product=tts&expires_in_seconds=60",
    );
  });

  it("a token refusal with a FastAPI detail string carries the reason in its message", async () => {
    fetchMock.mockResponseOnce(JSON.stringify({ detail: "Invalid API key" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
    const error = (await client.tts
      .createTemporaryToken({ expires_in_seconds: 60 })
      .catch((e) => e)) as TextToSpeechError;
    expect(error).toBeInstanceOf(TextToSpeechError);
    expect(error.message).toBe("Invalid API key");
    expect(error).toMatchObject({ status: 404, retryable: false });
    expect(error.param).toBeUndefined();
    expect(error.body).toEqual({ detail: "Invalid API key" });
  });

  it("a token refusal with a FastAPI 422 list names the field and the reason", async () => {
    const body = {
      detail: [
        {
          type: "less_than_equal",
          loc: ["query", "expires_in_seconds"],
          msg: "Input should be less than or equal to 600",
          input: "601",
          ctx: { le: 600 },
        },
        {
          type: "greater_than_equal",
          loc: ["query", "max_session_duration_seconds"],
          msg: "Input should be greater than or equal to 60",
          input: "30",
          ctx: { ge: 60 },
        },
      ],
    };
    fetchMock.mockResponseOnce(JSON.stringify(body), {
      status: 422,
      headers: { "content-type": "application/json" },
    });
    const error = (await client.tts
      .createTemporaryToken({
        expires_in_seconds: 601,
        max_session_duration_seconds: 30,
      })
      .catch((e) => e)) as TextToSpeechError;
    expect(error).toBeInstanceOf(TextToSpeechError);
    expect(error.message).toBe(
      "expires_in_seconds: Input should be less than or equal to 600; " +
        "max_session_duration_seconds: Input should be greater than or equal to 60",
    );
    expect(error).toMatchObject({
      status: 422,
      param: "expires_in_seconds",
      retryable: false,
    });
    expect(error.body).toEqual(body);
  });

  it.each([
    {
      name: "message wins over error and detail",
      body: { message: "from message", error: "from error", detail: "x" },
      message: "from message",
      param: undefined,
    },
    {
      name: "error wins over detail",
      body: {
        error: "from error",
        detail: [{ loc: ["query", "a"], msg: "m" }],
      },
      message: "from error",
      param: "a",
    },
    {
      name: "the envelope's param wins over the detail's",
      body: { param: "voice_id", detail: [{ loc: ["query", "a"], msg: "m" }] },
      message: "a: m",
      param: "voice_id",
    },
    {
      name: "a detail entry with only a location gives no param",
      body: { detail: [{ loc: ["body"], msg: "Field required" }] },
      message: "body: Field required",
      param: undefined,
    },
    {
      name: "an empty or unrecognized detail falls back to the status",
      body: { detail: [{}, null, 3] },
      message: "text-to-speech request failed with status 400",
      param: undefined,
    },
    {
      name: "an object detail falls back to the status",
      body: { detail: { reason: "nope" } },
      message: "text-to-speech request failed with status 400",
      param: undefined,
    },
  ])("error message precedence: $name", async ({ body, message, param }) => {
    const { speechErrorFromResponse } = await import(
      "../../src/services/tts/service"
    );
    const error = await speechErrorFromResponse(
      new Response(JSON.stringify(body), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );
    expect(error.message).toBe(message);
    expect(error.param).toBe(param);
  });

  it("leaving a stream early cancels the body", async () => {
    const { TextToSpeechStream } = await import(
      "../../src/services/tts/service"
    );
    const cancelled = jest.fn();
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(new Uint8Array([pulls]));
      },
      cancel: cancelled,
    });
    const speech = new TextToSpeechStream({ requestId: "r" }, body);
    for await (const chunk of speech) {
      if (chunk[0] === 2) break; // a barge-in after two chunks
    }
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  /** Answers the next fetch with a real web stream as the body. */
  const mockStreamedBody = (
    body: ReadableStream<Uint8Array>,
    headers: Record<string, string> = okHeaders,
  ) =>
    fetchMock.mockImplementationOnce(
      async () =>
        ({
          ok: true,
          status: 200,
          headers: new Headers(headers),
          body,
        }) as unknown as Response,
    );

  /** The test audio as a web stream of two chunks. */
  const audioSource = () =>
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(audio.slice(0, 480));
        c.enqueue(audio.slice(480));
        c.close();
      },
    });

  it("stream turns a body cut after the first audio into a retryable TextToSpeechError", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([1, 2, 3, 4]));
      },
      pull(c) {
        c.error(new TypeError("terminated"));
      },
    });
    fetchMock.mockImplementationOnce(
      async () =>
        ({
          ok: true,
          status: 200,
          headers: new Headers({ "x-request-id": "req-cut" }),
          body,
        }) as unknown as Response,
    );
    const speech = await client.tts.stream({ text: "Hi." });
    const chunks: Uint8Array[] = [];
    const error = await (async () => {
      try {
        for await (const c of speech) chunks.push(c);
      } catch (e) {
        return e;
      }
    })();
    expect(chunks).toHaveLength(1);
    expect(error).toBeInstanceOf(TextToSpeechError);
    expect(error).toMatchObject({
      status: 200,
      retryable: true,
      requestId: "req-cut",
    });
  });

  it("stream locks the response body as soon as the headers arrive", async () => {
    // Node 20+ fetch cancels the body of a garbage-collected Response only
    // while that body is unlocked, so a locked one keeps its audio.
    const source = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(audio.subarray(0, 480));
        c.enqueue(audio.subarray(480));
        c.close();
      },
    });
    mockStreamedBody(source);
    const speech = await client.tts.stream({ text: "Hello there." });
    expect(source.locked).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 5)); // the caller awaits something else first
    expect(speech.info.requestId).toBe("req-1");
    expect(Buffer.from(await speech.bytes())).toEqual(Buffer.from(audio));
  });

  it("stream cancel() from outside a running loop ends it and cancels the body", async () => {
    const sourceCancelled = jest.fn();
    let sent = false;
    const source = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (sent) return new Promise<void>(() => undefined); // the rest of the audio never arrives
          sent = true;
          c.enqueue(new Uint8Array([1, 2, 3, 4]));
        },
        cancel: sourceCancelled,
      },
      { highWaterMark: 0 },
    );
    mockStreamedBody(source);
    const speech = await client.tts.stream({ text: "Hello there." });
    const chunks: Uint8Array[] = [];
    let firstChunk!: () => void;
    const gotFirst = new Promise<void>((resolve) => (firstChunk = resolve));
    const loop = (async () => {
      for await (const chunk of speech) {
        chunks.push(chunk);
        firstChunk();
      }
    })();
    await gotFirst;
    await speech.cancel(); // a barge-in callback while the loop waits for audio
    await loop;
    expect(chunks).toHaveLength(1);
    expect(sourceCancelled).toHaveBeenCalledTimes(1);
  });

  it("stream cancel() before any read cancels the body", async () => {
    const sourceCancelled = jest.fn();
    const source = new ReadableStream<Uint8Array>({
      pull: () => new Promise<void>(() => undefined),
      cancel: sourceCancelled,
    });
    mockStreamedBody(source);
    const speech = await client.tts.stream({ text: "Hello there." });
    await speech.cancel();
    expect(sourceCancelled).toHaveBeenCalledTimes(1);
    const chunks: Uint8Array[] = [];
    for await (const chunk of speech) chunks.push(chunk);
    expect(chunks).toHaveLength(0);
  });

  it.each([
    ["a streamed body", () => mockStreamedBody(audioSource())],
    ["a whole body", () => mockAudio()],
  ])(
    "a stream timeout covers the headers, not %s",
    async (_name, mockResponse) => {
      jest.useFakeTimers();
      try {
        mockResponse();
        const speech = await client.tts.stream(
          { text: "Hi." },
          { timeout: 10 },
        );
        jest.advanceTimersByTime(50); // well past the timeout, after the headers arrived
        expect(
          (fetchMock.mock.calls[0][1]!.signal as AbortSignal).aborted,
        ).toBe(false);
        expect(Buffer.from(await speech.bytes())).toEqual(Buffer.from(audio));
      } finally {
        jest.useRealTimers();
      }
    },
  );

  /**
   * A web stream that sends one chunk and then nothing, as a body whose
   * connection stalls without a reset; `cancelled` records its cancel.
   */
  const stallingSource = () => {
    const cancelled = jest.fn();
    let sent = false;
    const source = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (sent) return new Promise<void>(() => undefined);
          sent = true;
          c.enqueue(new Uint8Array([1, 2, 3, 4]));
        },
        cancel: cancelled,
      },
      { highWaterMark: 0 },
    );
    return { source, cancelled };
  };

  it.each([
    ["the default 30 s", {}, 30_000],
    ["its readTimeout", { readTimeout: 5_000 }, 5_000],
  ])(
    "stream gives up a body that stalls after the first audio after %s, as a retryable cut, and releases the connection",
    async (_name, options, limit) => {
      jest.useFakeTimers();
      try {
        const { source, cancelled } = stallingSource();
        mockStreamedBody(source);
        const speech = await client.tts.stream({ text: "Hi." }, options);
        const chunks: Uint8Array[] = [];
        let error: unknown;
        const loop = (async () => {
          for await (const chunk of speech) chunks.push(chunk);
        })().catch((e) => {
          error = e;
        });
        await jest.advanceTimersByTimeAsync(limit - 1);
        expect(chunks).toHaveLength(1);
        expect(error).toBeUndefined();
        expect(cancelled).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        await loop;
        expect(error).toBeInstanceOf(TextToSpeechError);
        expect(error).toMatchObject({
          status: 200,
          retryable: true,
          requestId: "req-1",
        });
        expect((error as Error).message).toContain(`no audio for ${limit} ms`);
        expect(cancelled).toHaveBeenCalledTimes(1); // the connection is released
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it("stream bounds a read of body with the caller's own reader too", async () => {
    jest.useFakeTimers();
    try {
      const { source, cancelled } = stallingSource();
      mockStreamedBody(source);
      const speech = await client.tts.stream(
        { text: "Hi." },
        { readTimeout: 1_000 },
      );
      const reader = speech.body.getReader();
      expect((await reader.read()).value).toEqual(new Uint8Array([1, 2, 3, 4]));
      const next = reader.read().catch((e) => e);
      await jest.advanceTimersByTimeAsync(1_000);
      expect(await next).toMatchObject({
        name: "TextToSpeechError",
        status: 200,
        retryable: true,
      });
      expect(cancelled).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("stream never times a caller that plays each chunk at its own pace", async () => {
    jest.useFakeTimers();
    try {
      let pulls = 0;
      const source = new ReadableStream<Uint8Array>(
        {
          pull(c) {
            pulls++;
            c.enqueue(audio.slice((pulls - 1) * 320, pulls * 320));
            if (pulls === 3) c.close();
          },
        },
        { highWaterMark: 0 },
      );
      mockStreamedBody(source);
      const speech = await client.tts.stream(
        { text: "Hi." },
        { readTimeout: 1_000 },
      );
      const chunks: Uint8Array[] = [];
      for await (const chunk of speech) {
        chunks.push(chunk);
        await jest.advanceTimersByTimeAsync(60_000); // playing the chunk takes a minute
      }
      expect(Buffer.concat(chunks)).toEqual(Buffer.from(audio));
      expect(jest.getTimerCount()).toBe(0); // no read timer outlives its read
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    [0, 0],
    [Infinity, 0],
    [Number.MAX_SAFE_INTEGER, 1], // past setTimeout's range, where a timer fires at once
  ])(
    "stream with readTimeout %p waits for a stalled body until cancelled",
    async (readTimeout, timers) => {
      jest.useFakeTimers();
      try {
        const { source, cancelled } = stallingSource();
        mockStreamedBody(source);
        const speech = await client.tts.stream(
          { text: "Hi." },
          { readTimeout },
        );
        const chunks: Uint8Array[] = [];
        let settled = false;
        let error: unknown;
        const loop = (async () => {
          for await (const chunk of speech) chunks.push(chunk);
        })().then(
          () => (settled = true),
          (e) => {
            error = e;
            settled = true;
          },
        );
        await jest.advanceTimersByTimeAsync(3_600_000);
        expect(chunks).toHaveLength(1);
        expect(settled).toBe(false);
        expect(jest.getTimerCount()).toBe(timers);
        expect(cancelled).not.toHaveBeenCalled();
        await speech.cancel();
        await loop;
        expect(error).toBeUndefined();
        expect(cancelled).toHaveBeenCalledTimes(1);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  /**
   * Answers the next fetch the way fetch does: once the request's signal
   * aborts, the body errors with the signal's reason. The body sends `total`
   * one-byte chunks, then ends, or with `hang` waits forever for more.
   */
  const mockAbortableBody = (total: number, { hang = false } = {}) => {
    const source = { sent: 0, signal: undefined as AbortSignal | undefined };
    fetchMock.mockImplementationOnce(async (_input, init) => {
      const signal = init!.signal!;
      source.signal = signal;
      const body = new ReadableStream<Uint8Array>(
        {
          start(c) {
            signal.addEventListener("abort", () => c.error(signal.reason), {
              once: true,
            });
          },
          pull(c) {
            if (source.sent === total) {
              if (hang) return new Promise<void>(() => undefined);
              return c.close();
            }
            source.sent++;
            c.enqueue(new Uint8Array([source.sent]));
          },
        },
        { highWaterMark: 0 },
      );
      return {
        ok: true,
        status: 200,
        headers: new Headers(okHeaders),
        body,
      } as unknown as Response;
    });
    return source;
  };

  /** Runs `loop` and returns what it threw, if anything. */
  const thrownBy = async (loop: () => Promise<void>) => {
    try {
      await loop();
    } catch (e) {
      return e;
    }
  };

  it("stream stops at the caller's abort after the first chunk, as an AbortError and not a cut", async () => {
    const source = mockAbortableBody(50);
    const controller = new AbortController();
    const speech = await client.tts.stream(
      { text: "Hi." },
      { signal: controller.signal },
    );
    const chunks: Uint8Array[] = [];
    const error = await thrownBy(async () => {
      for await (const chunk of speech) {
        chunks.push(chunk);
        controller.abort(); // a barge-in
      }
    });
    expect(chunks).toHaveLength(1);
    expect(error).not.toBeInstanceOf(TextToSpeechError);
    expect((error as Error).name).toBe("AbortError");
    expect(source.signal!.aborted).toBe(true); // the download itself stopped
    expect(source.sent).toBe(1);
  });

  it("stream ends a read that waits for audio at the caller's abort", async () => {
    mockAbortableBody(1, { hang: true });
    const controller = new AbortController();
    const speech = await client.tts.stream(
      { text: "Hi." },
      { signal: controller.signal },
    );
    const chunks: Uint8Array[] = [];
    const error = await thrownBy(async () => {
      for await (const chunk of speech) {
        chunks.push(chunk);
        setTimeout(() => controller.abort(new Error("barge-in")), 5);
      }
    });
    expect(chunks).toHaveLength(1);
    expect(error).toEqual(new Error("barge-in"));
  });

  it("stream ends at an abort before the first read even when the audio is already here", async () => {
    mockAudio(); // a body read whole, as on runtimes without streamed bodies
    const controller = new AbortController();
    const speech = await client.tts.stream(
      { text: "Hi." },
      { signal: controller.signal },
    );
    controller.abort();
    const chunks: Uint8Array[] = [];
    const error = await thrownBy(async () => {
      for await (const chunk of speech) chunks.push(chunk);
    });
    expect(chunks).toHaveLength(0);
    expect((error as Error).name).toBe("AbortError");
  });

  /** A fetch that never answers and rejects with its signal's reason, as fetch does. */
  const mockNoAnswer = () =>
    fetchMock.mockImplementationOnce(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          const signal = init!.signal!;
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          });
        }),
    );

  it("stream and synthesize time out with the same TimeoutError", async () => {
    mockNoAnswer();
    mockNoAnswer();
    const errors = await Promise.all([
      client.tts.stream({ text: "Hi." }, { timeout: 20 }).catch((e) => e),
      client.tts.synthesize({ text: "Hi." }, { timeout: 20 }).catch((e) => e),
    ]);
    for (const error of errors) {
      expect(error).toBeInstanceOf(DOMException);
      expect(error.name).toBe("TimeoutError");
      expect(error.message).toBe("no audio within 20 ms");
    }
  });

  it("synthesize calls sharing one signal leave no listener on it", async () => {
    const controller = new AbortController();
    for (let i = 0; i < 13; i++) {
      mockAudio();
      await client.tts.synthesize(
        { text: "Hi." },
        { signal: controller.signal },
      );
    }
    fetchMock.mockResponseOnce("busy", { status: 503 });
    await client.tts
      .synthesize({ text: "Hi." }, { signal: controller.signal })
      .catch(() => undefined);
    fetchMock.mockRejectOnce(new TypeError("fetch failed"));
    await client.tts
      .synthesize({ text: "Hi." }, { signal: controller.signal })
      .catch(() => undefined);
    expect(fetchMock).toHaveBeenCalledTimes(15);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });

  /** A 200 whose body never ends and errors with the signal's reason, as fetch's does. */
  const mockUnfinishedAnswer = () =>
    fetchMock.mockImplementationOnce(
      async (_input, init) =>
        ({
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: () =>
            new Promise((_resolve, reject) => {
              const signal = init!.signal!;
              signal.addEventListener("abort", () => reject(signal.reason), {
                once: true,
              });
            }),
        }) as unknown as Response,
    );

  it.each([
    ["no answer after the default 30 s", mockNoAnswer, {}, 30_000],
    ["no answer after its timeout", mockNoAnswer, { timeout: 5_000 }, 5_000],
    ["half an answer after 30 s", mockUnfinishedAnswer, {}, 30_000],
    [
      "half an answer after its timeout",
      mockUnfinishedAnswer,
      { timeout: 5_000 },
      5_000,
    ],
  ])(
    "createTemporaryToken gives up %s",
    async (_name, mockAnswer, options, limit) => {
      jest.useFakeTimers();
      try {
        // Given a token host that does not finish its answer
        mockAnswer();

        // When a token is requested
        let error: unknown;
        const call = client.tts
          .createTemporaryToken({ expires_in_seconds: 60 }, options)
          .catch((e) => (error = e));
        await jest.advanceTimersByTimeAsync(limit - 1);
        expect(error).toBeUndefined();
        await jest.advanceTimersByTimeAsync(1);
        await call;

        // Then the call rejects at its limit and leaves no timer behind
        expect(error).toBeInstanceOf(DOMException);
        expect(error).toMatchObject({
          name: "TimeoutError",
          message: `no token within ${limit} ms`,
        });
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it.each([
    ["no answer", mockNoAnswer],
    ["half an answer", mockUnfinishedAnswer],
  ])(
    "createTemporaryToken with %s ends at the caller's abort, with the caller's reason",
    async (_name, mockAnswer) => {
      // Given a token request that waits for its answer
      mockAnswer();
      const controller = new AbortController();
      const reason = new Error("the user left");
      const call = client.tts.createTemporaryToken(
        { expires_in_seconds: 60 },
        { signal: controller.signal },
      );

      // When the caller aborts it
      setTimeout(() => controller.abort(reason), 5);

      // Then it rejects with that very reason, and the request is aborted too
      await expect(call).rejects.toBe(reason);
      expect((fetchMock.mock.calls[0][1]!.signal as AbortSignal).aborted).toBe(
        true,
      );
    },
  );

  it("createTemporaryToken rejects with the caller's reason when half a refusal has arrived", async () => {
    // Given a refusal whose body errors once the request is aborted
    const controller = new AbortController();
    const reason = new Error("the user left");
    fetchMock.mockImplementationOnce(
      async () =>
        ({
          ok: false,
          status: 503,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => {
            controller.abort(reason);
            throw reason;
          },
          text: () => Promise.reject(new TypeError("Body is unusable")),
        }) as unknown as Response,
    );

    // When the caller aborts the call before the rest arrives
    const call = client.tts.createTemporaryToken(
      { expires_in_seconds: 60 },
      { signal: controller.signal },
    );

    // Then it rejects with that reason, not with an error worth a retry
    await expect(call).rejects.toBe(reason);
  });

  it.each([
    [0, 0],
    [Infinity, 0],
    [2 ** 31, 1],
  ])(
    "createTemporaryToken with a timeout of %s waits until the caller's abort",
    async (timeout, timers) => {
      jest.useFakeTimers();
      try {
        // Given a token host that does not answer
        mockNoAnswer();
        const controller = new AbortController();
        const reason = new Error("the user left");
        let error: unknown;
        const call = client.tts
          .createTemporaryToken(
            { expires_in_seconds: 60 },
            { timeout, signal: controller.signal },
          )
          .catch((e) => (error = e));

        // When an hour passes
        await jest.advanceTimersByTimeAsync(3_600_000);

        // Then the call still waits, and the signal still ends it
        expect(error).toBeUndefined();
        expect(jest.getTimerCount()).toBe(timers);
        controller.abort(reason);
        await call;
        expect(error).toBe(reason);
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it("createTemporaryToken calls leave no timer and no listener on a shared signal, however they end", async () => {
    jest.useFakeTimers();
    try {
      const { signal } = new AbortController();
      const mint = () =>
        client.tts.createTemporaryToken({ expires_in_seconds: 60 }, { signal });

      // Given a token, a refusal and a network failure
      fetchMock.mockResponseOnce(JSON.stringify({ token: "tmp-token" }));
      fetchMock.mockResponseOnce(
        JSON.stringify({ detail: "Invalid API key" }),
        { status: 404, headers: { "content-type": "application/json" } },
      );
      fetchMock.mockRejectOnce(new TypeError("fetch failed"));

      // When three calls share one signal
      expect(await mint()).toBe("tmp-token");
      await expect(mint()).rejects.toThrow("Invalid API key");
      await expect(mint()).rejects.toThrow("fetch failed");

      // Then nothing of them is left
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(getEventListeners(signal, "abort")).toHaveLength(0);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it("stream releases the connection and the signal of a stream dropped unread once it is garbage-collected", async () => {
    // Given a stream nobody reads or cancels
    const register = jest.spyOn(FinalizationRegistry.prototype, "register");
    const { source, cancelled } = stallingSource();
    mockStreamedBody(source);
    const controller = new AbortController();
    let speech: TextToSpeechStream;
    let calls: Parameters<FinalizationRegistry<unknown>["register"]>[];
    try {
      speech = await client.tts.stream(
        { text: "Hi." },
        { signal: controller.signal },
      );
    } finally {
      calls = register.mock.calls.slice();
      register.mockRestore();
    }
    const registered = calls.find(([target]) => target === speech.body);
    expect(registered).toBeDefined();
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(1);

    // When the runtime collects its body and runs the cleanup
    const release = registered![1] as () => void;
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then the response body is cancelled, which releases the connection,
    // and the shared signal keeps no listener
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });

  it.each([
    [
      "read to the end",
      async (speech: TextToSpeechStream) => void (await speech.bytes()),
    ],
    ["cancelled", (speech: TextToSpeechStream) => speech.cancel()],
    [
      "left early",
      async (speech: TextToSpeechStream) => {
        for await (const chunk of speech) if (chunk) break;
      },
    ],
  ])("a stream %s drops its garbage-collection cleanup", async (_name, end) => {
    const register = jest.spyOn(FinalizationRegistry.prototype, "register");
    const unregister = jest.spyOn(FinalizationRegistry.prototype, "unregister");
    try {
      mockStreamedBody(audioSource());
      const speech = await client.tts.stream({ text: "Hi." });
      const registered = register.mock.calls.find(
        ([target]) => target === speech.body,
      );
      expect(registered).toBeDefined();
      expect(unregister).not.toHaveBeenCalled();

      await end(speech);

      expect(unregister).toHaveBeenCalledWith(registered![2]);
    } finally {
      register.mockRestore();
      unregister.mockRestore();
    }
  });

  it("stream calls sharing one signal leave no listener on it, however they end", async () => {
    const controller = new AbortController();
    const signal = controller.signal;
    const listeners = () => getEventListeners(signal, "abort").length;

    mockStreamedBody(audioSource()); // read to the end
    await (await client.tts.stream({ text: "Hi." }, { signal })).bytes();
    mockStreamedBody(audioSource()); // read to the end with the caller's own reader
    const own = (await client.tts.stream({ text: "Hi." }, { signal })).body;
    const reader = own.getReader();
    while (!(await reader.read()).done);
    mockStreamedBody(audioSource()); // left early
    for await (const chunk of await client.tts.stream(
      { text: "Hi." },
      { signal },
    )) {
      if (chunk) break;
    }
    mockStreamedBody(audioSource()); // cancelled before any read
    const cancelled = await client.tts.stream({ text: "Hi." }, { signal });
    expect(listeners()).toBe(1); // a body nobody has read yet still listens
    await cancelled.cancel();
    mockStreamedBody(
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array([1, 2]));
        },
        pull(c) {
          c.error(new TypeError("terminated"));
        },
      }),
    ); // cut
    await (await client.tts.stream({ text: "Hi." }, { signal }))
      .bytes()
      .catch(() => undefined);
    mockStreamedBody(stallingSource().source); // stalled past its read timeout
    await (await client.tts.stream({ text: "Hi." }, { signal, readTimeout: 5 }))
      .bytes()
      .catch(() => undefined);
    mockAudio(); // a body read whole
    await (await client.tts.stream({ text: "Hi." }, { signal })).bytes();
    fetchMock.mockResponseOnce("busy", { status: 503 }); // refused
    await client.tts.stream({ text: "Hi." }, { signal }).catch(() => undefined);
    fetchMock.mockRejectOnce(new TypeError("fetch failed")); // no answer
    await client.tts.stream({ text: "Hi." }, { signal }).catch(() => undefined);

    expect(fetchMock).toHaveBeenCalledTimes(9);
    expect(listeners()).toBe(0);
  });
});
