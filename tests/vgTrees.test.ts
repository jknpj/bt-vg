import * as fs from "fs";
import * as path from "path";
import { parseJsonFile } from "../src/parser/btJsonParser";
import { detectEol, serializeToJsonString } from "../src/serializer/btJsonSerializer";
import { subtreeProblem, validateTree } from "../src/validate";
import type { BtNode } from "../shared/types";
import type { NodeRegistry } from "../shared/nodeRegistry";
import { BT_PARALLEL_FAILURE_CHILD_ONE, BT_ABORT_SELF } from "../shared/btConstants";
import { TREES_DIR, readTree, vgRegistry } from "./vgFixtures";

let registry: NodeRegistry;
beforeAll(async () => {
  registry = await vgRegistry();
});

const readSibling = (name: string): string | null => {
  const file = path.join(TREES_DIR, `${name}.bt.json`);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
};

function problemsOf(text: string): string[] {
  const { root } = parseJsonFile(text, { registry });
  return validateTree(root, { registry, checkSubtree: (name) => subtreeProblem(name, readSibling) });
}

function roundTrip(text: string): string {
  const { root } = parseJsonFile(text, { registry });
  return serializeToJsonString(root, { registry, eol: detectEol(text) });
}

describe.each(["combat", "guard", "chatter"])("vgstation13 %s.bt.json", (name) => {
  const text = readTree(name);

  it("opens without problems", () => {
    expect(parseJsonFile(text, { registry }).problems).toEqual([]);
    expect(problemsOf(text)).toEqual([]);
  });

  it("saves back byte for byte", () => {
    expect(roundTrip(text)).toBe(text);
  });

  it("saves back byte for byte from a CRLF checkout", () => {
    const crlf = text.replace(/\n/g, "\r\n");
    expect(roundTrip(crlf)).toBe(crlf);
  });

  it("opens without the DM sources too", () => {
    const { root, problems } = parseJsonFile(text);
    expect(problems).toEqual([]);
    expect(serializeToJsonString(root)).toBe(text);
  });
});

describe("combat.bt.json", () => {
  it("keeps the vgstation13 parallel settings", () => {
    const { root } = parseJsonFile(readTree("combat"), { registry });
    expect(root).toMatchObject({
      kind: "parallel",
      failurePolicy: BT_PARALLEL_FAILURE_CHILD_ONE,
      repeatSecondary: true,
      repeatSecondaryDelay: "10",
      staggerSecondary: true,
      objectSearchRate: true,
      finishOnPrimary: true,
    });
    const saved = JSON.parse(roundTrip(readTree("combat")));
    expect(saved).toMatchObject({
      failure_policy: "child_one",
      repeat_secondary_delay: 10,
      stagger_secondary: true,
      object_search_rate: true,
    });
  });

  it("reads node types as DM paths and writes the short names back", () => {
    const { root } = parseJsonFile(readTree("combat"), { registry });
    if (root.kind !== "parallel") throw new Error("unreachable");
    const finder = root.children[1];
    expect(finder).toMatchObject({
      kind: "leaf",
      behaviorType: "/datum/bt_node/ai_behavior/acquire_target",
      vars: { target_source_type: "/datum/target_source/enemies", search_interval: "10" },
    });
  });
});

describe("guard.bt.json", () => {
  it("reads the decorator with its one child and its observer_abort", () => {
    const { root } = parseJsonFile(readTree("guard"), { registry });
    if (root.kind !== "selector") throw new Error("unreachable");
    expect(root.children[0]).toMatchObject({
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/pawn_health_below",
      vars: { threshold: "0.5", observer_abort: BT_ABORT_SELF },
      child: { kind: "leaf", vars: { flee_distance: "6", hold_while_target_alive: "TRUE" } },
    });
  });

  it("reads the subtree reference by file name", () => {
    const { root } = parseJsonFile(readTree("guard"), { registry });
    if (root.kind !== "selector") throw new Error("unreachable");
    expect(root.children[1]).toMatchObject({ kind: "subtree", behaviorType: "combat" });
  });
});

