import { parseJsonFile } from "../src/parser/btJsonParser";
import {
  BT_ABORT_LOWER_PRIORITY,
  BT_PARALLEL_FAILURE_ANY,
  BT_PARALLEL_SUCCESS_ALL,
  BT_SUBPLAN_LOOP_ON_SUCCESS,
  BT_SUBPLAN_LOOP_ON_FAILURE,
} from "../shared/btConstants";
import type { NodeRegistry } from "../shared/nodeRegistry";

const registry: NodeRegistry = {
  types: {
    "/datum/bt_node": [],
    "/datum/bt_node/composite/selector": [],
    "/datum/bt_node/composite/sequence": [],
    "/datum/bt_node/composite/parallel": ["failure_policy", "success_policy"],
    "/datum/bt_node/composite/subplan": ["failure_policy", "success_policy", "loop_delay"],
    "/datum/bt_node/decorator": ["observer_abort", "invert"],
    "/datum/bt_node/decorator/has_target": ["observer_abort", "invert", "key"],
    "/datum/bt_node/ai_behavior/attack": ["damage"],
    "/datum/bt_node/ai_behavior/attack/async": ["damage"],
    "/datum/bt_node/ai_behavior/flee/async": [],
  },
};

const parse = (node: object, withRegistry = true) =>
  parseJsonFile(JSON.stringify(node), withRegistry ? { registry } : {});

describe("parseJsonFile", () => {
  it("parses a selector with children", () => {
    const { root } = parse({ type: "selector", children: [{ type: "attack" }] });
    expect(root).toMatchObject({
      kind: "selector",
      children: [{ kind: "leaf", behaviorType: "/datum/bt_node/ai_behavior/attack" }],
    });
  });

  it("parses a sequence with no children as empty array", () => {
    const { root } = parse({ type: "sequence" });
    expect(root).toMatchObject({ kind: "sequence", children: [] });
  });

  it("parses parallel settings and leaves absent ones unset", () => {
    const { root } = parse({
      type: "parallel",
      failure_policy: "any",
      success_policy: "all",
      repeat_secondary: true,
      children: [],
    });
    expect(root).toMatchObject({
      kind: "parallel",
      failurePolicy: BT_PARALLEL_FAILURE_ANY,
      successPolicy: BT_PARALLEL_SUCCESS_ALL,
      repeatSecondary: true,
    });
    expect(root).not.toHaveProperty("finishOnPrimary");
    expect(root).not.toHaveProperty("repeatSecondaryDelay");
  });

  it("parses subplan settings", () => {
    const { root } = parse({
      type: "subplan",
      success_policy: "loop_on_success",
      failure_policy: "loop_on_failure",
      loop_delay: 5,
      children: [],
    });
    expect(root).toMatchObject({
      kind: "subplan",
      successPolicy: BT_SUBPLAN_LOOP_ON_SUCCESS,
      failurePolicy: BT_SUBPLAN_LOOP_ON_FAILURE,
      loopDelay: "5",
    });
  });

  it("parses a decorator: flat settings and children: [one]", () => {
    const { root } = parse({
      type: "has_target",
      key: "target",
      invert: true,
      observer_abort: "lower_priority",
      children: [{ type: "attack", damage: 3 }],
    });
    expect(root).toMatchObject({
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/has_target",
      vars: { key: "target", invert: "TRUE", observer_abort: BT_ABORT_LOWER_PRIORITY },
      child: { kind: "leaf", vars: { damage: "3" } },
    });
  });

  it("accepts a full type path and remembers how the type was written", () => {
    const { root } = parse({ type: "/datum/bt_node/ai_behavior/attack" });
    expect(root).toMatchObject({
      kind: "leaf",
      behaviorType: "/datum/bt_node/ai_behavior/attack",
      typeName: "/datum/bt_node/ai_behavior/attack",
    });
  });

  it("reports an ambiguous short name", () => {
    const { problems } = parse({ type: "async" });
    expect(problems).toEqual(['root: node name "async" is ambiguous; use the full type path']);
  });

  it("parses a subtree reference, whatever its type says", () => {
    expect(parse({ type: "subtree", subtree: "combat" }).root).toMatchObject({
      kind: "subtree",
      behaviorType: "combat",
    });
    expect(parse({ type: "selector", subtree: "combat" }).root).toMatchObject({
      kind: "subtree",
      behaviorType: "combat",
      typeName: "selector",
    });
  });

  it("keeps settings in file order, lists and nested values included", () => {
    const { root } = parse(
      { type: "speak", lines: ["a", "b"], chance: 50, config: { deep: [1, { x: null }] } },
      false,
    );
    expect(root).toMatchObject({
      kind: "leaf",
      behaviorType: "speak",
      vars: { lines: ["a", "b"], chance: "50", config: '{"deep":[1,{"x":null}]}' },
      keyOrder: ["type", "lines", "chance", "config"],
    });
  });

  it("without the DM sources, places an unknown type by its shape", () => {
    expect(parse({ type: "anything" }, false).root.kind).toBe("leaf");
    expect(parse({ type: "anything", children: [{ type: "x" }] }, false).root.kind).toBe("decorator");
    expect(parse({ type: "/datum/bt_node/composite/parallel", children: [] }, false).root.kind).toBe(
      "parallel",
    );
  });

  it("reads a file that starts with a BOM", () => {
    expect(parseJsonFile('\uFEFF{"type": "attack"}', { registry }).root.kind).toBe("leaf");
  });
});
