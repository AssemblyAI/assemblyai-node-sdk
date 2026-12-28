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
  if (!timeoutMs || timeoutMs === Infinity) {
    return { signal: external, release: () => {} };
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let remaining = timeoutMs;
  const schedule = () => {
    // Longer delays overflow to 1 ms in Node. Keep the requested duration.
    const delay = Math.min(remaining, 2_147_483_647);
    timer = setTimeout(() => {
      remaining -= delay;
      if (remaining > 0) schedule();
      else
        controller.abort(
          new DOMException(
            `Request timed out after ${timeoutMs} ms`,
            "TimeoutError",
          ),
        );
    }, delay);
  };
  schedule();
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
    const serviceParams = {
      ...params,
      // Token requests need an HTTP URL; `transcriber()` derives the WebSocket one.
      baseUrl: params.baseUrl?.replace(/^ws/i, "http").replace(/\/+$/, ""),
    };
    super(serviceParams);
    this.baseServiceParams = serviceParams;
  }

  /**
   * Creates a streaming transcriber; nothing connects until `connect()`.
   *
   * The client's API key is used when `params` has neither `token` nor
   * `apiKey`; the host follows the client's `streamingBaseUrl` unless
   * `websocketBaseUrl` is given.
   */
  transcriber(params: StreamingTranscriberParams): StreamingTranscriber {
    const serviceParams = { ...params };

    if (!serviceParams.token && !serviceParams.apiKey) {
      serviceParams.apiKey = this.baseServiceParams.apiKey;
    }
    if (!serviceParams.websocketBaseUrl && this.baseServiceParams.baseUrl) {
      serviceParams.websocketBaseUrl =
        this.baseServiceParams.baseUrl.replace(/^http/i, "ws") + "/v3/ws";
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
