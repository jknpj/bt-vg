import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import type { ExtMsg, WebMsg } from "../shared/messaging";
import type { BtNode, SubtreeDescriptor } from "../shared/types";
import type { NodeRegistry } from "../shared/nodeRegistry";
import { parseJsonFile } from "./parser/btJsonParser";
import { validateTree, subtreeProblem } from "./validate";
import { writeSubtreeToFile, scanAll } from "./fileSync";
import type { ScanResult } from "./fileSync";

function debounce<T extends (...args: Parameters<T>) => void>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout>;
  return ((...args: Parameters<T>) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  }) as T;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** One open .bt.json custom editor: the webview and the file behind it. */
export class BtEditorPanel {
  static readonly outputChannel = vscode.window.createOutputChannel("BT/vg/");

  /** Called after every successful workspace scan so the sidebar browser can refresh. */
  static onScanComplete: ((result: ScanResult) => void) | undefined;

  private static _allPanels: Set<BtEditorPanel> = new Set();
  private static _sharedClipboard: BtNode[] = [];

  private readonly _panel: vscode.WebviewPanel;
  private readonly _context: vscode.ExtensionContext;
  private readonly _uri: vscode.Uri;
  private _disposables: vscode.Disposable[] = [];

  private _subtrees: SubtreeDescriptor[] = [];
  private _scan: ScanResult | undefined;
  private _isDirtyMirror = false;

  static readonly CACHE_SCAN = "btvg.scanCache";

  constructor(panel: vscode.WebviewPanel, context: vscode.ExtensionContext, uri: vscode.Uri) {
    this._panel = panel;
    this._context = context;
    this._uri = uri;
    BtEditorPanel._allPanels.add(this);

    this._panel.webview.html = this._buildHtml();
    this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

    // Live sync: follow edits made to the file as text.
    this._disposables.push(
      vscode.workspace.onDidChangeTextDocument(
        debounce((e: vscode.TextDocumentChangeEvent) => {
          if (e.document.uri.toString() !== this._uri.toString() || !this._subtrees[0]) return;

          if (this._isDirtyMirror) {
            vscode.window.showInformationMessage(
              "BT/vg/: file changed externally — your unsaved edits are preserved.",
            );
            return;
          }

          try {
            const { root } = parseJsonFile(e.document.getText(), this._parseOptions());
            this._subtrees = [{ ...this._subtrees[0], root }];
            this._post({
              type: "file_changed",
              subtrees: this._subtrees,
              activeIndex: 0,
              problems: this._problemsFor(root),
            });
          } catch (err) {
            // The text is mid-edit: keep the last good tree and say why.
            this._post({ type: "problems", problems: [errorText(err)] });
          }
        }, 300),
      ),
    );

    this._panel.webview.onDidReceiveMessage(
      (msg: WebMsg) => this._handleWebMsg(msg),
      null,
      this._disposables,
    );
  }

  // ── Validation ────────────────────────────────────────────────────────────

  /** Undefined when no node types were found, so nothing is flagged as unknown. */
  private _registry(): NodeRegistry | undefined {
    const types = this._scan?.nodeTypes;
    return types && Object.keys(types).length > 0 ? { types } : undefined;
  }

  private _parseOptions() {
    return { registry: this._registry(), enums: this._scan?.enums };
  }

  private _problemsFor(root: BtNode): string[] {
    const dir = path.dirname(this._uri.fsPath);
    // Subtrees are resolved like the compiler does: by name, next to this file.
    const read = (name: string): string | null => {
      try {
        return fs.readFileSync(path.join(dir, `${name}.bt.json`), "utf8");
      } catch {
        return null;
      }
    };
    const problems = validateTree(root, {
      ...this._parseOptions(),
      checkSubtree: (name) => subtreeProblem(name, read),
    });
    if (!this._registry()) {
      problems.unshift(
        "No /datum/bt_node types were found in this workspace, so node types and settings are not checked.",
      );
    }
    return problems;
  }

  // ── File opening ──────────────────────────────────────────────────────────

  private async _openFile() {
    const name = path.basename(this._uri.fsPath, ".bt.json");
    let root: BtNode;
    try {
      const doc = await vscode.workspace.openTextDocument(this._uri);
      ({ root } = parseJsonFile(doc.getText(), this._parseOptions()));
    } catch (e) {
      const problem = `Cannot show ${path.basename(this._uri.fsPath)}: ${errorText(e)}`;
      vscode.window.showErrorMessage(`BT/vg/: ${problem}`);
      this._subtrees = [];
      this._post({ type: "init", subtrees: [], activeIndex: 0, problems: [problem] });
      return;
    }

    this._subtrees = [{ typePath: name, jsonPath: this._uri.fsPath, root }];
    this._isDirtyMirror = false;
    this._post({
      type: "init",
      subtrees: this._subtrees,
      activeIndex: 0,
      problems: this._problemsFor(root),
    });
  }

  // ── Workspace scan ────────────────────────────────────────────────────────

