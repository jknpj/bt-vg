export interface VarDecl {
  name: string;
  defaultValue: string;
}

export interface ConfigRow {
  key: string;
  value: string;
  isDefault: boolean;
}

/** Last path segment, e.g. "/datum/bt_node/ai_behavior/attack" -> "attack". */
export function lastSegment(v: string): string {
  const trimmed = v.trim();
  const parts = trimmed.split("/").filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 1] : trimmed;
}

/**
 * Build the display rows for a leaf/decorator node: the settings the file
 * sets, in file order. vgstation13 node types declare their runtime state as
 * plain vars too, so listing every declared var with its default would bury
 * the few that are configured (the config panel still offers them all).
 */
export function rowsFor(
  config: Record<string, string | string[]>,
  _varDecls: VarDecl[],
  resolveBinding: (value: string) => string = (v) => v,
): ConfigRow[] {
  return Object.entries(config).map(([key, value]) => ({
    key,
    value: Array.isArray(value) ? `[${value.length}]` : lastSegment(resolveBinding(value)),
    isDefault: false,
  }));
}
