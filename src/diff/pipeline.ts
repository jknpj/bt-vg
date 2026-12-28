import { parseJsonFile } from "../parser/btJsonParser";
import type { BtNode } from "../../shared/types";
import { getChildren } from "./btNodeUtils";
import { diffTree, type DiffNode, type DiffStatus } from "./diff";
import { renderDiffSvg } from "./svg";
import { MAX_MERMAID_CHARS, renderDiffMermaid } from "./mermaid";

export const DEFAULT_MAX_NODES = 500;

export class TreeTooLargeError extends Error {
  constructor(
    public count: number,
    public max: number,
  ) {
    super(`tree has ${count} nodes, exceeding the limit of ${max}`);
  }
}

export type DiffCounts = Record<Exclude<DiffStatus, "unchanged">, number>;

export interface TreeDiff {
  svg: string;
  /** Missing when the diagram would be too long for GitHub to draw. */
  mermaid?: string;
  counts: DiffCounts;
}

function countNodes(node: BtNode): number {
  return 1 + getChildren(node).reduce((sum, c) => sum + countNodes(c), 0);
}

function parseOrNull(text: string | null): BtNode | null {
  return text === null ? null : parseJsonFile(text).root;
}

function countStatuses(d: DiffNode, counts: DiffCounts): DiffCounts {
  if (d.status !== "unchanged") counts[d.status]++;
  for (const child of d.children) countStatuses(child, counts);
  return counts;
}

/** The names of the trees a tree pulls in through its subtree nodes. */
export function subtreeNames(node: BtNode): string[] {
  const own = node.kind === "subtree" && node.behaviorType ? [node.behaviorType] : [];
  return [...own, ...getChildren(node).flatMap(subtreeNames)];
}

/**
 * Diff two .bt.json contents and draw the result. Either side may be null
 * (file added or deleted). Throws BtFormatError for text that is not a tree.
 */
export function diffBtJsonTexts(
  oldText: string | null,
  newText: string | null,
  maxNodes: number = DEFAULT_MAX_NODES,
): TreeDiff {
  const oldRoot = parseOrNull(oldText);
  const newRoot = parseOrNull(newText);

  for (const root of [oldRoot, newRoot]) {
    if (!root) continue;
    const count = countNodes(root);
    if (count > maxNodes) throw new TreeTooLargeError(count, maxNodes);
  }

  const diff = diffTree(oldRoot, newRoot);
  const mermaid = renderDiffMermaid(diff);
  return {
    svg: renderDiffSvg(diff),
    mermaid: mermaid.length <= MAX_MERMAID_CHARS ? mermaid : undefined,
    counts: countStatuses(diff, { added: 0, removed: 0, changed: 0 }),
  };
}
