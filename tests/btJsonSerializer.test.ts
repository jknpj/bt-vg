import { parseJsonFile } from "../src/parser/btJsonParser";
import {
  formatBtJson,
  serializeToJsonObject,
  serializeToJsonString,
} from "../src/serializer/btJsonSerializer";
import type { BtNode } from "../shared/types";
import {
  BT_ABORT_BOTH,
  BT_PARALLEL_FAILURE_ANY,
  BT_PARALLEL_SUCCESS_ALL,
} from "../shared/btConstants";
import type { NodeRegistry } from "../shared/nodeRegistry";
import type { JsonVal } from "../shared/valueCodec";

const registry: NodeRegistry = {
  types: {
    "/datum/bt_node/ai_behavior/attack": [],
    "/datum/bt_node/ai_behavior/attack/async": [],
    "/datum/bt_node/ai_behavior/flee/async": [],
    "/datum/bt_node/decorator/has_target": [],
  },
};

describe("serializeToJsonObject", () => {
  it("serializes selector/sequence with children", () => {
    const node: BtNode = { kind: "sequence", children: [{ kind: "selector", children: [] }] };
    expect(serializeToJsonObject(node)).toEqual({
      type: "sequence",
      children: [{ type: "selector", children: [] }],
    });
  });

  it("writes only the parallel settings that are set, as the format's strings", () => {
    const node: BtNode = {
      kind: "parallel",
      failurePolicy: BT_PARALLEL_FAILURE_ANY,
      successPolicy: BT_PARALLEL_SUCCESS_ALL,
      staggerSecondary: true,
      repeatSecondaryDelay: "10",
      children: [],
    };
    expect(serializeToJsonObject(node)).toEqual({
      type: "parallel",
      failure_policy: "any",
      success_policy: "all",
      repeat_secondary_delay: 10,
      stagger_secondary: true,
      children: [],
    });
  });

  it("writes a leaf with flat settings and JSON scalars", () => {
    const node: BtNode = {
      kind: "leaf",
      behaviorType: "/datum/bt_node/ai_behavior/attack",
      vars: { enabled: "TRUE", count: "3", name: "foo", list_val: ["a", "2"], text: '"3"' },
    };
    expect(serializeToJsonObject(node, { registry })).toEqual({
      type: "attack",
      enabled: true,
      count: 3,
      name: "foo",
      list_val: ["a", 2],
      text: "3",
    });
  });

  it("writes the full path when the short name is ambiguous", () => {
    const node: BtNode = {
      kind: "leaf",
      behaviorType: "/datum/bt_node/ai_behavior/attack/async",
      vars: {},
    };
    expect(serializeToJsonObject(node, { registry })).toEqual({
      type: "/datum/bt_node/ai_behavior/attack/async",
    });
  });

  it("writes a decorator's child as children: [one]", () => {
    const node: BtNode = {
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/has_target",
      vars: { observer_abort: BT_ABORT_BOTH },
      child: { kind: "leaf", behaviorType: "/datum/bt_node/ai_behavior/attack", vars: {} },
    };
    expect(serializeToJsonObject(node, { registry })).toEqual({
      type: "has_target",
      observer_abort: "both",
      children: [{ type: "attack" }],
    });
  });

  it("writes a subtree reference", () => {
    expect(serializeToJsonObject({ kind: "subtree", behaviorType: "combat" })).toEqual({
      type: "subtree",
      subtree: "combat",
    });
  });
});

describe("formatBtJson", () => {
  it("keeps a list of plain values on one line", () => {
    expect(formatBtJson({ type: "speak_line", speech_lines: ["a", "b"], speak_chance: 50 })).toBe(
      '{\n  "type": "speak_line",\n  "speech_lines": ["a", "b"],\n  "speak_chance": 50\n}\n',
    );
  });

  it("indents by two spaces and keeps a type-only node on one line", () => {
    const text = formatBtJson({
      type: "sequence",
      children: [{ type: "attack" }, { type: "wait", wait_time: 5 }],
    });
    expect(text).toBe(
      [
        "{",
        '  "type": "sequence",',
        '  "children": [',
        '    {"type": "attack"},',
        "    {",
        '      "type": "wait",',
        '      "wait_time": 5',
        "    }",
        "  ]",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("uses the line ending it is given", () => {
    expect(formatBtJson({ a: 1, b: [] }, "\r\n")).toBe('{\r\n  "a": 1,\r\n  "b": []\r\n}\r\n');
  });
});

describe("round trip", () => {
  it.each<JsonVal>([
    { type: "selector", children: [] },
    { children: [{ type: "x" }], type: "sequence", note: "keys out of the usual order" },
    { type: "parallel", finish_on_primary: false, failure_policy: "any", children: [] },
    { type: "parallel", repeat_secondary: 1, failure_policy: 0, made_up: [1, "a"], children: [] },
    { type: "gate", observer_abort: "self", invert: false, children: [{ type: "act", n: 1.5 }] },
    { type: "gate", observer_abort: "sideways", children: [] },
    { type: "act", text: "TRUE", number: "10", empty: "", spaced: " a ", list: "a, b", nothing: null },
    { type: "act", nested: { a: [1, 2, { b: "c" }] }, mixed: [1, "TRUE", true, null, [2]] },
    { type: "selector", children: [{ type: "subtree", subtree: "combat" }, { subtree: "bare" }] },
    { type: "/datum/bt_node/composite/selector", children: [{ type: "/datum/x/act" }] },
  ])("reproduces %j", (tree) => {
    const { root } = parseJsonFile(JSON.stringify(tree));
    const saved = serializeToJsonString(root);
    expect(JSON.stringify(JSON.parse(saved))).toBe(JSON.stringify(tree));
    expect(saved).toBe(formatBtJson(tree));
  });
});
