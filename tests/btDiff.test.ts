import { parseJsonFile } from "../src/parser/btJsonParser";
import { diffTree, type DiffNode } from "../src/diff/diff";
import { diffBtJsonTexts, subtreeNames, TreeTooLargeError } from "../src/diff/pipeline";
import { MAX_MERMAID_CHARS, mermaidText, renderDiffMermaid } from "../src/diff/mermaid";
import { readTree } from "./vgFixtures";

type Json = Record<string, unknown> & { children?: Json[] };

/** A copy of a fixture tree with a change applied, as file text. */
function changed(name: string, change: (root: Json) => void): string {
  const root = JSON.parse(readTree(name)) as Json;
  change(root);
  return JSON.stringify(root, null, 2);
}

function statuses(d: DiffNode): string[] {
  return [d.status, ...d.children.flatMap(statuses)];
}

describe.each(["combat", "guard", "chatter"])("diff of %s.bt.json", (name) => {
  const text = readTree(name);

  it("finds nothing changed against itself", () => {
    const diff = diffBtJsonTexts(text, text);
    expect(diff.counts).toEqual({ added: 0, removed: 0, changed: 0 });
    expect(diff.svg.startsWith("<svg")).toBe(true);
    expect(diff.mermaid).not.toMatch(/:::/);
  });

  it("ignores formatting and key order", () => {
    const reformatted = JSON.stringify(JSON.parse(text));
    expect(diffBtJsonTexts(text, reformatted).counts).toEqual({ added: 0, removed: 0, changed: 0 });
  });

  it("marks every node of a new or deleted file", () => {
    const total = statuses(diffTree(null, parseJsonFile(text).root)).length;
    expect(diffBtJsonTexts(null, text).counts).toEqual({ added: total, removed: 0, changed: 0 });
    expect(diffBtJsonTexts(text, null).counts).toEqual({ added: 0, removed: total, changed: 0 });
  });
});

describe("synthetic changes", () => {
  it("shows a changed setting with its old and new value", () => {
    const after = changed("guard", (root) => {
      root.children![0].threshold = 0.25;
    });
    const diff = diffBtJsonTexts(readTree("guard"), after);
    expect(diff.counts).toEqual({ added: 0, removed: 0, changed: 1 });
    expect(diff.mermaid).toContain("threshold: 0.5 #8594; 0.25");
    expect(diff.mermaid).toMatch(/pawn_health_below.*:::changed/);
    expect(diff.svg).toContain(">0.25<");
  });

  it("shows a change inside a list setting", () => {
    const after = changed("chatter", (root) => {
      root.speech_lines = ["Squeak!", "Chirp"];
    });
    const diff = diffBtJsonTexts(readTree("chatter"), after);
    expect(diff.counts.changed).toBe(1);
    expect(diff.mermaid).toContain("speech_lines: Squeak!, Squeak? #8594; Squeak!, Chirp");
  });

  it("tells a list of two items from one item with a comma in it", () => {
    const one = changed("chatter", (root) => {
      root.speech_lines = ["a,b"];
    });
    const two = changed("chatter", (root) => {
      root.speech_lines = ["a", "b"];
    });
    expect(diffBtJsonTexts(one, two).counts.changed).toBe(1);
  });

  it("shows added and removed nodes, and leaves a moved node alone", () => {
    const after = changed("guard", (root) => {
      const [flee, combat] = root.children!;
      root.children = [combat, flee, { type: "speak_line", speech_lines: ["Halt!"] }];
    });
    expect(diffBtJsonTexts(readTree("guard"), after).counts).toEqual({ added: 1, removed: 0, changed: 0 });

    const fewer = changed("guard", (root) => {
      root.children!.shift();
    });
    // The decorator and the behavior under it.
    expect(diffBtJsonTexts(readTree("guard"), fewer).counts).toEqual({ added: 0, removed: 2, changed: 0 });
  });

  it("shows a subtree pointed at another tree", () => {
    const after = changed("guard", (root) => {
      root.children![1].subtree = "chatter";
    });
    const diff = diffBtJsonTexts(readTree("guard"), after);
    expect(diff.counts).toEqual({ added: 1, removed: 1, changed: 0 });
    expect(diff.mermaid).toContain("tree: combat");
    expect(diff.mermaid).toContain("tree: chatter");
  });

  it("shows a changed parallel setting, including ones outside the schema", () => {
    const hasParallel = (node: Json): Json | undefined =>
      node.type === "parallel" ? node : (node.children ?? []).map(hasParallel).find(Boolean);
    const after = changed("combat", (root) => {
      const parallel = hasParallel(root)!;
      parallel.stagger_secondary = !parallel.stagger_secondary;
      parallel.made_up_setting = 3;
    });
    const diff = diffTree(parseJsonFile(readTree("combat")).root, parseJsonFile(after).root);
    const parallel = [diff, ...diff.children].find((d) => d.node.kind === "parallel")!;
    expect(parallel.status).toBe("changed");
    expect(parallel.changedFields).toEqual(["staggerSecondary", "extra"]);
  });

  it("lists the trees a tree pulls in", () => {
    expect(subtreeNames(parseJsonFile(readTree("guard")).root)).toEqual(["combat"]);
    expect(subtreeNames(parseJsonFile(readTree("chatter")).root)).toEqual([]);
  });
});

describe("mermaid output", () => {
  it("keeps text from the file inside its label", () => {
    const hostile = 'a"]\n```\n<script>`x` #1 & \\';
    const safe = mermaidText(hostile);
    expect(safe).not.toMatch(/["`<>\n\\&]/);
    expect(safe.replace(/#\d+;/g, "")).not.toContain("#");

    const after = changed("chatter", (root) => {
      root.speech_lines = [hostile];
      root.type = 'speak"]:::added\n```';
    });
    const mermaid = renderDiffMermaid(diffTree(null, parseJsonFile(after).root));
    expect(mermaid).not.toContain("`");
    expect(mermaid.split("\n")).toHaveLength(1 + 1 + 3);
  });

  it("shortens a long value", () => {
    expect(mermaidText("x".repeat(500)).length).toBeLessThanOrEqual(60);
  });

  it("is left out when GitHub could not draw it, and big trees are refused", () => {
    const leaves = (n: number) =>
      JSON.stringify({
        type: "selector",
        children: Array.from({ length: n }, (_, i) => ({ type: "wait", note: `${i} ${"y".repeat(80)}` })),
      });
    const big = diffBtJsonTexts(null, leaves(450));
    expect(big.mermaid).toBeUndefined();
    expect(big.svg.length).toBeGreaterThan(MAX_MERMAID_CHARS);
    expect(() => diffBtJsonTexts(null, leaves(600))).toThrow(TreeTooLargeError);
  });
});
