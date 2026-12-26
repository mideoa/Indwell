import { type Line, shrink } from './outline';

const maxGone = 10;

/** Says what is different between two readings of the screen, or repeats all of it if that is most. */
export function describeChanges(before: Line[], after: Line[], maxTokens: number): string {
  const old = counted(before);
  const isNew = after.map(({ text }) => !take(old, text));
  if (isNew.every((added) => !added) && before.length === after.length) {
    return isSameOrder(before, after) ? 'Nothing on screen changed.' : full(after, maxTokens);
  }

  // Each new line is shown under the lines it is inside, so it is clear where it is.
  const shown: Line[] = [];
  const parents: Array<{ line: Line; depth: number; shown: boolean }> = [];
  after.forEach((line, index) => {
    const depth = line.text.search(/\S/);
    while ((parents.at(-1)?.depth ?? -1) >= depth) parents.pop();
    const entry = { line, depth, shown: false };
    if (isNew[index]) {
      for (const parent of parents) {
        if (!parent.shown) shown.push(parent.line);
        parent.shown = true;
      }
      shown.push(line);
      entry.shown = true;
    }
    parents.push(entry);
  });
  if (lengthOf(shown) > lengthOf(after) / 2) return full(after, maxTokens);

  // A line whose refs are all still there has only changed, and its new version is shown already.
  const refs = new Set(after.flatMap(({ text }) => refsIn(text)));
  const gone = before
    .filter(({ text }) => take(old, text))
    .filter(({ text }) => refsIn(text).length === 0 || !refsIn(text).every((ref) => refs.has(ref)))
    .map(({ text }) => text.trim());
  const parts: string[] = [];
  if (shown.length > 0) parts.push('New or changed:', shrink(shown, maxTokens));
  if (gone.length > 0) {
    parts.push('Gone:', ...gone.slice(0, maxGone));
    if (gone.length > maxGone) parts.push(`(and ${gone.length - maxGone} more)`);
  }
  return parts.length > 0 ? parts.join('\n') : full(after, maxTokens);
}

export function refsIn(text: string): string[] {
  return [...text.matchAll(/\[(e\d+)\]/g)].map((match) => match[1] as string);
}

function full(lines: Line[], maxTokens: number): string {
  return `The screen now:\n${shrink(lines, maxTokens)}`;
}

function lengthOf(lines: Line[]): number {
  return lines.reduce((sum, line) => sum + line.text.length + 1, 0);
}

function counted(lines: Line[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { text } of lines) counts.set(text, (counts.get(text) ?? 0) + 1);
  return counts;
}

function take(counts: Map<string, number>, text: string): boolean {
  const count = counts.get(text) ?? 0;
  if (count > 0) counts.set(text, count - 1);
  return count > 0;
}

function isSameOrder(before: Line[], after: Line[]): boolean {
  return after.every((line, index) => line.text === before[index]?.text);
}
