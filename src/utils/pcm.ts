import type { AudioEncoding } from "../types";

/** Bytes per sample of the encodings whose size gives their duration. */
export const SAMPLE_BYTES: { [encoding in AudioEncoding]?: number } = {
  pcm_s16le: 2,
  pcm_mulaw: 1,
};
