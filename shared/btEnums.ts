// The .bt.json format spells enum settings as short strings ("self",
// "child_one"); the DM code and the editor use the BT_* define names. These
// tables mirror the ones in vgstation13's tools/behavior_tree/bt_compiler.py.

import type { BtNode } from "./types";

/** enum id -> JSON string -> DM define name. */
export type BtEnumTables = Record<string, Record<string, string>>;

export const DEFAULT_ENUMS: BtEnumTables = {
  ABORT_MODES: {
    none: "BT_ABORT_NONE",
    self: "BT_ABORT_SELF",
    lower_priority: "BT_ABORT_LOWER_PRIORITY",
    both: "BT_ABORT_BOTH",
  },
  PARALLEL_SUCCESS: {
    child_one: "BT_PARALLEL_SUCCESS_CHILD_ONE",
    all: "BT_PARALLEL_SUCCESS_ALL",
  },
  PARALLEL_FAILURE: {
    child_one: "BT_PARALLEL_FAILURE_CHILD_ONE",
    any: "BT_PARALLEL_FAILURE_ANY",
  },
  SUBPLAN_SUCCESS: {
    succeed_on_success: "BT_SUBPLAN_SUCCEED_ON_SUCCESS",
    loop_on_success: "BT_SUBPLAN_LOOP_ON_SUCCESS",
  },
  SUBPLAN_FAILURE: {
    fail_on_failure: "BT_SUBPLAN_FAIL_ON_FAILURE",
    loop_on_failure: "BT_SUBPLAN_LOOP_ON_FAILURE",
  },
};

const DEFINE_PREFIX: Record<string, string> = {
  ABORT_MODES: "BT_ABORT_",
  PARALLEL_SUCCESS: "BT_PARALLEL_SUCCESS_",
  PARALLEL_FAILURE: "BT_PARALLEL_FAILURE_",
  SUBPLAN_SUCCESS: "BT_SUBPLAN_",
  SUBPLAN_FAILURE: "BT_SUBPLAN_",
};

/**
 * Reads the enum tables out of bt_compiler.py, so a value added to the
 * compiler is accepted without a new release of the editor. Tables the text
 * does not define keep their built-in values.
 */
export function enumsFromCompilerSource(pythonText: string): BtEnumTables {
  const tables: BtEnumTables = { ...DEFAULT_ENUMS };
  for (const id of Object.keys(DEFAULT_ENUMS)) {
    const match = new RegExp(`^${id}\\s*=\\s*(\\{[^}]*\\})`, "m").exec(pythonText);
    if (!match) continue;
    try {
      const names = Object.keys(JSON.parse(match[1]) as Record<string, unknown>);
      tables[id] = Object.fromEntries(
        names.map((name) => [name, DEFAULT_ENUMS[id][name] ?? DEFINE_PREFIX[id] + name.toUpperCase()]),
      );
    } catch {
      // Not a plain dict literal any more; the built-in table stands.
    }
  }
  return tables;
}

/** Which enum table, if any, a setting of this node kind uses. Same rule as the compiler. */
export function enumIdFor(kind: BtNode["kind"], jsonKey: string): string | undefined {
  if (jsonKey === "observer_abort") return "ABORT_MODES";
  if (jsonKey === "success_policy") {
    if (kind === "parallel") return "PARALLEL_SUCCESS";
    if (kind === "subplan") return "SUBPLAN_SUCCESS";
  }
  if (jsonKey === "failure_policy") {
    if (kind === "parallel") return "PARALLEL_FAILURE";
    if (kind === "subplan") return "SUBPLAN_FAILURE";
  }
  return undefined;
}

/** JSON string -> define name, or undefined when the table has no such value. */
export function enumToDefine(table: Record<string, string>, jsonValue: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(table, jsonValue) ? table[jsonValue] : undefined;
}

/** Define name -> JSON string, or undefined when the table has no such define. */
export function enumToJson(table: Record<string, string>, define: string): string | undefined {
  return Object.keys(table).find((name) => table[name] === define);
}
