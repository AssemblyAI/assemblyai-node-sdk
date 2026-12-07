import {
  BaseServiceParams,
  StreamingTokenParams,
  StreamingTokenRequestOptions,
  StreamingTranscriberParams,
  StreamingTemporaryTokenResponse,
} from "../..";
import { StreamingTranscriber } from "./service";
import { BaseService } from "../base";

function requestDeadline(timeoutMs?: number, external?: AbortSignal) {
  if (timeoutMs === undefined) {
    return { signal: external, release: () => {} };
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () =>
      controller.abort(
        new DOMException(
          `Request timed out after ${timeoutMs} ms`,
          "TimeoutError",
        ),
      ),
    timeoutMs,
  );
  const forwardAbort = () => controller.abort(external?.reason);

  if (external?.aborted) forwardAbort();
  else external?.addEventListener("abort", forwardAbort, { once: true });

  return {
    signal: controller.signal,
    release: () => {
      clearTimeout(timer);
      external?.removeEventListener("abort", forwardAbort);
    },
  };
}

export class StreamingTranscriberFactory extends BaseService {
  private baseServiceParams: BaseServiceParams;

  constructor(params: BaseServiceParams) {
    super(params);
    this.baseServiceParams = params;
  }

  transcriber(params: StreamingTranscriberParams): StreamingTranscriber {
    const serviceParams = { ...params };

    if (!serviceParams.token && !serviceParams.apiKey) {
      serviceParams.apiKey = this.baseServiceParams.apiKey;
    }

    return new StreamingTranscriber(serviceParams);
  }

  /**
   * Create a temporary token for a streaming session.
   * @param params - Token expiration and session duration limits.
   * @param options - Optional client-side timeout and cancellation signal.
   * @returns The temporary token.
   */
  async createTemporaryToken(
    params: StreamingTokenParams,
    options: StreamingTokenRequestOptions = {},
  ) {
    const searchParams = new URLSearchParams();

    // Add each param to the search params
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        searchParams.append(key, String(value));
      }
    });

    const queryString = searchParams.toString();
    const url = queryString ? `/v3/token?${queryString}` : "/v3/token";

    const deadline = requestDeadline(options.timeout, options.signal);
    try {
      const data = await this.fetchJson<StreamingTemporaryTokenResponse>(url, {
        method: "GET",
        signal: deadline.signal,
      });
      return data.token;
    } finally {
      deadline.release();
    }
  }
}

export class StreamingServiceFactory extends StreamingTranscriberFactory {}
