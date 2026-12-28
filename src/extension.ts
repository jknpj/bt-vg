import * as vscode from "vscode";
import { BtEditorPanel, BtEditorProvider } from "./btEditorPanel";
import { BtBrowserProvider } from "./btBrowserProvider";
import { setOutputChannel } from "./fileSync";

export function activate(context: vscode.ExtensionContext) {
  setOutputChannel(BtEditorPanel.outputChannel);

  const browserProvider = new BtBrowserProvider(context);

  // Wire scan results from the editor panel into the sidebar browser.
  BtEditorPanel.onScanComplete = (result) => {
    browserProvider.update(result.subtrees);
  };

  const browserView = vscode.window.createTreeView("btvg.browserView", {
    treeDataProvider: browserProvider,
    canSelectMany: false,
  });

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      BtEditorProvider.viewType,
      new BtEditorProvider(context),
      { webviewOptions: { retainContextWhenHidden: true } },
    ),

    vscode.commands.registerCommand("btvg.open", async (target?: vscode.Uri) => {
      const uri = target ?? vscode.window.activeTextEditor?.document.uri;
      if (!uri?.fsPath.endsWith(".bt.json")) {
        vscode.window.showInformationMessage("BT/vg/: open a .bt.json file first.");
        return;
      }
      await vscode.commands.executeCommand("vscode.openWith", uri, BtEditorProvider.viewType);
    }),

    vscode.commands.registerCommand("btvg.refresh-browser", async () => {
      await browserProvider.doScan();
    }),

    browserView,
    // The list is filled the first time the view is shown, not on activation,
    // so opening an unrelated JSON file does not scan the workspace.
    browserView.onDidChangeVisibility((e) => {
      if (e.visible) void browserProvider.doScan();
    }),
  );
}

export function deactivate() {}
