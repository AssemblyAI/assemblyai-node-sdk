import fetchMock from "jest-fetch-mock";
import { createClient } from "./utils";

fetchMock.enableMocks();

const tokenParams = { expires_in_seconds: 60 };
const tokenRequest = (request: Request) =>
  request.url ===
    "https://streaming.assemblyai.com/v3/token?expires_in_seconds=60" &&
  request.method === "GET";

function mockPendingRequest() {
  fetchMock.mockImplementation(
    (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(
            new Error("The token request did not receive an abort signal"),
          );
          return;
        }
        if (signal.aborted) reject(signal.reason);
        else
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          });
      }),
  );
}

describe("streaming temporary token", () => {
  beforeEach(() => {
    fetchMock.resetMocks();
    fetchMock.doMock();
  });

  afterEach(() => {
    fetchMock.resetMocks();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("keeps the existing one-argument call without a deadline", async () => {
    jest.useFakeTimers();
    fetchMock.doMockOnceIf(
      tokenRequest,
      JSON.stringify({ token: "tmp-token" }),
    );

    expect(
      await createClient().streaming.createTemporaryToken(tokenParams),
    ).toBe("tmp-token");
    expect(fetchMock.mock.calls[0][1]?.signal).toBeUndefined();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("forwards an external signal when no timeout is set", async () => {
    const controller = new AbortController();
    fetchMock.doMockOnceIf(
      tokenRequest,
      JSON.stringify({ token: "tmp-token" }),
    );

    const token = await createClient().streaming.createTemporaryToken(
      tokenParams,
      { signal: controller.signal },
    );

    expect(token).toBe("tmp-token");
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it("aborts with TimeoutError when the request deadline expires", async () => {
    jest.useFakeTimers();
    mockPendingRequest();

    const request = createClient().streaming.createTemporaryToken(tokenParams, {
      timeout: 25,
    });
    const rejection = expect(request).rejects.toMatchObject({
      name: "TimeoutError",
    });

    await jest.advanceTimersByTimeAsync(25);
    await rejection;
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each([undefined, 5_000])(
    "preserves an external abort reason with timeout %s",
    async (timeout) => {
      jest.useFakeTimers();
      const controller = new AbortController();
      const abortReason = new Error("caller-stop");
      mockPendingRequest();

      const request = createClient().streaming.createTemporaryToken(
        tokenParams,
        {
          timeout,
          signal: controller.signal,
        },
      );
      controller.abort(abortReason);

      await expect(request).rejects.toBe(abortReason);
      expect(jest.getTimerCount()).toBe(0);
    },
  );

  it.each([undefined, 5_000])(
    "rejects an already-aborted signal with timeout %s",
    async (timeout) => {
      jest.useFakeTimers();
      const controller = new AbortController();
      const abortReason = new Error("already-stopped");
      controller.abort(abortReason);
      mockPendingRequest();

      await expect(
        createClient().streaming.createTemporaryToken(tokenParams, {
          timeout,
          signal: controller.signal,
        }),
      ).rejects.toBe(abortReason);
      expect(jest.getTimerCount()).toBe(0);
    },
  );

  it("uses the timeout when it expires before the external signal", async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    const removeListener = jest.spyOn(controller.signal, "removeEventListener");
    mockPendingRequest();
    const request = createClient().streaming.createTemporaryToken(tokenParams, {
      timeout: 25,
      signal: controller.signal,
    });
    const rejection = expect(request).rejects.toMatchObject({
      name: "TimeoutError",
    });

    await jest.advanceTimersByTimeAsync(25);
    await rejection;
    controller.abort(new Error("too-late"));
    expect(controller.signal.aborted).toBe(true);
    expect(removeListener).toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("clears the timeout and external listener after a successful request", async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    const addListener = jest.spyOn(controller.signal, "addEventListener");
    const removeListener = jest.spyOn(controller.signal, "removeEventListener");
    fetchMock.doMockOnceIf(
      tokenRequest,
      JSON.stringify({ token: "tmp-token" }),
    );

    const token = await createClient().streaming.createTemporaryToken(
      tokenParams,
      { timeout: 5_000, signal: controller.signal },
    );

    const abortListener = addListener.mock.calls[0]?.[1];
    expect(token).toBe("tmp-token");
    expect(abortListener).toBeDefined();
    expect(removeListener).toHaveBeenCalledWith("abort", abortListener);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each(["network", "http", "json"])(
    "clears the timeout and external listener after a %s failure",
    async (failure) => {
      jest.useFakeTimers();
      const controller = new AbortController();
      const addListener = jest.spyOn(controller.signal, "addEventListener");
      const removeListener = jest.spyOn(
        controller.signal,
        "removeEventListener",
      );
      if (failure === "network") fetchMock.mockRejectOnce(new Error("offline"));
      else if (failure === "http")
        fetchMock.mockResponseOnce('{"error":"refused"}', { status: 401 });
      else fetchMock.mockResponseOnce("not json");

      await expect(
        createClient().streaming.createTemporaryToken(tokenParams, {
          timeout: 5_000,
          signal: controller.signal,
        }),
      ).rejects.toBeInstanceOf(Error);
      const abortListener = addListener.mock.calls[0]?.[1];
      expect(abortListener).toBeDefined();
      expect(removeListener).toHaveBeenCalledWith("abort", abortListener);
      expect(jest.getTimerCount()).toBe(0);
    },
  );
});
