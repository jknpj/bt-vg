import { changedSpan } from "../src/textEdit";

function apply(before: string, after: string): string {
  const span = changedSpan(before, after);
  return before.slice(0, span.start) + span.text + before.slice(span.end);
}

describe("changedSpan", () => {
  it("replaces only what differs", () => {
    const before = '{\r\n  "flee_distance": 6,\r\n  "hold": true\r\n}\r\n';
    const after = '{\r\n  "flee_distance": 7,\r\n  "hold": true\r\n}\r\n';
    expect(changedSpan(before, after)).toEqual({ start: 22, end: 23, text: "7" });
  });

  it("turns one text into the other for insertions, deletions and repeats", () => {
    const cases: Array<[string, string]> = [
      ["", "abc"],
      ["abc", ""],
      ["abc", "abc"],
      ["aaa", "aaaa"],
      ["aaaa", "aa"],
      ["a\r\nb", "a\r\n\r\nb"],
      ['[\n  "x"\n]', '[\n  "x",\n  "x"\n]'],
    ];
    for (const [before, after] of cases) expect(apply(before, after)).toBe(after);
  });

  it("is empty when nothing changed", () => {
    expect(changedSpan("same", "same")).toEqual({ start: 4, end: 4, text: "" });
  });
});
