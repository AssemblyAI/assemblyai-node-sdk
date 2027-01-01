import { ReadFile } from "./types";

declare const Deno: {
  open(path: string): Promise<DenoFile>;
};
declare type DenoFile = {
  readable: ReadableStream<Uint8Array>;
};

export const readFile: ReadFile = async (path) =>
  (await Deno.open(path)).readable;
