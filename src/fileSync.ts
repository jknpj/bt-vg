import * as vscode from "vscode";
import * as path from "path";
import * as cp from "child_process";
import type { BtNode, SubtreeDescriptor } from "../shared/types";
import { formatBtJson, serializeToJsonString } from "./serializer/btJsonSerializer";
import { changedSpan } from "./textEdit";
import type { RawTypeInfo, TypeVarsEntry as _TypeVarsEntry } from "./dmScan";
import { scanDmFileText, buildNodeRegistry, buildTypeVars } from "./dmScan";
import { DEFAULT_ENUMS, enumsFromCompilerSource, type BtEnumTables } from "../shared/btEnums";
import type { NodeRegistry } from "../shared/nodeRegistry";

export type { TypeVarsEntry } from "./dmScan";

// Writes a mutated BtNode into the descriptor's .bt.json document using
// WorkspaceEdit so VS Code undo history is preserved, and saves the document
// when asked to.
export async function writeSubtreeToFile(
  descriptor: SubtreeDescriptor,
  root: BtNode,
  scan: Pick<ScanResult, "nodeTypes" | "enums"> | undefined,
  save: boolean,
): Promise<void> {
  if (!descriptor.jsonPath) {
    vscode.window.showErrorMessage(
      `BT/vg/: no JSON path associated with "${descriptor.typePath}" — cannot save.`,
    );
    return;
  }

  const uri = vscode.Uri.file(descriptor.jsonPath);
  const jsonText = serializeToJsonString(root, {
    registry: scan && { types: scan.nodeTypes },
    enums: scan?.enums,
  });

  const edit = new vscode.WorkspaceEdit();

  try {
    const doc = await vscode.workspace.openTextDocument(uri);
    const current = doc.getText();
    // Written with the document's own line endings, so a CRLF checkout stays CRLF.
    const next =
      doc.eol === vscode.EndOfLine.CRLF ? jsonText.replace(/\n/g, "\r\n") : jsonText;
    // An unchanged tree must leave the file byte for byte as it was.
    if (current === next) {
      if (save && doc.isDirty) await doc.save();
      return;
    }
    // Only the span that differs is replaced, so a text editor showing the
    // same file keeps its cursor and scroll position.
    const span = changedSpan(current, next);
    edit.replace(
      uri,
      new vscode.Range(doc.positionAt(span.start), doc.positionAt(span.end)),
      span.text,
    );
  } catch {
    // File not yet open, so create it fresh.
    edit.createFile(uri, { overwrite: true });
    edit.insert(uri, new vscode.Position(0, 0), jsonText);
  }

  await vscode.workspace.applyEdit(edit);
  if (save) {
    const savedDoc = await vscode.workspace.openTextDocument(uri);
    await savedDoc.save();
  }
}

// Write a minimal empty selector .bt.json file.

export async function createEmptyBtJson(uri: vscode.Uri): Promise<void> {
  const content = formatBtJson({ type: "selector", children: [] });
  await vscode.workspace.fs.writeFile(uri, Buffer.from(content, "utf-8"));
}

// ──────────────────────────────────────────────────────────────────────────────
// Output channel — set by extension.ts on activation to avoid circular imports
// ──────────────────────────────────────────────────────────────────────────────

let _outputChannel: vscode.OutputChannel | undefined;
export function setOutputChannel(ch: vscode.OutputChannel): void {
  _outputChannel = ch;
}

// ──────────────────────────────────────────────────────────────────────────────
// ScanResult & workspace scan
// ──────────────────────────────────────────────────────────────────────────────

export interface TreeRef {
  /** Tree name: the file name without ".bt.json". */
  typePath: string;
  filePath: string;
  jsonPath?: string;
  inherited?: boolean;
  abstract?: boolean;
}

export interface ScanResult {
  behaviors: string[];
  /** Every .bt.json tree in the workspace. */
  subtrees: TreeRef[];
  /** Always empty: vgstation13 controllers do not name a tree file in DM. */
  controllers: TreeRef[];
  typeVars: Record<string, _TypeVarsEntry>;
  /** Maps every scanned typePath to the file where it was first declared. */
  typeFilePaths: Record<string, string>;
  /** Every /datum/bt_node type with all the vars a tree may set on it. */
  nodeTypes: NodeRegistry["types"];
  enums: BtEnumTables;
}

// ──────────────────────────────────────────────────────────────────────────────
// Per-file incremental cache — survives across refreshes within a VS Code session
// ──────────────────────────────────────────────────────────────────────────────

