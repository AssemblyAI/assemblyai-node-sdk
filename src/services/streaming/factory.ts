import {
  BaseServiceParams,
  StreamingTokenParams,
  StreamingTranscriberParams,
  StreamingTemporaryTokenResponse,
} from "../..";
import { StreamingTranscriber } from "./service";
import { BaseService } from "../base";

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

  async createTemporaryToken(params: StreamingTokenParams) {
    const searchParams = new URLSearchParams();

    // Add each param to the search params
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        searchParams.append(key, String(value));
      }
    });

    const queryString = searchParams.toString();
    const url = queryString ? `/v3/token?${queryString}` : "/v3/token";

    const data = await this.fetchJson<StreamingTemporaryTokenResponse>(url, {
      method: "GET",
    });
    return data.token;
  }
}

export class StreamingServiceFactory extends StreamingTranscriberFactory {}