  private async _rescan(forceRefresh = false): Promise<void> {
    const log = BtEditorPanel.outputChannel;
    try {
      this._scan = await scanAll(forceRefresh);
    } catch (e) {
      log.appendLine(`[scan] failed: ${e}`);
      return;
    }
    await this._context.workspaceState.update(BtEditorPanel.CACHE_SCAN, this._scan);
    const r = this._scan;
    this._post({ type: "subtrees_loaded", subtrees: r.subtrees, controllers: r.controllers });
    this._post({ type: "behaviors_loaded", behaviors: r.behaviors });
    this._post({ type: "type_vars_loaded", typeVars: r.typeVars });
    BtEditorPanel.onScanComplete?.(r);
  }

  // ── Message handling ──────────────────────────────────────────────────────

  private async _handleWebMsg(msg: WebMsg) {
    switch (msg.type) {
      case "ready":
        // The scan comes first: the file is read against the node types it finds.
        await this._rescan();
        await this._openFile();
        if (BtEditorPanel._sharedClipboard.length > 0) {
          this._post({ type: "clipboard_update", nodes: BtEditorPanel._sharedClipboard });
        }
        break;

      case "select_subtree":
        break;

      case "save_ast": {
        const descriptor = this._subtrees[msg.index];
        if (!descriptor) return;
        this._subtrees[msg.index] = { ...descriptor, root: msg.root };
        await writeSubtreeToFile(descriptor, msg.root, this._scan);
        this._isDirtyMirror = false;
        this._post({ type: "problems", problems: this._problemsFor(msg.root) });
        break;
      }

      case "reveal_in_file":
        await vscode.commands.executeCommand("vscode.openWith", this._uri, "default");
        break;

      case "load_behaviors":
      case "load_subtrees":
        if (this._scan) {
          const r = this._scan;
          this._post({ type: "subtrees_loaded", subtrees: r.subtrees, controllers: r.controllers });
          this._post({ type: "behaviors_loaded", behaviors: r.behaviors });
        }
        break;

      case "open_subtree": {
        const jsonPath =
          msg.jsonPath ?? path.join(path.dirname(this._uri.fsPath), `${msg.typePath}.bt.json`);
        if (!fs.existsSync(jsonPath)) {
          vscode.window.showErrorMessage(
            `BT/vg/: subtree "${msg.typePath}" not found (expected ${jsonPath}).`,
          );
          return;
        }
        await vscode.commands.executeCommand(
          "vscode.openWith",
          vscode.Uri.file(jsonPath),
          BtEditorProvider.viewType,
        );
        break;
      }

      case "refresh_types":
        await this._rescan(true);
        if (this._subtrees[0]) {
          this._post({ type: "problems", problems: this._problemsFor(this._subtrees[0].root) });
        }
        break;

      case "reveal_type": {
        const filePath = this._scan?.typeFilePaths[msg.typePath];
        if (!filePath) {
          vscode.window.showWarningMessage(
            `BT/vg/: "${msg.typePath}" not found in workspace — is the type defined in a .dm file?`,
          );
          return;
        }
        const uri = vscode.Uri.file(filePath);
        const doc = await vscode.workspace.openTextDocument(uri);
        const lines = doc.getText().split(/\r?\n/);
        const lineIdx = Math.max(0, lines.findIndex((l) => l.startsWith(msg.typePath)));
        const pos = new vscode.Position(lineIdx, 0);
        const editor = await vscode.window.showTextDocument(doc, {
          viewColumn: vscode.ViewColumn.Beside,
          preserveFocus: false,
        });
        editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
        editor.selection = new vscode.Selection(pos, pos);
        break;
      }

      case "set_dirty":
        this._isDirtyMirror = msg.dirty;
        break;

      case "copy_nodes":
        BtEditorPanel._sharedClipboard = msg.nodes;
        for (const panel of BtEditorPanel._allPanels) {
          if (panel !== this) {
            panel._post({ type: "clipboard_update", nodes: msg.nodes });
          }
        }
        break;
    }
  }

  // ── HTML & lifecycle ──────────────────────────────────────────────────────

  private _post(msg: ExtMsg) {
    this._panel.webview.postMessage(msg);
  }

  private _buildHtml(): string {
    const webview = this._panel.webview;
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this._context.extensionUri, "dist", "editor.js"),
    );
    const cssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this._context.extensionUri, "dist", "editor.css"),
    );
    const nonce = getNonce();
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline' ${webview.cspSource}; img-src ${webview.cspSource} data:; font-src ${webview.cspSource} data:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BT/vg/</title>
  <link rel="stylesheet" href="${cssUri}" />
  <style>
    html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  dispose() {
    BtEditorPanel._allPanels.delete(this);
    this._panel.dispose();
    while (this._disposables.length) {
      this._disposables.pop()?.dispose();
    }
  }
}

export class BtEditorProvider implements vscode.CustomTextEditorProvider {
  static readonly viewType = "btvg.editor";

  constructor(private readonly context: vscode.ExtensionContext) {}

  async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "dist")],
    };
    new BtEditorPanel(webviewPanel, this.context, document.uri);
  }
}

function getNonce(): string {
  let text = "";
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
