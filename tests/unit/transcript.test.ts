import fetchMock from "jest-fetch-mock";
import path from "path";
import {
  createClient,
  defaultApiKey,
  defaultBaseUrl,
  requestMatches,
} from "./utils";
import { readFile } from "fs/promises";

fetchMock.enableMocks();

const testDir = process.env["TESTDATA_DIR"] ?? "tests/static";

const assembly = createClient();

const knownTranscriptIds = ["transcript_123"];
const transcriptId = knownTranscriptIds[0];
const remoteAudioURL = "https://assembly.ai/espn.m4a";
const badRemoteAudioURL =
  "https://storage.googleapis.com/aai-web-samples/does-not-exist.m4a";

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.resetMocks();
  fetchMock.doMock();
});

describe("transcript", () => {
  it("create should create the transcript object with a remote url", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ id: transcriptId, status: "queued" }),
    );
    const transcript = await assembly.transcripts.create(
      {
        audio_url: remoteAudioURL,
      },
      {
        poll: false,
      },
    );

    expect(transcript.status).toBeTruthy();
    expect(transcript.status).not.toBe("error");
    expect(transcript.status).not.toBe("complete");
  });

  it("submit create the transcript object with a remote url", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ id: transcriptId, status: "queued" }),
    );
    const transcript = await assembly.transcripts.submit({
      audio: remoteAudioURL,
    });

    expect(transcript.status).toBeTruthy();
    expect(transcript.status).not.toBe("error");
    expect(transcript.status).not.toBe("complete");
  });

  it("submit create the transcript object with a remote url as audio_url", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ id: transcriptId, status: "queued" }),
    );
    const transcript = await assembly.transcripts.submit({
      audio_url: remoteAudioURL,
    });

    expect(transcript.status).toBeTruthy();
    expect(transcript.status).not.toBe("error");
    expect(transcript.status).not.toBe("complete");
  });

  it("create should create the transcript object with a local file", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/upload", method: "POST" }),
      JSON.stringify({ upload_url: "https://example.com" }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ id: transcriptId, status: "queued" }),
    );
    const transcript = await assembly.transcripts.create(
      {
        audio_url: path.join(testDir, "gore.wav"),
      },
      {
        poll: false,
      },
    );

    expect(["processing", "queued"]).toContain(transcript.status);
  });

  it("submit should create the transcript object with a local file", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/upload", method: "POST" }),
      JSON.stringify({ upload_url: "https://example.com" }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ id: transcriptId, status: "queued" }),
    );
    const transcript = await assembly.transcripts.submit({
      audio: path.join(testDir, "gore.wav"),
    });

    expect(["processing", "queued"]).toContain(transcript.status);
  });

  it("submit should create the transcript object from data URI", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/upload", method: "POST" }),
      JSON.stringify({ upload_url: "https://example.com" }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ id: transcriptId, status: "queued" }),
    );
    const dataUri = `data:audio/wav;base64,${await readFile(
      path.join(testDir, "gore.wav"),
      "base64",
    )}`;
    const transcript = await assembly.transcripts.submit({
      audio: dataUri,
    });

    expect(["processing", "queued"]).toContain(transcript.status);
  });

  it("should get the transcript object", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ id: transcriptId }),
    );
    const transcript = await assembly.transcripts.get(transcriptId);

    expect(transcript.id).toBeTruthy();
  });

  it("transcribe should poll the transcript object", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ status: "queued", id: transcriptId }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "processing" }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "completed" }),
    );
    const transcript = await assembly.transcripts.transcribe(
      {
        audio: remoteAudioURL,
      },
      {
        pollingInterval: 1000,
        pollingTimeout: 5000,
      },
    );

    expect(transcript.status).toBe("completed");
  }, 6000);

  it("transcribe should poll the transcript object with audio_url", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ status: "queued", id: transcriptId }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "processing" }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "completed" }),
    );
    const transcript = await assembly.transcripts.transcribe({
      audio_url: remoteAudioURL,
    });

    expect(transcript.status).toBe("completed");
  }, 6000);

  it("create should poll the transcript object", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ status: "queued", id: transcriptId }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "processing" }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "completed" }),
    );
    const transcript = await assembly.transcripts.create(
      {
        audio_url: remoteAudioURL,
      },
      {
        pollingInterval: 1000,
        pollingTimeout: 5000,
      },
    );

    expect(transcript.status).toBe("completed");
  }, 6000);

  it("should wait on the transcript until ready", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "queued", id: transcriptId }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "processing" }),
    );
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify({ status: "completed" }),
    );
    const transcript = await assembly.transcripts.waitUntilReady(transcriptId, {
      pollingInterval: 1000,
      pollingTimeout: 5000,
    });

    expect(transcript.status).toBe("completed");
  }, 6000);

  it("should retrieve a page of transcripts", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "GET" }),
      JSON.stringify({
        transcripts: [],
        page_details: {
          limit: 20,
          result_count: 10,
          next_url: `https://api.assemblyai.com/v2/transcript?after_id=${knownTranscriptIds[0]}`,
          previous_url: "https://api.assemblyai.com/v2/transcript",
        },
      }),
    );
    const page = await assembly.transcripts.list();
    expect(page.transcripts).toBeInstanceOf(Array);
    expect(page.page_details).not.toBeNull();
  });

  it("should delete the transcript object", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({
        url: `/v2/transcript/${transcriptId}`,
        method: "DELETE",
      }),
      JSON.stringify({ id: transcriptId }),
    );
    const transcript = await assembly.transcripts.delete(transcriptId);

    expect(fetch).toHaveBeenLastCalledWith(
      `${defaultBaseUrl}/v2/transcript/${transcriptId}`,
      {
        cache: "no-store",
        headers: {
          Authorization: defaultApiKey,
          "Content-Type": "application/json",
          "User-Agent": expect.any(String),
        },
        method: "DELETE",
      },
    );
    expect(transcript.id).toBe(transcriptId);
  });

  it("submit should fail to create the transcript object", async () => {
    const errorResponse = { status: "error" };
    fetchMock.mockResponseOnce(JSON.stringify(errorResponse));
    const transcript = await assembly.transcripts.submit({
      audio: badRemoteAudioURL,
    });

    expect(transcript).toStrictEqual(errorResponse);
    expect(fetch).toHaveBeenLastCalledWith(`${defaultBaseUrl}/v2/transcript`, {
      body: JSON.stringify({ audio_url: badRemoteAudioURL }),
      cache: "no-store",
      headers: {
        Authorization: defaultApiKey,
        "Content-Type": "application/json",
        "User-Agent": expect.any(String),
      },
      method: "POST",
    });
  });

  it("create should fail to create the transcript object", async () => {
    const errorResponse = { status: "error" };
    fetchMock.mockResponseOnce(JSON.stringify(errorResponse));
    const transcript = await assembly.transcripts.create(
      {
        audio_url: badRemoteAudioURL,
      },
      {
        poll: false,
      },
    );

    expect(transcript).toStrictEqual(errorResponse);
    expect(fetch).toHaveBeenLastCalledWith(`${defaultBaseUrl}/v2/transcript`, {
      body: JSON.stringify({ audio_url: badRemoteAudioURL }),
      cache: "no-store",
      headers: {
        Authorization: defaultApiKey,
        "Content-Type": "application/json",
        "User-Agent": expect.any(String),
      },
      method: "POST",
    });
  });

  it("transcribe should fail to poll", async () => {
    fetchMock.mockResponse(JSON.stringify({ status: "queued" }));
    const promise = assembly.transcripts.transcribe(
      {
        audio: badRemoteAudioURL,
      },
      {
        pollingInterval: 1_000,
        pollingTimeout: 1_000,
      },
    );

    await expect(promise).rejects.toThrow("Polling timeout");
    fetchMock.resetMocks();
  }, 5000);

  describe("the times of the status requests", () => {
    // In seconds, for a transcript that is ready after 12 seconds.
    const timesOf = async (
      options?: { pollingInterval?: number },
      answerTime = 100,
    ) => {
      jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask"] });
      const startTime = Date.now();
      const times: number[] = [];
      fetchMock.mockImplementation(async () => {
        const elapsed = Date.now() - startTime;
        times.push(elapsed / 1_000);
        await new Promise((resolve) => setTimeout(resolve, answerTime));
        const status = elapsed < 12_000 ? "processing" : "completed";
        return new Response(JSON.stringify({ id: transcriptId, status }));
      });
      try {
        const transcript = assembly.transcripts.waitUntilReady(
          transcriptId,
          options,
        );
        await jest.advanceTimersByTimeAsync(30_000);
        await expect(transcript).resolves.toMatchObject({
          status: "completed",
        });
      } finally {
        jest.useRealTimers();
        fetchMock.resetMocks();
      }
      return times;
    };

    it("follow the pollingInterval the caller set", async () => {
      const times = await timesOf({ pollingInterval: 3_000 });
      expect(times).toEqual([0, 3.1, 6.2, 9.3, 12.4]);
    });

    it("are the same without one, with a request after 2 seconds added", async () => {
      expect(await timesOf()).toEqual([0, 2, 3.1, 6.2, 9.3, 12.4]);
    });

    it.each([
      [1_500, [0, 4.5, 9, 13.5], [0, 2, 4.5, 9, 13.5]],
      [2_500, [0, 5.5, 11, 16.5], [0, 5.5, 11, 16.5]],
    ])(
      "keep their places when an answer takes %i ms",
      async (answerTime, withInterval, without) => {
        const interval = { pollingInterval: 3_000 };
        expect(await timesOf(interval, answerTime)).toEqual(withInterval);
        expect(await timesOf(undefined, answerTime)).toEqual(without);
      },
    );
  });

  describe("a status request without an answer", () => {
    // Pending until the request is aborted, as on a connection that is gone.
    const noAnswer = (_input: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      });

    beforeEach(() => {
      jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask"] });
    });

    afterEach(() => {
      jest.useRealTimers();
      fetchMock.resetMocks();
    });

    it("is followed by the next one after 30 seconds", async () => {
      fetchMock.mockImplementationOnce(noAnswer);
      fetchMock.mockResponseOnce(
        JSON.stringify({ id: transcriptId, status: "completed" }),
      );
      const transcript = assembly.transcripts.waitUntilReady(transcriptId);
      await jest.advanceTimersByTimeAsync(30_000);
      await expect(transcript).resolves.toMatchObject({ status: "completed" });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("rejects with the ID of the transcript after ten in a row", async () => {
      fetchMock.mockImplementation(noAnswer);
      const outcome = expect(
        assembly.transcripts.waitUntilReady(transcriptId),
      ).rejects.toThrow(transcriptId);
      await jest.advanceTimersByTimeAsync(300_000);
      await outcome;
      expect(fetchMock).toHaveBeenCalledTimes(10);
    });

    it("does not outlast the pollingTimeout", async () => {
      fetchMock.mockImplementation(noAnswer);
      const outcome = expect(
        assembly.transcripts.waitUntilReady(transcriptId, {
          pollingTimeout: 10_000,
        }),
      ).rejects.toThrow("Polling timeout");
      await jest.advanceTimersByTimeAsync(10_000);
      await outcome;
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("leaves a slow download its time", async () => {
      fetchMock.mockImplementation(async (_input, init) => {
        const response = new Response();
        response.json = () =>
          new Promise((resolve, reject) => {
            init?.signal?.addEventListener("abort", reject);
            setTimeout(() => resolve({ status: "completed" }), 60_000);
          });
        return response;
      });
      const transcript = assembly.transcripts.waitUntilReady(transcriptId);
      await jest.advanceTimersByTimeAsync(60_000);
      await expect(transcript).resolves.toMatchObject({ status: "completed" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it("asks a last time when the pollingTimeout ends", async () => {
    fetchMock.mockResponses(
      JSON.stringify({ id: transcriptId, status: "processing" }),
      JSON.stringify({ id: transcriptId, status: "completed" }),
    );
    const startTime = Date.now();
    const transcript = await assembly.transcripts.waitUntilReady(transcriptId, {
      pollingInterval: 3_000,
      pollingTimeout: 200,
    });
    expect(transcript.status).toBe("completed");
    expect(Date.now() - startTime).toBeLessThan(900);
  });

  it("create should fail to poll", async () => {
    fetchMock.mockResponse(JSON.stringify({ status: "queued" }));
    const promise = assembly.transcripts.create(
      {
        audio_url: badRemoteAudioURL,
      },
      {
        pollingInterval: 1_000,
        pollingTimeout: 1_000,
      },
    );

    await expect(promise).rejects.toThrow("Polling timeout");
    fetchMock.resetMocks();
  }, 5000);

  it("should get paragraphs", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({
        url: `/v2/transcript/${transcriptId}/paragraphs`,
        method: "GET",
      }),
      JSON.stringify({
        transcriptId,
        paragraphs: ["paragraph 1"],
        speech_model_used: "universal-2",
      }),
    );
    const paragraphsResponse =
      await assembly.transcripts.paragraphs(transcriptId);

    expect(paragraphsResponse.paragraphs).toBeInstanceOf(Array);
    expect(paragraphsResponse.paragraphs.length).toBeGreaterThan(0);
    expect(paragraphsResponse.speech_model_used).toBe("universal-2");
  });

  it("should get sentences", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({
        url: `/v2/transcript/${transcriptId}/sentences`,
        method: "GET",
      }),
      JSON.stringify({
        transcriptId,
        sentences: ["sentence 1"],
        speech_model_used: "universal-2",
      }),
    );
    const sentencesResponse =
      await assembly.transcripts.sentences(transcriptId);

    expect(sentencesResponse.sentences).toBeInstanceOf(Array);
    expect(sentencesResponse.sentences.length).toBeGreaterThan(0);
    expect(sentencesResponse.speech_model_used).toBe("universal-2");
  });

  it("should get srt subtitles", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({
        url: `/v2/transcript/${transcriptId}/srt?chars_per_caption=32`,
        method: "GET",
      }),
      "Lorem ipsum",
    );
    const subtitle = await assembly.transcripts.subtitles(
      transcriptId,
      "srt",
      32,
    );

    expect(subtitle).toBeTruthy();
  });

  it("should get vtt subtitles", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({
        url: `/v2/transcript/${transcriptId}/vtt?chars_per_caption=32`,
        method: "GET",
      }),
      "Lorem ipsum",
    );
    const subtitle = await assembly.transcripts.subtitles(
      transcriptId,
      "vtt",
      32,
    );

    expect(subtitle).toBeTruthy();
  });

  it("should get redacted audio", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({
        url: `/v2/transcript/${transcriptId}/redacted-audio`,
        method: "GET",
      }),
      JSON.stringify({
        status: "redacted_audio_ready",
        redacted_audio_url: "https://some-url.com",
      }),
    );
    const redactedAudioResponse =
      await assembly.transcripts.redactedAudio(transcriptId);
    expect(redactedAudioResponse.status).toBe("redacted_audio_ready");
    expect(redactedAudioResponse.redacted_audio_url).toBeTruthy();
  });

  it("should get redacted audio file", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({
        url: `/v2/transcript/${transcriptId}/redacted-audio`,
        method: "GET",
      }),
      JSON.stringify({
        status: "redacted_audio_ready",
        redacted_audio_url: "https://some-url.com",
      }),
    );
    fetchMock.doMockOnceIf("https://some-url.com/", "audio data");
    const redactedAudioResponse =
      await assembly.transcripts.redactedAudioFile(transcriptId);
    expect(redactedAudioResponse).toBeTruthy();
  });

  it("should word search", async () => {
    fetchMock.mockResponseOnce(
      JSON.stringify({
        id: transcriptId,
        total_count: 1,
        matches: [{}],
      }),
    );
    const searchResponse = await assembly.transcripts.wordSearch(transcriptId, [
      "bears",
    ]);

    expect(searchResponse.id).toBe(transcriptId);
    expect(searchResponse.total_count).toBe(1);
    expect(searchResponse.matches).toBeInstanceOf(Array);
  });

  it("should handle transcript response with speech_model_used field", async () => {
    const transcriptWithSpeechModelUsed = {
      id: transcriptId,
      status: "completed",
      speech_model_used: "best",
    };
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify(transcriptWithSpeechModelUsed),
    );
    const transcript = await assembly.transcripts.get(transcriptId);

    expect(transcript.id).toBe(transcriptId);
    expect(transcript.speech_model_used).toBe("best");
  });

  it("should handle transcript response without speech_model_used field", async () => {
    // This test verifies that the SDK gracefully handles responses
    // where speech_model_used is not present, as the field has not yet
    // been added to the API for all users.
    const transcriptWithoutSpeechModelUsed = {
      id: transcriptId,
      status: "completed",
      // speech_model_used intentionally omitted
    };
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify(transcriptWithoutSpeechModelUsed),
    );
    const transcript = await assembly.transcripts.get(transcriptId);

    expect(transcript.id).toBe(transcriptId);
    expect(transcript.speech_model_used).toBeUndefined();
  });

  it("should handle transcript response with metadata warnings", async () => {
    const transcriptWithWarnings = {
      id: transcriptId,
      status: "completed",
      metadata: {
        domain_used: null,
        warnings: [
          {
            message:
              "Skipped medical-v1 correction because the language is not supported",
          },
        ],
      },
    };
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify(transcriptWithWarnings),
    );
    const transcript = await assembly.transcripts.get(transcriptId);

    expect(transcript.id).toBe(transcriptId);
    expect(transcript.metadata).toBeDefined();
    expect(transcript.metadata!.warnings).toHaveLength(1);
    expect(transcript.metadata!.warnings![0].message).toBe(
      "Skipped medical-v1 correction because the language is not supported",
    );
    expect(transcript.metadata!.domain_used).toBeNull();
  });

  it("should handle transcript response with metadata but no warnings key", async () => {
    const transcriptWithMetadataNoWarnings = {
      id: transcriptId,
      status: "completed",
      metadata: {
        domain_used: null,
      },
    };
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify(transcriptWithMetadataNoWarnings),
    );
    const transcript = await assembly.transcripts.get(transcriptId);

    expect(transcript.id).toBe(transcriptId);
    expect(transcript.metadata).toBeDefined();
    expect(transcript.metadata!.domain_used).toBeNull();
    expect(transcript.metadata!.warnings).toBeUndefined();
  });

  it("should handle transcript response without metadata", async () => {
    const transcriptWithoutMetadata = {
      id: transcriptId,
      status: "completed",
      // metadata intentionally omitted
    };
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify(transcriptWithoutMetadata),
    );
    const transcript = await assembly.transcripts.get(transcriptId);

    expect(transcript.id).toBe(transcriptId);
    expect(transcript.metadata).toBeUndefined();
  });

  it("should include redact_pii_return_unredacted in the request body when set", async () => {
    fetchMock.doMockOnceIf(
      requestMatches({ url: "/v2/transcript", method: "POST" }),
      JSON.stringify({ id: transcriptId, status: "queued" }),
    );

    await assembly.transcripts.submit({
      audio_url: remoteAudioURL,
      redact_pii: true,
      redact_pii_policies: ["person_name"],
      redact_pii_return_unredacted: true,
    });

    const requestBody = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(requestBody.redact_pii).toBe(true);
    expect(requestBody.redact_pii_return_unredacted).toBe(true);
  });

  it("should expose unredacted_text, unredacted_words, and unredacted_utterances on the response", async () => {
    const unredactedResponse = {
      id: transcriptId,
      status: "completed",
      text: "Hi, my name is [PERSON_NAME].",
      unredacted_text: "Hi, my name is Alice.",
      words: [
        { text: "Hi,", start: 0, end: 100, confidence: 0.99 },
        { text: "my", start: 100, end: 200, confidence: 0.99 },
        { text: "name", start: 200, end: 300, confidence: 0.99 },
        { text: "is", start: 300, end: 400, confidence: 0.99 },
        { text: "[PERSON_NAME].", start: 400, end: 600, confidence: 0.99 },
      ],
      unredacted_words: [
        { text: "Hi,", start: 0, end: 100, confidence: 0.99 },
        { text: "my", start: 100, end: 200, confidence: 0.99 },
        { text: "name", start: 200, end: 300, confidence: 0.99 },
        { text: "is", start: 300, end: 400, confidence: 0.99 },
        { text: "Alice.", start: 400, end: 600, confidence: 0.99 },
      ],
      utterances: [
        {
          text: "Hi, my name is [PERSON_NAME].",
          start: 0,
          end: 600,
          confidence: 0.99,
          speaker: "A",
          words: [],
        },
      ],
      unredacted_utterances: [
        {
          text: "Hi, my name is Alice.",
          start: 0,
          end: 600,
          confidence: 0.99,
          speaker: "A",
          words: [],
        },
      ],
    };
    fetchMock.doMockOnceIf(
      requestMatches({ url: `/v2/transcript/${transcriptId}`, method: "GET" }),
      JSON.stringify(unredactedResponse),
    );
    const transcript = await assembly.transcripts.get(transcriptId);

    expect(transcript.text).toBe("Hi, my name is [PERSON_NAME].");
    expect(transcript.unredacted_text).toBe("Hi, my name is Alice.");
    expect(transcript.unredacted_words).toBeDefined();
    expect(transcript.unredacted_words!.length).toBe(5);
    expect(transcript.unredacted_words![4].text).toBe("Alice.");
    expect(transcript.unredacted_utterances).toBeDefined();
    expect(transcript.unredacted_utterances!.length).toBe(1);
    expect(transcript.unredacted_utterances![0].text).toBe(
      "Hi, my name is Alice.",
    );
  });
});
