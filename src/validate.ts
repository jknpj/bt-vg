// Checks a tree the way vgstation13's `bt_compiler.py --strict` does, so a
// problem shows up in the editor instead of in CI.

import type { BtNode } from "../shared/types";
import { COMPOSITE_SCHEMAS } from "../shared/compositeSchema";
import { DEFAULT_ENUMS, enumIdFor, enumToJson, type BtEnumTables } from "../shared/btEnums";
import { decodeValue } from "../shared/valueCodec";
import {
  NODE_ROOT,
  lastSegment,
  nodeCategory,
  resolveNodeType,
  type NodeRegistry,
} from "../shared/nodeRegistry";

export interface ValidateOptions {
  /** Without it, node types and settings are not checked. */
  registry?: NodeRegistry;
  enums?: BtEnumTables;
  /** Returns what is wrong with a referenced tree, if anything. */
  checkSubtree?: (name: string) => string | undefined;
}

/** The settings a node would write, as [JSON key, editor text]. */
function settingsOf(node: BtNode): Array<[string, string | string[]]> {
  switch (node.kind) {
    case "leaf":
    case "decorator":
      return Object.entries(node.vars);
    case "subtree":
      return Object.entries(node.extra ?? {});
    default: {
      const data = node as unknown as Record<string, unknown>;
      const typed = (COMPOSITE_SCHEMAS[node.kind] ?? [])
        .filter((prop) => data[prop.key] !== undefined)
        .map((prop): [string, string] => [prop.jsonKey, String(data[prop.key])]);
      return [...typed, ...Object.entries(node.extra ?? {})];
    }
  }
}

/** The DM type a node stands for, or a description of why it has none. */
function typeOf(node: BtNode, registry: NodeRegistry): { path: string } | { error: string } {
  if (node.kind === "subtree") return { path: NODE_ROOT + "/subtree" };
  if (node.kind !== "leaf" && node.kind !== "decorator") {
    return { path: `${NODE_ROOT}/composite/${node.kind}` };
  }
  const name = node.kind === "leaf" ? node.behaviorType : node.nodeType;
  const resolved = resolveNodeType(registry, name);
  if ("error" in resolved) return resolved;
  const wanted = node.kind === "leaf" ? "behavior" : "decorator";
  if (nodeCategory(resolved.path) !== wanted) {
    return { error: `"${name}" is not a ${wanted} a tree can use here` };
  }
  return resolved;
}

export function validateTree(root: BtNode, options: ValidateOptions = {}): string[] {
  const enums = options.enums ?? DEFAULT_ENUMS;
  const problems: string[] = [];

  const visit = (node: BtNode, where: string): void => {
    const settings = settingsOf(node);

    // A subtree node that only sets vars (no "subtree" key) is an ordinary
    // /datum/bt_node/subtree and is checked like any other node below.
    const isReference =
      node.kind === "subtree" &&
      (node.behaviorType !== "" || node.keyOrder?.includes("subtree") || settings.length === 0);
    if (node.kind === "subtree" && isReference) {
      if (node.behaviorType === "") {
        problems.push(`${where}: subtree reference needs the name of a tree`);
      } else {
        const problem = options.checkSubtree?.(node.behaviorType);
        if (problem) problems.push(`${where}: ${problem}`);
      }
      for (const [key] of settings) {
        problems.push(
          `${where}: subtree "${node.behaviorType}" ignores "${key}" (override slots are not supported)`,
        );
      }
      return;
    }

    if (options.registry) {
      const type = typeOf(node, options.registry);
      if ("error" in type) {
        problems.push(`${where}: ${type.error}`);
      } else {
        const declared = options.registry.types[type.path];
        for (const [key] of settings) {
          if (declared && !declared.includes(key)) {
            problems.push(`${where}: unknown setting "${key}" on ${lastSegment(type.path)}`);
          }
        }
      }
    }

    for (const [key, text] of settings) {
      const enumId = enumIdFor(node.kind, key);
      if (!enumId || typeof text !== "string") continue;
      const table = enums[enumId];
      if (enumToJson(table, text) !== undefined) continue;
      const value = decodeValue(text);
      // The compiler passes non-strings through untouched (a raw define value).
      if (typeof value !== "string") continue;
      problems.push(
        `${where}: unknown ${key} value "${value}" (expected one of ${Object.keys(table).sort().join(", ")})`,
      );
    }

    switch (node.kind) {
      case "leaf":
      case "subtree":
        break;
      case "decorator":
        if (node.child) visit(node.child, `${where} > children[0]`);
        else problems.push(`${where}: a decorator wraps exactly one child (got 0)`);
        break;
      default:
        if (node.children.length === 0) {
          problems.push(`${where}: a ${node.kind} needs at least one child`);
        }
        node.children.forEach((child, i) => visit(child, `${where} > children[${i}]`));
    }
  };

  visit(root, "root");
  return problems;
}

/**
 * What is wrong with a subtree reference: a missing file, unreadable JSON, or
 * a tree that ends up including itself. `read` returns the text of
 * `<name>.bt.json`, or null when there is no such file.
 */
export function subtreeProblem(
  name: string,
  read: (name: string) => string | null,
  stack: string[] = [],
): string | undefined {
  if (stack.includes(name)) return `subtree cycle: ${[...stack, name].join(" -> ")}`;
  const text = read(name);
  if (text === null) return `subtree "${name}" not found (no ${name}.bt.json next to this file)`;

  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return `subtree "${name}" is not valid JSON`;
  }

  const references: string[] = [];
  const collect = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    const obj = value as Record<string, unknown>;
    if (typeof obj["subtree"] === "string") references.push(obj["subtree"]);
    else if (Array.isArray(obj["children"])) obj["children"].forEach(collect);
  };
  collect(json);

  for (const reference of references) {
    const problem = subtreeProblem(reference, read, [...stack, name]);
    if (problem) return problem;
  }
  return undefined;
}
