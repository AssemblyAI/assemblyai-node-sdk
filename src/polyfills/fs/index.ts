import { ReadFile } from "./types";

export const readFile: ReadFile = async () => {
  throw new Error(
    "Interacting with the file system is not supported in this environment.",
  );
};
