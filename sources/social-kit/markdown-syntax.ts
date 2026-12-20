// The markdown syntax Noodle's and Slurp's post renderers read: block starts, word characters and link labels.

export function isMarkdownBlockStart(line: string) {
  return /^(?: {0,3}(?:#{1,6}\s+|>|`{3,}|~{3,}|(?:(?:\d+)[.)]|[-+*])\s+))/.test(line);
}

export function isMarkdownWordChar(ch: string): boolean {
  return /[\p{L}\p{N}]/u.test(ch);
}

export function readMarkdownLabel(text: string, start: number, image: boolean): { label: string; end: number } | null {
  const labelStart = start + (image ? 2 : 1);
  if (image ? !text.startsWith("![", start) : text[start] !== "[") return null;
  let labelEnd = labelStart;
  while (labelEnd < text.length && text[labelEnd] !== "]") labelEnd += 1;
  if (labelEnd >= text.length || text[labelEnd + 1] !== "(") return null;

  let destinationEnd = labelEnd + 2;
  let depth = 1;
  while (destinationEnd < text.length && depth > 0) {
    if (text[destinationEnd] === "\\") destinationEnd += 1;
    else if (text[destinationEnd] === "(") depth += 1;
    else if (text[destinationEnd] === ")") depth -= 1;
    destinationEnd += 1;
  }
  if (depth !== 0) return null;
  return { label: text.slice(labelStart, labelEnd), end: destinationEnd };
}
