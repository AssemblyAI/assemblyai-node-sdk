import fetchMock from "jest-fetch-mock";
import type { TranscribeParams } from "../../src";
import { createClient } from "./utils";

fetchMock.enableMocks();

it("sends static entities and redacted audio options", async () => {
  fetchMock.mockResponse(JSON.stringify({ id: "1", status: "queued" }));
  const params: TranscribeParams = {
    audio_url: "https://example.com/a.mp3",
    redact_pii: true,
    redact_pii_policies: ["person_name"],
    redact_static_entities: { PROJECT: ["Falcon"] },
    redact_pii_audio: true,
    redact_pii_audio_options: {
      override_audio_redaction_method: "silence",
      return_redacted_no_speech_audio: true,
    },
  };
  await createClient().transcripts.submit(params);
  const body = fetchMock.mock.lastCall?.[1]?.body as string;
  expect(JSON.parse(body)).toEqual(params);
});
