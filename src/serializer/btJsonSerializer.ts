import type { BtNode, BtVars } from "../../shared/types";
import { COMPOSITE_SCHEMAS } from "../../shared/compositeSchema";
import { DEFAULT_ENUMS, enumIdFor, enumToJson, type BtEnumTables } from "../../shared/btEnums";
import { decodeValue, type JsonVal } from "../../shared/valueCodec";
import {
  jsonTypeName,
  lastSegment,
  resolveNodeType,
  type NodeRegistry,
} from "../../shared/nodeRegistry";

type JsonNode = { [k: string]: JsonVal };

export interface SerializeOptions {
  /** Lets new nodes be written with their short type name. */
  registry?: NodeRegistry;
  enums?: BtEnumTables;
  /** Line ending of the output. Defaults to "\n". */
  eol?: string;
}

interface Ctx {
  registry?: NodeRegistry;
  enums: BtEnumTables;
}

function decodeSetting(ctx: Ctx, kind: BtNode["kind"], key: string, text: string | string[]): JsonVal {
  const enumId = enumIdFor(kind, key);
  if (enumId && typeof text === "string") {
    const jsonName = enumToJson(ctx.enums[enumId], text);
    if (jsonName !== undefined) return jsonName;
  }
  return decodeValue(text);
}

/** The `type` to write: the file's own spelling while it still names this node's type. */
function typeNameFor(node: BtNode, ctx: Ctx): string {
  const written = node.typeName;
  switch (node.kind) {
    case "leaf":
    case "decorator": {
      const typePath = node.kind === "leaf" ? node.behaviorType : node.nodeType;
      if (written !== undefined) {
        if (written === typePath) return written;
        const resolved = ctx.registry && resolveNodeType(ctx.registry, written);
        if (resolved && "path" in resolved && resolved.path === typePath) return written;
      }
      return jsonTypeName(ctx.registry, typePath);
    }
    case "subtree":
      return written ?? "subtree";
    default:
      return written !== undefined && lastSegment(written) === node.kind ? written : node.kind;
  }
}

function addVars(out: JsonNode, ctx: Ctx, kind: BtNode["kind"], vars: BtVars | undefined): void {
  for (const [key, text] of Object.entries(vars ?? {})) {
    if (!(key in out)) out[key] = decodeSetting(ctx, kind, key, text);
  }
}

/** Puts the keys back in the order the file had them; new keys go before "children". */
function inFileOrder(natural: JsonNode, keyOrder: string[] | undefined): JsonNode {
  if (!keyOrder) return natural;
  const kept = keyOrder.filter((key) => key in natural);
  const added = Object.keys(natural).filter((key) => !keyOrder.includes(key));
  const childrenLast = kept[kept.length - 1] === "children";
  const order = childrenLast ? [...kept.slice(0, -1), ...added, "children"] : [...kept, ...added];
  const out: JsonNode = {};
  for (const key of order) out[key] = natural[key];
  return out;
}

function serializeNode(node: BtNode, ctx: Ctx): JsonNode {
  const out: JsonNode = { type: typeNameFor(node, ctx) };

  switch (node.kind) {
    case "selector":
    case "sequence":
    case "parallel":
    case "subplan": {
      const data = node as unknown as Record<string, unknown>;
      for (const prop of COMPOSITE_SCHEMAS[node.kind] ?? []) {
        const val = data[prop.key];
        if (val === undefined) continue;
        out[prop.jsonKey] =
          prop.type === "boolean"
            ? (val as boolean)
            : decodeSetting(ctx, node.kind, prop.jsonKey, val as string);
      }
      addVars(out, ctx, node.kind, node.extra);
      out["children"] = node.children.map((child) => serializeNode(child, ctx));
      break;
    }

    case "decorator":
      addVars(out, ctx, node.kind, node.vars);
      if (node.child) out["children"] = [serializeNode(node.child, ctx)];
      else if (node.keyOrder?.includes("children")) out["children"] = [];
      break;

    case "leaf":
      addVars(out, ctx, node.kind, node.vars);
      break;

    case "subtree":
      if (node.behaviorType !== "" || node.keyOrder?.includes("subtree")) {
        out["subtree"] = node.behaviorType;
      }
      addVars(out, ctx, node.kind, node.extra);
      break;
  }

  if (node.typeName === undefined && node.keyOrder && !node.keyOrder.includes("type")) {
    delete out["type"];
  }
  return inFileOrder(out, node.keyOrder);
}

/**
 * Formats a tree the way vgstation13's .bt.json files are written: two-space
 * indent, with a node that has nothing but its type kept on one line.
 */
export function formatBtJson(value: JsonVal, eol = "\n"): string {
  const isScalar = (v: JsonVal) => v === null || typeof v !== "object";

  const format = (v: JsonVal, indent: string): string => {
    if (isScalar(v)) return JSON.stringify(v);
    const inner = indent + "  ";
    if (Array.isArray(v)) {
      if (v.length === 0) return "[]";
      // A list of plain values, such as speech_lines, stays on its line.
      if (v.every(isScalar)) return `[${v.map((item) => JSON.stringify(item)).join(", ")}]`;
      return `[${eol}${v.map((item) => inner + format(item, inner)).join("," + eol)}${eol}${indent}]`;
    }
    const entries = Object.entries(v);
    if (entries.length === 0) return "{}";
    if (entries.length === 1 && isScalar(entries[0][1])) {
      return `{${JSON.stringify(entries[0][0])}: ${JSON.stringify(entries[0][1])}}`;
    }
    const lines = entries.map(([key, val]) => `${inner}${JSON.stringify(key)}: ${format(val, inner)}`);
    return `{${eol}${lines.join("," + eol)}${eol}${indent}}`;
  };

  return format(value, "") + eol;
}

/** The line ending a file uses, so a save does not rewrite every line. */
export function detectEol(text: string): string {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

/** Serialize a BtNode tree to the JSON object used in .bt.json files. */
export function serializeToJsonObject(node: BtNode, options: SerializeOptions = {}): JsonNode {
  return serializeNode(node, {
    registry: options.registry,
    enums: options.enums ?? DEFAULT_ENUMS,
  });
}

/** Serialize a BtNode tree to .bt.json text. */
export function serializeToJsonString(node: BtNode, options: SerializeOptions = {}): string {
  return formatBtJson(serializeToJsonObject(node, options), options.eol);
}
