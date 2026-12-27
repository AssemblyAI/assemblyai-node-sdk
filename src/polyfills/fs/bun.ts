import { ReadFile } from "./types";

declare const Bun: {
  file(path: string): BunFile;
};
declare type BunFile = {
  stream(): ReadableStream<Uint8Array>;
};

export const readFile: ReadFile = async (path) => Bun.file(path).stream();
