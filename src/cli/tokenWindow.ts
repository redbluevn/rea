import { estimateTokenCount } from "tokenx";

export interface TokenWindow {
  readonly text: string;
  readonly total: number;
  readonly start: number;
  readonly end: number;
  readonly truncated: boolean;
}

// Match tokenx 1.3.0's split boundaries without materializing a segment
// array. Only whitespace, punctuation and ASCII have simple fixed costs.
// Delegate language-specific and code-point counting to tokenx.
const punctuation = /[.,!?;(){}[\]<>:/\\|@#$%^&*+=`~_-]/.source;
const segments = new RegExp(
  `(\\s+)|(${punctuation}+)|[^\\s${punctuation.slice(1, -1)}]+`,
  "g",
);

const wordTokens = (word: string): number => {
  if (/^\p{ASCII}+$/u.test(word))
    return word.length <= 6 || /^\d+$/.test(word)
      ? 1
      : Math.ceil(word.length / 6);
  return estimateTokenCount(word);
};

const codePointSafeBoundary = (text: string, offset: number): number =>
  offset > 0 &&
  offset < text.length &&
  text.charCodeAt(offset - 1)! >= 0xd800 &&
  text.charCodeAt(offset - 1)! <= 0xdbff &&
  text.charCodeAt(offset)! >= 0xdc00 &&
  text.charCodeAt(offset)! <= 0xdfff
    ? offset - 1
    : offset;

const segmentBoundary = (
  segment: string,
  tokenOffset: number,
  tokenCount: number,
): number =>
  codePointSafeBoundary(
    segment,
    Math.floor((tokenOffset / tokenCount) * segment.length),
  );

/** Slice an approximate token range without overlapping pages or splitting a surrogate pair. */
export const sliceTextByTokenWindow = (
  text: string,
  offset: number,
  limit: number | undefined,
): TokenWindow => {
  const end = limit === undefined ? Infinity : offset + limit;
  let total = 0;
  let startChar = 0;
  let endChar = text.length;
  for (const match of text.matchAll(segments)) {
    if (match[1] !== undefined) continue;
    const segment = match[0];
    const count =
      match[2] === undefined
        ? wordTokens(segment)
        : segment.length <= 3
          ? 1
          : Math.ceil(segment.length / 2);
    const next = total + count;
    // A cut at a segment end leaves following whitespace on the next
    // page. The final page also owns all trailing whitespace.
    if (total < offset && offset <= next)
      startChar = match.index + segmentBoundary(segment, offset - total, count);
    if (total < end && end <= next)
      endChar = match.index + segmentBoundary(segment, end - total, count);
    total = next;
  }
  if (offset === 0 && end >= total)
    return { text, total, start: 0, end: total, truncated: false };

  const actualEnd = Math.min(end, total);
  return {
    text:
      offset >= actualEnd
        ? ""
        : text.slice(startChar, end >= total ? text.length : endChar),
    total,
    start: Math.min(offset, actualEnd),
    end: actualEnd,
    truncated: true,
  };
};

export const countTextTokens = (text: string): number =>
  sliceTextByTokenWindow(text, 0, undefined).total;