interface _FileScanPartial {
  mtime: number;
  behaviors: string[];
  rawTypeInfos: Map<string, RawTypeInfo>;
  typeFilePaths: Record<string, string>;
}
const _fileCache = new Map<string, _FileScanPartial>();

// Only one scan may run at a time; callers that arrive while one is in-flight
// get the same promise instead of spawning a second scan.
let _activeScan: Promise<ScanResult> | null = null;

export function scanAll(forceRefresh = false): Promise<ScanResult> {
  if (_activeScan) return _activeScan;
  _activeScan = _doScanAll(forceRefresh).finally(() => {
    _activeScan = null;
  });
  return _activeScan;
}

// ──────────────────────────────────────────────────────────────────────────────
// Where the node types live
// ──────────────────────────────────────────────────────────────────────────────

async function _exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/**
 * The directories scanned for node types. The compiler only knows the types
 * under its --ai-dir, so a type declared elsewhere must not look valid here.
 */
async function _nodeTypeRoots(): Promise<string[]> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const relDir = vscode.workspace.getConfiguration("btvg").get<string>("nodeTypeDir", "");
  const roots: string[] = [];
  for (const folder of folders) {
    const dir = relDir ? vscode.Uri.joinPath(folder.uri, relDir) : folder.uri;
    roots.push((await _exists(dir)) ? dir.fsPath : folder.uri.fsPath);
  }
  return roots;
}

async function _readEnums(): Promise<BtEnumTables> {
  const relPath = vscode.workspace.getConfiguration("btvg").get<string>("compilerPath", "");
  if (!relPath) return DEFAULT_ENUMS;
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    try {
      const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, relPath));
      return enumsFromCompilerSource(Buffer.from(bytes).toString("utf8"));
    } catch {
      // No compiler in this folder.
    }
  }
  return DEFAULT_ENUMS;
}

// ──────────────────────────────────────────────────────────────────────────────
// Ripgrep-based BT file discovery
// ──────────────────────────────────────────────────────────────────────────────

function _getRgPath(): string {
  const exe = process.platform === "win32" ? "rg.exe" : "rg";
  return path.join(vscode.env.appRoot, "node_modules", "@vscode", "ripgrep", "bin", exe);
}

