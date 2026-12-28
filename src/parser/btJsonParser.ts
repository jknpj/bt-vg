import type { BtNode, BtVars } from "../../shared/types";
import { COMPOSITE_SCHEMAS } from "../../shared/compositeSchema";
import { DEFAULT_ENUMS, enumIdFor, enumToDefine, type BtEnumTables } from "../../shared/btEnums";
import { encodeValue, type JsonVal } from "../../shared/valueCodec";
import {
  lastSegment,
  nodeCategory,
  resolveNodeType,
  type NodeRegistry,
} from "../../shared/nodeRegistry";

type JsonObj = { [k: string]: JsonVal };
type CompositeKind = "selector" | "sequence" | "parallel" | "subplan";

const COMPOSITE_KINDS: readonly string[] = ["selector", "sequence", "parallel", "subplan"];

export interface ParseOptions {
  /** Node types scanned from the DM sources. Without it, types are not checked. */
  registry?: NodeRegistry;
  enums?: BtEnumTables;
}

export interface ParsedTree {
  root: BtNode;
  /** Problems the tree can still be shown with, e.g. an unknown node type. */
  problems: string[];
}

/** The file cannot be shown as a tree at all. */
export class BtFormatError extends Error {}

interface Ctx {
  registry?: NodeRegistry;
  enums: BtEnumTables;
  problems: string[];
}

function isObject(v: JsonVal | undefined): v is JsonObj {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function encodeSetting(ctx: Ctx, kind: BtNode["kind"], key: string, raw: JsonVal): string | string[] {
  const enumId = enumIdFor(kind, key);
  if (enumId && typeof raw === "string") {
    const define = enumToDefine(ctx.enums[enumId], raw);
    if (define) return define;
  }
  return encodeValue(raw);
}

function parseChildren(obj: JsonObj, where: string, ctx: Ctx): BtNode[] {
  const raw = obj["children"];
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new BtFormatError(`${where}: "children" must be a list`);
  return raw.map((child, i) => parseNode(child, `${where} > children[${i}]`, ctx));
}

function parseComposite(kind: CompositeKind, obj: JsonObj, where: string, ctx: Ctx): BtNode {
  const node: Record<string, unknown> = { kind };
  const schema = COMPOSITE_SCHEMAS[kind] ?? [];
  const extra: BtVars = {};

  for (const [key, raw] of Object.entries(obj)) {
    if (key === "type" || key === "children") continue;
    const prop = schema.find((p) => p.jsonKey === key);
    const scalar = raw === null || typeof raw !== "object";
    if (prop?.type === "boolean" && typeof raw === "boolean") {
      node[prop.key] = raw;
    } else if (prop && prop.type !== "boolean" && scalar) {
      node[prop.key] = encodeSetting(ctx, kind, key, raw);
    } else {
      // Also a schema key whose value has an unexpected shape: kept as it is
      // rather than coerced into the typed field.
      extra[key] = encodeSetting(ctx, kind, key, raw);
    }
  }

  if (Object.keys(extra).length > 0) node["extra"] = extra;
  node["children"] = parseChildren(obj, where, ctx);
  return node as unknown as BtNode;
}

function parseVars(kind: BtNode["kind"], obj: JsonObj, skip: string[], ctx: Ctx): BtVars {
  const vars: BtVars = {};
  for (const [key, raw] of Object.entries(obj)) {
    if (!skip.includes(key)) vars[key] = encodeSetting(ctx, kind, key, raw);
  }
  return vars;
}

function parseNode(value: JsonVal, where: string, ctx: Ctx): BtNode {
  if (!isObject(value)) throw new BtFormatError(`${where}: a node must be a JSON object`);
  const obj = value;
  const source = {
    ...(typeof obj["type"] === "string" ? { typeName: obj["type"] } : {}),
    keyOrder: Object.keys(obj),
  };

  // Same rule as the compiler: a "subtree" key makes the node a reference,
  // whatever its type says.
  if ("subtree" in obj) {
    const name = obj["subtree"];
    if (typeof name !== "string") {
      throw new BtFormatError(`${where}: "subtree" must be the name of a tree`);
    }
    const extra = parseVars("subtree", obj, ["type", "subtree"], ctx);
    return {
      kind: "subtree",
      behaviorType: name,
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
      ...source,
    };
  }

  const name = obj["type"];
  if (typeof name !== "string" || !name) {
    throw new BtFormatError(`${where}: every node needs a non-empty string "type"`);
  }

  let typePath: string | undefined;
  if (ctx.registry) {
    const resolved = resolveNodeType(ctx.registry, name);
    if ("path" in resolved) typePath = resolved.path;
    else ctx.problems.push(`${where}: ${resolved.error}`);
  }

  const category = typePath ? nodeCategory(typePath) : "unknown";
  const segment = lastSegment(typePath ?? name);

  if (category === "composite" || (!ctx.registry && COMPOSITE_KINDS.includes(segment))) {
    if (!COMPOSITE_KINDS.includes(segment)) {
      throw new BtFormatError(`${where}: the editor cannot show composite type "${name}"`);
    }
    return { ...parseComposite(segment as CompositeKind, obj, where, ctx), ...source };
  }

  if (category === "subtree") {
    const extra = parseVars("subtree", obj, ["type", "children"], ctx);
    if ("children" in obj) {
      throw new BtFormatError(`${where}: subtree nodes cannot have children`);
    }
    return {
      kind: "subtree",
      behaviorType: "",
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
      ...source,
    };
  }

  if (typePath && category === "unknown") {
    ctx.problems.push(`${where}: "${name}" is not a node type a tree can use`);
  }

  // A type the DM sources do not explain is placed by its shape: something
  // with a child wraps it like a decorator, anything else is a leaf.
  const isDecorator = category === "decorator" || (category === "unknown" && "children" in obj);
  if (!isDecorator) {
    if ("children" in obj) {
      throw new BtFormatError(`${where}: behavior "${name}" cannot have children`);
    }
    return {
      kind: "leaf",
      behaviorType: typePath ?? name,
      vars: parseVars("leaf", obj, ["type"], ctx),
      ...source,
    };
  }

  const children = parseChildren(obj, where, ctx);
  if (children.length > 1) {
    throw new BtFormatError(
      `${where}: "${name}" has ${children.length} children; a decorator wraps exactly one`,
    );
  }
  return {
    kind: "decorator",
    nodeType: typePath ?? name,
    ...(children[0] ? { child: children[0] } : {}),
    vars: parseVars("decorator", obj, ["type", "children"], ctx),
    ...source,
  };
}

/** Parse a .bt.json file's text into a BtNode tree. Throws BtFormatError when it cannot. */
export function parseJsonFile(jsonText: string, options: ParseOptions = {}): ParsedTree {
  let json: JsonVal;
  try {
    // The compiler reads utf-8-sig, so a BOM is legal in these files.
    json = JSON.parse(jsonText.replace(/^\uFEFF/, "")) as JsonVal;
  } catch (e) {
    throw new BtFormatError(`invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  const ctx: Ctx = {
    registry: options.registry,
    enums: options.enums ?? DEFAULT_ENUMS,
    problems: [],
  };
  const root = parseNode(json, "root", ctx);
  return { root, problems: ctx.problems };
}
