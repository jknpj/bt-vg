# Changelog

All notable changes to **BT/vg/** are documented here.

## [0.2.0] - 2026-12-30

First stable release on the Visual Studio Marketplace and Open VSX.

### Added

- Marketplace presentation metadata (`galleryBanner`, `Visualization` category, keywords, repository/issue links, and this changelog).
- Higher-resolution `256×256` extension icon rendered from `media/btvg-logo.svg`.
- Automated release publishing workflow using OIDC Trusted Publishing for the Visual Studio Marketplace and Open VSX.

## [0.1.1] - 2026-12-28

### Fixed

- **List settings** such as `speech_lines` can be edited: commas and spaces can be typed, a one-item list stays a list, and an item containing a comma is wrapped in double quotes. A list of plain values is written on one line, keeping files like `chatter.bt.json` byte-for-byte stable on save.
- **Text and graph stay in step:** every graph edit goes straight into the document as an unsaved edit, and text edits show up in the graph without overwriting each other.
- **Undo/redo:** Ctrl+Z / Ctrl+Y in the graph no longer also undo the text document, and saving no longer clears the graph's undo history.
- The view is fitted again when a branch is attached to or removed from the tree.

## [0.1.0] - 2026-12-28

Initial pre-release of **BT/vg/** (fork of [BehaviorTreeG](https://github.com/tgstation/BehaviorTreeG)), adapted to vgstation13's `.bt.json` format.

### Added

- Visual custom editor for `*.bt.json` behavior trees and **BT/vg/** activity bar tree browser.
- Live scanning of `/datum/bt_node` types and settings from DM sources (`btvg.nodeTypeDir`) and enum tables from `bt_compiler.py` (`btvg.compilerPath`).
- Inline problem bar matching `bt_compiler.py --strict` checks.
- Byte-for-byte stable saving in vgstation13's house JSON style.
- Original BT/vg/ logo and activity bar icon.
