// The set of /datum/bt_node types and their vars, as scanned from the DM
// sources. Name resolution follows vgstation13's bt_compiler.py, so the editor
// and the compiler agree on what a .bt.json `type` means.

export const NODE_ROOT = "/datum/bt_node";

export interface NodeRegistry {
  /** Type path -> every var the type declares or inherits. */
  types: Record<string, string[]>;
}

export type NodeCategory = "composite" | "decorator" | "subtree" | "behavior" | "unknown";

interface ShortNames {
  byShort: Map<string, string>;
  ambiguous: Set<string>;
}

const shortNameCache = new WeakMap<NodeRegistry, ShortNames>();

export function lastSegment(typePath: string): string {
  return typePath.slice(typePath.lastIndexOf("/") + 1);
}

function shortNames(registry: NodeRegistry): ShortNames {
  let names = shortNameCache.get(registry);
  if (names) return names;
  const byShort = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const path of Object.keys(registry.types)) {
    const short = lastSegment(path);
    if (byShort.has(short) && byShort.get(short) !== path) ambiguous.add(short);
    else byShort.set(short, path);
  }
  for (const short of ambiguous) byShort.delete(short);
  names = { byShort, ambiguous };
  shortNameCache.set(registry, names);
  return names;
}

export function nodeCategory(typePath: string): NodeCategory {
  if (typePath.startsWith(NODE_ROOT + "/composite")) return "composite";
  if (typePath.startsWith(NODE_ROOT + "/decorator")) return "decorator";
  if (typePath.startsWith(NODE_ROOT + "/subtree")) return "subtree";
  if (typePath.startsWith(NODE_ROOT + "/ai_behavior")) return "behavior";
  return "unknown";
}

/** Resolves a .bt.json `type` to a DM type path, or says why it cannot. */
export function resolveNodeType(
  registry: NodeRegistry,
  name: string,
): { path: string } | { error: string } {
  const { byShort, ambiguous } = shortNames(registry);
  const short = byShort.get(name);
  if (short) return { path: short };
  if (name.startsWith("/")) {
    return name in registry.types ? { path: name } : { error: `unknown node type "${name}"` };
  }
  if (ambiguous.has(name)) {
    return { error: `node name "${name}" is ambiguous; use the full type path` };
  }
  return { error: `unknown node type "${name}"` };
}

/** The `type` to write for a DM type path: its short name unless that is ambiguous. */
export function jsonTypeName(registry: NodeRegistry | undefined, typePath: string): string {
  if (!registry) return typePath;
  const short = lastSegment(typePath);
  return shortNames(registry).byShort.get(short) === typePath ? short : typePath;
}
