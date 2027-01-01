import fs from "fs";
import { mkdtemp, rm, truncate, writeFile } from "fs/promises";
import http from "http";
import type { AddressInfo } from "net";
import os from "os";
import path from "path";
import { AssemblyAI } from "../../src";

// These tests upload to a local server with the fetch of Node.js, because they
// are about how much of a file is held between the disk and the socket.
const fileSize = 64 * 1024 * 1024;
let directory: string;
let bigFile: string;
let server: http.Server;
let onRequest: http.RequestListener;
let client: AssemblyAI;

const uploaded = JSON.stringify({ upload_url: "https://example.com/upload" });

beforeAll(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "assemblyai-upload-"));
  bigFile = path.join(directory, "big.wav");
  await writeFile(bigFile, "");
  await truncate(bigFile, fileSize);
  server = http.createServer((request, response) =>
    onRequest(request, response),
  );
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  client = new AssemblyAI({
    apiKey: "key",
    baseUrl: `http://127.0.0.1:${port}`,
  });
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
});

afterEach(() => jest.restoreAllMocks());

describe("files.upload with a path", () => {
  it("reads the file only as fast as the server takes it", async () => {
    const open = jest.spyOn(fs, "createReadStream");
    let received = 0;
    let takeBody: () => void = () => undefined;
    const requested = new Promise<void>((resolve) => {
      onRequest = (request, response) => {
        takeBody = () => {
          request.on("data", (chunk) => (received += chunk.length));
          request.on("end", () => response.end(uploaded));
        };
        resolve();
      };
    });

    const upload = client.files.upload(bigFile);
    await requested;
    await new Promise((resolve) => setTimeout(resolve, 500));
    // What was read is in the socket buffers of the local connection.
    const file = open.mock.results[0].value as fs.ReadStream;
    expect(file.bytesRead).toBeLessThan(fileSize / 2);

    takeBody();
    await expect(upload).resolves.toBe("https://example.com/upload");
    expect(received).toBe(fileSize);
  }, 20_000);

  it("does not let fetch keep a copy of the body", async () => {
    onRequest = (request, response) => {
      request.resume();
      request.on("end", () => response.end(uploaded));
    };
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    await client.files.upload(bigFile);
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({ redirect: "error" });
  }, 20_000);

  it("rejects with the file system's error when there is no such file", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    await expect(
      client.files.upload(path.join(directory, "missing.wav")),
    ).rejects.toMatchObject({
      code: "ENOENT",
      message: expect.stringContaining("missing.wav"),
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["the connection is cut", (request) => request.socket.destroy()],
    ["the API refuses it", (_, response) => response.writeHead(401).end()],
  ] as [string, http.RequestListener][])(
    "closes the file when %s",
    async (_name, listener) => {
      onRequest = listener;
      const open = jest.spyOn(fs, "createReadStream");
      await expect(client.files.upload(bigFile)).rejects.toThrow();
      const file = open.mock.results[0].value as fs.ReadStream;
      expect(file.destroyed).toBe(true);
    },
  );

  it("closes the file when there is no connection", async () => {
    const open = jest.spyOn(fs, "createReadStream");
    const unused = http.createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => unused.once("listening", resolve));
    const { port } = unused.address() as AddressInfo;
    await new Promise((resolve) => unused.close(resolve));
    const offline = new AssemblyAI({
      apiKey: "key",
      baseUrl: `http://127.0.0.1:${port}`,
    });
    await expect(offline.files.upload(bigFile)).rejects.toThrow("fetch failed");
    const file = open.mock.results[0].value as fs.ReadStream;
    expect(file.destroyed).toBe(true);
  });
});
