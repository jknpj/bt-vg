import * as vscode from "vscode";
import * as path from "path";
import { scanAll } from "./fileSync";
import type { ScanResult, TreeRef } from "./fileSync";

const CACHE_KEY = "btvg.scanCache";

/** Sidebar list of every .bt.json tree in the workspace. */
export class BtBrowserProvider implements vscode.TreeDataProvider<TreeRef> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private _trees: TreeRef[];
  private _scanning = false;

  constructor(private readonly _context: vscode.ExtensionContext) {
    this._trees = _context.workspaceState.get<ScanResult>(CACHE_KEY)?.subtrees ?? [];
  }

  update(trees: TreeRef[]): void {
    this._trees = trees;
    this._onDidChangeTreeData.fire();
  }

  async doScan(): Promise<void> {
    if (this._scanning) return;
    this._scanning = true;
    try {
      const result = await scanAll();
      await this._context.workspaceState.update(CACHE_KEY, result);
      this.update(result.subtrees);
    } finally {
      this._scanning = false;
    }
  }

  getTreeItem(ref: TreeRef): vscode.TreeItem {
    const item = new vscode.TreeItem(ref.typePath, vscode.TreeItemCollapsibleState.None);
    item.description = vscode.workspace.asRelativePath(path.dirname(ref.filePath));
    item.tooltip = ref.filePath;
    item.resourceUri = vscode.Uri.file(ref.filePath);
    item.command = {
      command: "btvg.open",
      title: "Open",
      arguments: [vscode.Uri.file(ref.filePath)],
    };
    return item;
  }

  getChildren(ref?: TreeRef): TreeRef[] {
    return ref ? [] : this._trees;
  }
}
