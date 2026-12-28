import * as fs from "fs";
import * as path from "path";
import { buildNodeRegistry, scanDmFileText } from "../src/dmScan";
import type { NodeRegistry } from "../shared/nodeRegistry";

export const VG_ROOT = path.join(__dirname, "fixtures", "vg");
export const TREES_DIR = path.join(VG_ROOT, "code", "datums", "ai", "trees");

export function readTree(name: string): string {
  return fs.readFileSync(path.join(TREES_DIR, `${name}.bt.json`), "utf8");
}

/** The node types of the vgstation13 fixture, scanned the way the extension does. */
export async function vgRegistry(): Promise<NodeRegistry> {
  const dmPath = path.join(VG_ROOT, "code", "datums", "ai", "bt_nodes.dm");
  const scanned = await scanDmFileText(fs.readFileSync(dmPath, "utf8"), dmPath);
  return buildNodeRegistry(scanned.rawTypeInfos);
}
