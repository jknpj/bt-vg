<p align="center">
  <img src="media/btvg-logo.png" width="128" alt="BT/vg/ logo">
</p>

<h1 align="center">BT/vg/</h1>

Visual editor for [vgstation13](https://github.com/vgstation-coders/vgstation13)
behavior trees. It opens the `.bt.json` files under `code/datums/ai/trees` as a
graph, lets you edit them, and saves them back in the format
`tools/behavior_tree/bt_compiler.py` compiles.

This is a fork of [BehaviorTreeG](https://github.com/tgstation/BehaviorTreeG),
adapted to vgstation13's format. See [Origin and changes](#origin-and-changes).

## Screenshot

![guard.bt.json open in the BT/vg/ editor](docs/guard-editor.png)

## Using it

Open the vgstation13 repository as the workspace folder, then open any
`*.bt.json` file. The graph editor is the default editor for those files; use
**Go to Source** in its top bar (or *Reopen Editor With...*) for the JSON text.

- Drag node types from the palette on the left: composites, behaviors,
  decorators and the other trees in the workspace.
- Select a node to edit its settings in the panel on the right.
- Double-click a behavior or decorator to jump to its DM type.
- Double-click a subtree node to open the tree it references.
- A list setting such as `speech_lines` takes its items separated by commas.
  Put an item that contains a comma in double quotes.
- Every change goes straight into the document as an unsaved edit: the tab
  shows it, and the JSON text open beside the graph follows it. Edits made to
  the text show up in the graph the same way. **Save** (or Ctrl+S) writes the
  file.
- While the text is not valid JSON, the graph keeps the last tree that was,
  and graph edits are refused until the text is fixed.

The **BT/vg/** view in the activity bar lists every tree in the workspace.

## The format

The editor reads and writes vgstation13's own format and nothing else:

```json
{
  "type": "selector",
  "children": [
    {
      "type": "pawn_health_below",
      "threshold": 0.5,
      "observer_abort": "self",
      "children": [
        {"type": "flee_target"}
      ]
    },
    {
      "type": "subtree",
      "subtree": "combat"
    }
  ]
}
```

- `type` is the node's short name or its full `/datum/bt_node/...` path.
- Every other key except `children` is a setting of the node.
- A decorator has exactly one entry in `children`.
- `{"type": "subtree", "subtree": "name"}` refers to `name.bt.json` in the same
  directory; the compiler inlines it.

### Where the node types come from

Nothing is hard-coded. Like the compiler, the editor scans the DM sources for
`/datum/bt_node` types and their `var/` declarations:

- `btvg.nodeTypeDir` (default `code/datums/ai`) is the directory scanned. Keep
  it equal to the compiler's `--ai-dir`: a type declared anywhere else does not
  compile, so the editor does not offer it either.
- `btvg.compilerPath` (default `tools/behavior_tree/bt_compiler.py`) is read
  for the enum values the compiler accepts (`observer_abort`, `success_policy`,
  `failure_policy`). Without the file, the built-in copy of those tables is
  used.

**Refresh Types** in the top bar rescans after you change the DM code.

### Problems

A red bar above the graph lists what `bt_compiler.py --strict` would reject:
unknown node types, unknown settings, unknown enum values, a decorator without
its child, a composite without children, a subtree file that does not exist,
and subtree cycles. Each line names the node by its place in the tree, for
example `root > children[1]: unknown node type "atack_target"`.

A tree with such problems still opens, so they can be fixed in the editor. A
file that is not a tree at all (invalid JSON, a node without a `type`, a
behavior with children) is not shown; the bar says why.

### What a save does to the file

- Saving a tree you did not change leaves the file byte for byte as it was,
  provided the file is already in the house style: two-space indent, one key
  per line, a list of plain values on one line, and a node that has nothing
  but its `type` on one line. The trees in vgstation13 are.
- A file in another style is rewritten in the house style by its first save
  that changes something. After that, saving is stable.
- Key order, the way each `type` was written (short or full path), line
  endings, and values the editor does not understand are kept.
- A setting is only written when the file had it or you set it. Nothing is
  filled in with defaults.

## Not supported

tgstation's binding slots and override ids have no meaning to vgstation13's
compiler, so the controls for them are hidden.

## Pull request diffs

This repository is also a GitHub Action. For every `.bt.json` a pull request
changes, it draws the tree with the added, removed and changed nodes marked,
and each changed setting with its old and new value. A tree that other trees
use as a subtree lists them, since it changes them too.

The drawing is a Mermaid diagram, which GitHub renders itself, so no image is
uploaded anywhere and no secret is needed. The same diff as full-size SVG
files is left in the run's `bt-diff` artifact.

The action has two modes, for two workflows:

- `mode: render`, on `pull_request`. Writes the diff to the job summary and
  the SVG files to `bt-diff-out`. It needs `contents: read` and
  `pull-requests: read`, so it works with the read-only token a pull request
  from a fork gets.
- `mode: publish`, on `workflow_run` after the first workflow. Keeps one
  comment with the diff on the pull request, and needs
  `pull-requests: write`. It trusts nothing the first run produced: it finds
  the pull request from the run's branch and commit and draws the diff again
  from the files it reads through the API. GitHub only starts this workflow
  from the copy on the default branch.

The action reads files through the API and runs no code from the pull
request, so neither workflow needs a checkout. Use it by commit SHA:

```yaml
      - uses: jknpj/bt-vg@<commit SHA>
        with:
          mode: render
```

[`bt_diff.yml`](.github/workflows/bt_diff.yml) and
[`bt_diff_comment.yml`](.github/workflows/bt_diff_comment.yml) are this
repository's own copies; they check the code out only because the action they
test is the one in the checkout.

The same diff is available locally:

```sh
node dist/bt-diff.js old.bt.json new.bt.json -o diff.svg   # or -o diff.md
```

## Building

```sh
npm ci --ignore-scripts
npm test
npm run compile
npx @vscode/vsce package
```

No dependency needs its install scripts.

## Origin and changes

BT/vg/ is a modified version of
[tgstation/BehaviorTreeG](https://github.com/tgstation/BehaviorTreeG), forked
at commit `c851db7` (2026-07-29). BehaviorTreeG is copyright its contributors
and licensed under the GNU General Public License v3.0; this fork is
distributed under the same license (see [LICENSE](LICENSE)).

Changes made in this fork, 2026-12-28:

- The parser and serializer read and write vgstation13's flat format instead
  of tgstation's (`leaf`/`decorator` wrapper nodes with `vars`, `child`,
  `subtype`, `dm_type`, `bindings`).
- Files are written in vgstation13's style and are no longer modified when
  they are opened.
- Node types and settings are checked against the scanned DM sources, and the
  result is shown in the editor.
- The parallel node has vgstation13's `stagger_secondary` and
  `object_search_rate` settings.
- Subtrees are other `.bt.json` files referenced by name, not DM types.
- Removed: creating a `.bt.json` from a DM type (it edited DM files), the
  AI controller browser, and the binding and override controls.
- The logo and activity bar icon are new artwork (`media/btvg-logo.svg`,
  `media/btvg-icon.svg`); BehaviorTreeG's were removed.
- The extension id, name and custom editor id were changed (`jknpj.bt-vg`,
  `btvg.editor`), so it can be installed next to BehaviorTreeG.
- Graph edits are written to the text document as they are made, instead of
  being held in the graph until a save. Undo and redo keys pressed in the
  graph no longer also undo the text document.
- A setting declared as a list in DM is edited and saved as a list, and a
  list of plain values is written on one line.
- The view is fitted again when a branch is attached to or removed from the
  tree.
- The pull request diff action reads vgstation13's format, also draws the
  diff as a Mermaid diagram, and writes it to the job summary. It no longer
  uploads images to file.house or takes a key for it, keeps one comment
  instead of replacing it, only edits comments made by the workflow token,
  measures the diff from the merge base, and in publish mode draws the diff
  again instead of reading the first run's artifact.
