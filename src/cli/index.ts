// bt-diff <old.bt.json|none> <new.bt.json|none> [-o out.svg|out.md] — "none" means the
// file didn't exist on that side (added/deleted). With -o: an SVG drawing, or for a .md
// name the Mermaid diagram GitHub draws. Without it: a JSON dump of the diff.
import * as fs from "fs";
import { parseJsonFile } from "../parser/btJsonParser";
import { diffTree } from "../diff/diff";
import { diffBtJsonTexts } from "../diff/pipeline";
import { parseArgs } from "./args";

function main(): void {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed) {
    console.error("usage: bt-diff <old.bt.json|none> <new.bt.json|none> [-o out.svg|out.md]");
    process.exit(1);
  }
  const { oldPath, newPath, outPath } = parsed;

  const oldText = oldPath === "none" ? null : fs.readFileSync(oldPath, "utf8");
  const newText = newPath === "none" ? null : fs.readFileSync(newPath, "utf8");

  if (!outPath) {
    const root = (text: string | null) => (text === null ? null : parseJsonFile(text).root);
    console.log(JSON.stringify(diffTree(root(oldText), root(newText)), null, 2));
    return;
  }

  const diff = diffBtJsonTexts(oldText, newText);
  if (outPath.endsWith(".md")) {
    fs.writeFileSync(outPath, "```mermaid\n" + (diff.mermaid ?? "") + "\n```\n");
  } else {
    fs.writeFileSync(outPath, diff.svg);
  }
  console.error(`wrote ${outPath}`);
}

main();
