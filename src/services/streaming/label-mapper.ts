import { StreamingWord, TurnEvent } from "../../types/streaming";
import { Channel, VadFrame } from "../../types/streaming/dual-channel";

export type LabelMapperParams = {
  /** Per-word energy ratio above which a channel is declared dominant. */
  dominanceRatio: number;
};

/** Index of the first frame at or after `ts`. `frames` are in time order. */
function firstFrameFrom(frames: VadFrame[], ts: number): number {
  let low = 0;
  let high = frames.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (frames[middle].ts < ts) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Append-only buffer of the last `windowMs` of VAD frames. Each channel's
 * frames are in stream-relative ms order; the channels are not in order with
 * each other, since one can be delivered later than the other, so the frames
 * are kept per channel.
 * `pushFrame` is O(1) amortized; `framesInWindow` finds the window by binary
 * search, because every event of a turn looks up all of its words again.
 *
 * Runtime-agnostic — no DOM or Web Audio dependencies.
 */
export class VadTimeline {
  private readonly frames = new Map<string, VadFrame[]>();
  private newest = -Infinity;

  constructor(private readonly windowMs: number) {}

  pushFrame(frame: VadFrame): void {
    let frames = this.frames.get(frame.channel);
    if (!frames) {
      frames = [];
      this.frames.set(frame.channel, frames);
    }
    frames.push(frame);
    this.newest = Math.max(this.newest, frame.ts);
    // Drop old frames now and then, so that the lists stay bounded.
    if (frames.length % 1024 === 0) {
      frames.splice(0, firstFrameFrom(frames, this.newest - this.windowMs));
    }
  }

  framesInWindow(startMs: number, endMs: number): VadFrame[] {
    const from = Math.max(startMs, this.newest - this.windowMs);
    const out: VadFrame[] = [];
    for (const frames of this.frames.values()) {
      for (let i = firstFrameFrom(frames, from); i < frames.length; i++) {
        if (frames[i].ts > endMs) break;
        out.push(frames[i]);
      }
    }
    return out;
  }

  clear(): void {
    this.frames.clear();
    this.newest = -Infinity;
  }
}

/**
 * Sum per-channel active RMS over a window. Returns a Map from channel name
 * to total score. Channels with zero score are omitted.
 */
function scoreChannels(frames: VadFrame[]): Map<string, number> {
  const scores = new Map<string, number>();
  for (const f of frames) {
    if (!f.active) continue;
    scores.set(f.channel, (scores.get(f.channel) ?? 0) + f.rms);
  }
  return scores;
}

/**
 * Decide which channel was dominant during a word's `[start, end]` window.
 *
 * - If no channel has any active VAD energy → `"unknown"`.
 * - If the top channel beats the runner-up by at least `dominanceRatio` → top channel.
 * - Else: top channel wins on absolute score; exact ties → `"unknown"`.
 */
export function attributeWord(
  word: StreamingWord,
  timeline: VadTimeline,
  params: LabelMapperParams,
): Channel {
  const scores = scoreChannels(timeline.framesInWindow(word.start, word.end));
  if (scores.size === 0) return "unknown";
  const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 1) return sorted[0][0];
  const [topName, topScore] = sorted[0];
  const [runnerName, runnerScore] = sorted[1];
  if (topScore >= params.dominanceRatio * runnerScore) return topName;
  if (topScore > runnerScore) return topName;
  if (runnerScore > topScore) return runnerName;
  return "unknown";
}

/**
 * Duration-weighted majority of word channels. `"unknown"` if there are no
 * words, every word resolved to `"unknown"`, or two channels tie exactly.
 */
export function rollUpTurnChannel(words: StreamingWord[]): Channel {
  const totals = new Map<string, number>();
  for (const w of words) {
    if (!w.channel || w.channel === "unknown") continue;
    const dur = Math.max(0, w.end - w.start);
    totals.set(w.channel, (totals.get(w.channel) ?? 0) + dur);
  }
  if (totals.size === 0) return "unknown";
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 1) return sorted[0][0];
  const [topName, topMs] = sorted[0];
  const [, runnerMs] = sorted[1];
  if (topMs === runnerMs) return "unknown";
  return topName;
}

/**
 * Mutate `turn` in place: write `turn.words[i].channel` for every word and set
 * `turn.channel` to the duration-weighted rollup.
 *
 * Returns `void` because the transcriber owns the `TurnEvent` ref and forwards
 * the same object to the customer listener — no need to allocate a copy.
 */
export function attributeTurn(
  turn: TurnEvent,
  timeline: VadTimeline,
  params: LabelMapperParams,
): void {
  for (const w of turn.words) {
    w.channel = attributeWord(w, timeline, params);
  }
  turn.channel = rollUpTurnChannel(turn.words);
}
