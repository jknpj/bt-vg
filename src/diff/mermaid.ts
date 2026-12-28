import type { BtNode } from "../../shared/types";
import type { DiffNode, DiffStatus } from "./diff";
import { diffContent, KIND_ICON } from "./svg";

/** Above this GitHub refuses to draw a diagram (its Mermaid text limit is 50000). */
export const MAX_MERMAID_CHARS = 40000;

const MAX_LABEL_CHARS = 60;

// A non-breaking space, so a mark is never left alone on a wrapped line.
const NBSP = "#160;";

const STATUS_MARK: Record<DiffStatus, string> = {
  unchanged: "",
  added: "+" + NBSP,
  removed: "-" + NBSP,
  changed: "~" + NBSP,
};

// Unchanged nodes keep the theme's own colours, so they read on light and dark pages.
const CLASS_DEFS = [
  "classDef added fill:#17351d,stroke:#4CAF50,stroke-width:2px,color:#e8ffe9",
  "classDef removed fill:#3a1a1a,stroke:#f44336,stroke-width:2px,stroke-dasharray:4 3,color:#ffe8e8",
  "classDef changed fill:#3a3115,stroke:#FFC107,stroke-width:2px,color:#fff6d8",
];

/**
 * Text from a tree file, made safe to sit inside a quoted Mermaid label in a
 * Markdown code fence. The file comes from a pull request, so nothing in it
 * may end the label, the fence, or the line.
 */
export function mermaidText(text: string): string {
  const flat = text.replace(/\p{Cc}+/gu, " ");
  const cut = flat.length > MAX_LABEL_CHARS ? flat.slice(0, MAX_LABEL_CHARS - 3) + "..." : flat;
  return cut.replace(/[#&"<>`\\]/g, (ch) => `#${ch.charCodeAt(0)};`);
}

function label(d: DiffNode): string {
  const content = diffContent(d);
  const icon = KIND_ICON[(d.node as BtNode).kind];
  const lines = [`<b>${STATUS_MARK[d.status]}${icon ? icon + " " : ""}${mermaidText(content.title)}</b>`];
  if (content.oldTitle) lines.push(`was ${mermaidText(content.oldTitle)}`);
  for (const row of content.rows) {
    const key = mermaidText(row.key);
    if (row.status === "changed") {
      lines.push(`${key}: ${mermaidText(row.oldValue)} #8594; ${mermaidText(row.newValue)}`);
    } else {
      const mark = row.status === "added" ? "+" + NBSP : row.status === "removed" ? "-" + NBSP : "";
      lines.push(`${mark}${key}: ${mermaidText(row.value)}`);
    }
  }
  return lines.join("<br/>");
}

/** The diff as one Mermaid flowchart, which GitHub draws in comments and job summaries. */
export function renderDiffMermaid(diff: DiffNode): string {
  const lines = ["flowchart TD"];
  let count = 0;

  const visit = (d: DiffNode): string => {
    const id = `n${count++}`;
    lines.push(`  ${id}["${label(d)}"]${d.status === "unchanged" ? "" : `:::${d.status}`}`);
    for (const child of d.children) lines.push(`  ${id} --> ${visit(child)}`);
    return id;
  };
  visit(diff);

  for (const def of CLASS_DEFS) lines.push(`  ${def}`);
  return lines.join("\n");
}
