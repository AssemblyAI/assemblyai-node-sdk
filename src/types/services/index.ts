import { UserAgent } from "..";

type BaseServiceParams = {
  apiKey: string;
  baseUrl?: string;
  /** The Streaming API base URL, as `https://` or `wss://`, for `streaming.transcriber()` and `streaming.createTemporaryToken()`. Defaults to `https://streaming.assemblyai.com`; `https://streaming.us.assemblyai.com` and `https://streaming.eu.assemblyai.com` keep audio in the US or EU. */
  streamingBaseUrl?: string;
  syncBaseUrl?: string;
  dictationBaseUrl?: string;
  /** The Diarization API base URL. Defaults to `https://diarization.assemblyai.com`; `https://diarization.us.assemblyai.com` and `https://diarization.eu.assemblyai.com` keep requests in the US or EU. */
  diarizationBaseUrl?: string;
  llmGatewayBaseUrl?: string;
  /** The Text-to-Speech API base URL. Defaults to `https://tts.us.assemblyai.com`; `https://tts.eu.assemblyai.com` keeps requests in the EU. */
  ttsBaseUrl?: string;
  /**
   * The AssemblyAI user agent to use for requests.
   * The provided components will be merged into the default AssemblyAI user agent.
   * If `false`, the AssemblyAI user agent will be removed.
   */
  userAgent?: UserAgent | false;
};

export type { BaseServiceParams };