/** Returns absolute fsPaths of .dm files that contain a BT type declaration. */
async function _findBtDmFiles(roots: string[]): Promise<string[] | null> {
  if (roots.length === 0) return null;

  return new Promise((resolve) => {
    const args = [
      "--files-with-matches",
      "--glob",
      "**/*.dm",
      "--glob",
      "!**/node_modules/**",
      "/datum/bt_node",
      ...roots,
    ];
    const proc = cp.spawn(_getRgPath(), args, { stdio: ["ignore", "pipe", "ignore"] });
    const lines: string[] = [];
    proc.stdout.on("data", (chunk: Buffer) =>
      lines.push(...chunk.toString("utf8").split(/\r?\n/).filter(Boolean)),
    );
    proc.on("close", () => resolve(lines));
    proc.on("error", () => resolve(null)); // null = fall back to findFiles
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// Bounded-concurrency file reader
// ──────────────────────────────────────────────────────────────────────────────

async function _readFilesInBatches(
  uris: vscode.Uri[],
  concurrency = 20,
): Promise<Array<{ fsPath: string; text: string } | null>> {
  const results: Array<{ fsPath: string; text: string } | null> = new Array(uris.length).fill(null);
  let idx = 0;
  async function worker() {
    while (idx < uris.length) {
      const i = idx++;
      try {
        const bytes = await vscode.workspace.fs.readFile(uris[i]);
        results[i] = { fsPath: uris[i].fsPath, text: Buffer.from(bytes).toString("utf8") };
      } catch {
        results[i] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, uris.length) }, worker));
  return results;
}

// ──────────────────────────────────────────────────────────────────────────────
// Main scan
// ──────────────────────────────────────────────────────────────────────────────

async function _doScanAll(forceRefresh: boolean): Promise<ScanResult> {
  const log = (msg: string) => _outputChannel?.appendLine(msg);
  const yield_ = () => new Promise<void>((resolve) => setImmediate(resolve));

  // Phase 0: Find BT-relevant .dm files via ripgrep; fall back to findFiles if unavailable.
  const t0 = Date.now();
  const roots = await _nodeTypeRoots();
  let allDmUris: vscode.Uri[];

  const rgPaths = await _findBtDmFiles(roots);
  if (rgPaths !== null) {
    allDmUris = rgPaths.map((p) => vscode.Uri.file(p));
    log(`[scan] ripgrep: ${allDmUris.length} relevant .dm files in ${Date.now() - t0}ms`);
  } else {
    const found = await Promise.all(
      roots.map((root) =>
        vscode.workspace.findFiles(new vscode.RelativePattern(vscode.Uri.file(root), "**/*.dm")),
      ),
    );
    allDmUris = found.flat();
    log(`[scan] discover (rg unavailable): ${allDmUris.length} .dm files in ${Date.now() - t0}ms`);
  }

  // Phase 1: Stat pass — a file is parsed again only when its mtime changed.
  const allPartials: (_FileScanPartial | null)[] = new Array(allDmUris.length).fill(null);
  const mtimes = await Promise.all(
    allDmUris.map(async (uri) => {
      try {
        return (await vscode.workspace.fs.stat(uri)).mtime;
      } catch {
        return -1;
      }
    }),
  );

  const missUris: vscode.Uri[] = [];
  const missIndices: number[] = [];
  for (let i = 0; i < allDmUris.length; i++) {
    const cached = _fileCache.get(allDmUris[i].fsPath);
    if (!forceRefresh && cached && cached.mtime === mtimes[i]) {
      allPartials[i] = cached;
    } else {
      missUris.push(allDmUris[i]);
      missIndices.push(i);
    }
  }

  // Phase 2 + 3: Read and parse the cache-miss files.
  const fileTexts = await _readFilesInBatches(missUris, 20);
  for (let k = 0; k < fileTexts.length; k++) {
    const entry = fileTexts[k];
    const i = missIndices[k];
    if (!entry) continue;
    const scanned = await scanDmFileText(entry.text, entry.fsPath, yield_);
    const partial: _FileScanPartial = {
      mtime: mtimes[i],
      behaviors: scanned.behaviors,
      rawTypeInfos: scanned.rawTypeInfos,
      typeFilePaths: scanned.typeFilePaths,
    };
    _fileCache.set(entry.fsPath, partial);
    allPartials[i] = partial;
  }
  log(`[scan] parsed ${missUris.length} of ${allDmUris.length} files`);

  // Merge all partials into shared accumulators
  const behaviorSet = new Set<string>();
  const allTypes = new Map<string, RawTypeInfo>();
  const typeFilePaths: Record<string, string> = {};

  for (const partial of allPartials) {
    if (!partial) continue;
    for (const b of partial.behaviors) behaviorSet.add(b);
    for (const [typePath, info] of partial.rawTypeInfos) {
      const existing = allTypes.get(typePath);
      if (!existing) {
        // Copied so merging a type split across files leaves the cache intact.
        allTypes.set(typePath, {
          ownVars: new Map(info.ownVars),
          performParams: info.performParams,
          hiddenVars: new Set(info.hiddenVars),
          listVars: new Set(info.listVars),
        });
        continue;
      }
      for (const [name, val] of info.ownVars) {
        if (!existing.ownVars.has(name)) existing.ownVars.set(name, val);
      }
      for (const name of info.hiddenVars ?? []) existing.hiddenVars!.add(name);
      for (const name of info.listVars ?? []) existing.listVars!.add(name);
      if (existing.performParams === null && info.performParams !== null) {
        existing.performParams = info.performParams;
      }
    }
    // typeFilePaths: first-declaration wins
    for (const [tp, fp] of Object.entries(partial.typeFilePaths)) {
      if (!(tp in typeFilePaths)) typeFilePaths[tp] = fp;
    }
  }

  const btJsonUris = await vscode.workspace.findFiles("**/*.bt.json", "**/node_modules/**");
  const subtrees: TreeRef[] = btJsonUris.map((uri) => ({
    typePath: path.basename(uri.fsPath, ".bt.json"),
    filePath: uri.fsPath,
    jsonPath: uri.fsPath,
  }));

  const typeVars = buildTypeVars(allTypes);
  const nodeTypes = buildNodeRegistry(allTypes).types;
  log(
    `[scan] ${Object.keys(nodeTypes).length} node types, ${subtrees.length} trees in ${Date.now() - t0}ms`,
  );

  return {
    behaviors: [...behaviorSet].sort(),
    subtrees: subtrees.sort((a, b) => a.typePath.localeCompare(b.typePath)),
    controllers: [],
    typeVars,
    typeFilePaths,
    nodeTypes,
    enums: await _readEnums(),
  };
}
