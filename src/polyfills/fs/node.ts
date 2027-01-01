import { once } from "events";
import { createReadStream } from "fs";
import { Readable } from "stream";
import { ReadFile } from "./types";

/** `Readable.toWeb()` with the options that `@types/node` 18 leaves out. */
const toWeb = Readable.toWeb as unknown as (
  stream: Readable,
  options: { strategy: { highWaterMark: number } },
) => ReadableStream<Uint8Array>;

export const readFile: ReadFile = async (path, signal) => {
  const file = createReadStream(path);
  signal?.addEventListener("abort", () => file.destroy(), { once: true });
  // A path that cannot be opened rejects here, with the error of the file system.
  await once(file, "open");
  // Read at most 4 chunks of 64 KiB ahead. The default on Node 18 is 65,536
  // chunks, which is the whole file when the disk is faster than the network.
  return toWeb(file, { strategy: { highWaterMark: 4 } });
};