describe("problems", () => {
  const tree = (node: object) => JSON.stringify({ type: "selector", children: [node] });

  it("reports an unknown node type and still shows the tree", () => {
    const text = tree({ type: "atack_target" });
    const { root, problems } = parseJsonFile(text, { registry });
    expect(problems).toEqual(['root > children[0]: unknown node type "atack_target"']);
    expect(problemsOf(text)).toEqual(['root > children[0]: unknown node type "atack_target"']);
    expect(root).toMatchObject({ children: [{ kind: "leaf", behaviorType: "atack_target" }] });
  });

  it("reports an unknown setting", () => {
    expect(problemsOf(tree({ type: "flee_target", flee_distanse: 6 }))).toEqual([
      'root > children[0]: unknown setting "flee_distanse" on flee_target',
    ]);
  });

  it("accepts a setting inherited from a parent type", () => {
    expect(problemsOf(tree({ type: "valid_target", key: "target", invert: true, children: [{ type: "idle" }] }))).toEqual([]);
  });

  it("reports an unknown setting on a parallel", () => {
    const text = JSON.stringify({ type: "parallel", stagger: true, children: [{ type: "idle" }] });
    expect(problemsOf(text)).toEqual(['root: unknown setting "stagger" on parallel']);
  });

  it("reports an unknown enum value with the accepted ones", () => {
    const text = tree({ type: "valid_target", observer_abort: "selff", children: [{ type: "idle" }] });
    expect(problemsOf(text)).toEqual([
      'root > children[0]: unknown observer_abort value "selff" (expected one of both, lower_priority, none, self)',
    ]);
  });

  it("reports a decorator without a child and a composite without children", () => {
    expect(problemsOf(tree({ type: "valid_target", children: [] }))).toEqual([
      "root > children[0]: a decorator wraps exactly one child (got 0)",
    ]);
    expect(problemsOf(JSON.stringify({ type: "sequence", children: [] }))).toEqual([
      "root: a sequence needs at least one child",
    ]);
  });

  it("reports a missing subtree file and extra keys on a reference", () => {
    expect(problemsOf(tree({ type: "subtree", subtree: "nope", override_id: "x" }))).toEqual([
      'root > children[0]: subtree "nope" not found (no nope.bt.json next to this file)',
      'root > children[0]: subtree "nope" ignores "override_id" (override slots are not supported)',
    ]);
  });

  it("reports a subtree cycle", () => {
    const files: Record<string, string> = {
      a: tree({ type: "subtree", subtree: "b" }),
      b: tree({ type: "subtree", subtree: "a" }),
    };
    expect(subtreeProblem("b", (name) => files[name] ?? null)).toBe("subtree cycle: b -> a -> b");
  });

  it.each([
    ["{", "invalid JSON"],
    [JSON.stringify({ children: [] }), 'every node needs a non-empty string "type"'],
    [tree({ type: "idle", children: [] }), 'behavior "idle" cannot have children'],
    [tree({ type: "valid_target", children: [{ type: "idle" }, { type: "idle" }] }), "a decorator wraps exactly one"],
    [JSON.stringify({ type: "selector", children: {} }), '"children" must be a list'],
  ])("refuses a file it cannot show: %s", (text, message) => {
    expect(() => parseJsonFile(text, { registry })).toThrow(message);
  });
});

describe("saving an edited tree", () => {
  const edit = (text: string, change: (root: BtNode) => BtNode): string => {
    const { root } = parseJsonFile(text, { registry });
    return serializeToJsonString(change(root), { registry });
  };

  it("is stable: a second save changes nothing", () => {
    const once = edit(readTree("combat"), (root) => {
      if (root.kind !== "parallel") throw new Error("unreachable");
      return { ...root, staggerSecondary: false, children: [...root.children].reverse() };
    });
    expect(once).not.toBe(readTree("combat"));
    expect(roundTrip(once)).toBe(once);
  });

  it("writes a node created in the editor with its short type name", () => {
    const saved = edit(readTree("guard"), (root) => {
      if (root.kind !== "selector") throw new Error("unreachable");
      const added: BtNode = {
        kind: "leaf",
        behaviorType: "/datum/bt_node/ai_behavior/wait",
        vars: { wait_time: "20" },
      };
      return { ...root, children: [...root.children, added] };
    });
    expect(JSON.parse(saved).children[2]).toEqual({ type: "wait", wait_time: 20 });
    expect(problemsOf(saved)).toEqual([]);
  });

  it("puts a new setting before children and leaves the other keys in place", () => {
    const saved = edit(readTree("guard"), (root) => {
      if (root.kind !== "selector") throw new Error("unreachable");
      const gate = root.children[0];
      if (gate.kind !== "decorator") throw new Error("unreachable");
      return { ...root, children: [{ ...gate, vars: { ...gate.vars, invert: "TRUE" } }, root.children[1]] };
    });
    expect(Object.keys(JSON.parse(saved).children[0])).toEqual([
      "type",
      "threshold",
      "observer_abort",
      "invert",
      "children",
    ]);
  });
});
