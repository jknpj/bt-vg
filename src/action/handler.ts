import { parseJsonFile } from "../parser/btJsonParser";
import {
  diffBtJsonTexts,
  subtreeNames,
  TreeTooLargeError,
  type DiffCounts,
} from "../diff/pipeline";
import type { ChangedFile, GithubClient } from "./github";

export const MAX_FILES = 25; // unless ur john behavior tree this should be enough

/** Hidden marker identifying our own comment, so a re-run updates it instead of adding one. */
export const COMMENT_MARKER = "<!-- bt-vg-diff -->";

/** The account the workflow token comments as. Comments by anyone else are never touched. */
export const COMMENT_AUTHOR = "github-actions[bot]";

/** GitHub rejects a comment body over 65536 characters. */
const MAX_COMMENT_CHARS = 60000;

/** Sibling trees read to find what uses a changed tree; past this the search is skipped. */
const MAX_SIBLING_TREES = 200;

const TREE_SUFFIX = ".bt.json";

export interface PullRequestRef {
  owner: string;
  repo: string;
  prNumber: number;
  baseSha: string;
  headSha: string;
}

/** One file's outcome: either a drawn diff, or a note explaining why there isn't one. */
export interface RenderedDiff {
  path: string;
  status: "added" | "removed" | "modified";
  svg?: string;
  mermaid?: string;
  counts?: DiffCounts;
  note?: string;
  failed?: boolean;
  /** Trees that pull this one in through subtree nodes, directly or not. */
  usedBy?: string[];
}

export interface RenderResult {
  files: RenderedDiff[];
  /** How many changed trees were dropped by the MAX_FILES cap. */
  truncated: number;
}

function dirOf(filePath: string): string {
  return filePath.includes("/") ? filePath.slice(0, filePath.lastIndexOf("/")) : "";
}

function treeName(filePath: string): string {
  return filePath.slice(filePath.lastIndexOf("/") + 1, -TREE_SUFFIX.length);
}

async function renderOne(
  client: GithubClient,
  ref: PullRequestRef,
  file: ChangedFile,
): Promise<RenderedDiff> {
  const { owner, repo } = ref;
  const oldText =
    file.status === "added"
      ? null
      : await client.fetchFileAtRef(owner, repo, file.previousPath ?? file.path, ref.baseSha);
  const newText =
    file.status === "removed" ? null : await client.fetchFileAtRef(owner, repo, file.path, ref.headSha);
  const status = oldText === null ? "added" : newText === null ? "removed" : "modified";

  if (oldText === null && newText === null) {
    return { path: file.path, status, note: "could not read this file on either side" };
  }

  try {
    return { path: file.path, status, ...diffBtJsonTexts(oldText, newText) };
  } catch (err) {
    if (err instanceof TreeTooLargeError) {
      return {
        path: file.path,
        status,
        note: `tree too large to render (${err.count} nodes, limit ${err.max})`,
      };
    }
    const message = err instanceof Error ? err.message : String(err);
    return { path: file.path, status, note: `failed to render: ${message}`, failed: true };
  }
}

/**
 * For every tree in a directory, the trees that include it through subtree
 * nodes. A subtree is another .bt.json file in the same directory, so a
 * change to one tree changes every tree that names it.
 */
async function usersByTree(
  client: GithubClient,
  ref: PullRequestRef,
  dir: string,
): Promise<Map<string, string[]>> {
  const paths = (await client.listDirectory(ref.owner, ref.repo, dir, ref.headSha)).filter((p) =>
    p.endsWith(TREE_SUFFIX),
  );
  const users = new Map<string, Set<string>>();
  if (paths.length > MAX_SIBLING_TREES) return new Map();

  for (const filePath of paths) {
    const text = await client.fetchFileAtRef(ref.owner, ref.repo, filePath, ref.headSha);
    if (text === null) continue;
    let names: string[];
    try {
      names = subtreeNames(parseJsonFile(text).root);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!users.has(name)) users.set(name, new Set());
      users.get(name)!.add(treeName(filePath));
    }
  }

  const result = new Map<string, string[]>();
  for (const name of users.keys()) {
    const seen = new Set<string>();
    const queue = [name];
    while (queue.length > 0) {
      for (const user of users.get(queue.pop()!) ?? []) {
        if (user === name || seen.has(user)) continue;
        seen.add(user);
        queue.push(user);
      }
    }
    result.set(name, [...seen].sort());
  }
  return result;
}

/**
 * Render every changed .bt.json in the PR. Needs only read access, so it is safe to run
 * in a job holding the read-only token a fork PR gets.
 */
export async function renderPullRequestDiffs(client: GithubClient, ref: PullRequestRef): Promise<RenderResult> {
  const files = await client.listChangedBtJsonFiles(ref.owner, ref.repo, ref.prNumber);
  // The file list is measured from the merge base, so the old side must be too.
  const from = { ...ref, baseSha: await client.mergeBase(ref.owner, ref.repo, ref.baseSha, ref.headSha) };
  const rendered: RenderedDiff[] = [];
  const usersByDir = new Map<string, Map<string, string[]>>();

  for (const file of files.slice(0, MAX_FILES)) {
    const diff = await renderOne(client, from, file);
    const dir = dirOf(file.path);
    if (!usersByDir.has(dir)) usersByDir.set(dir, await usersByTree(client, from, dir));
    const usedBy = usersByDir.get(dir)!.get(treeName(file.path));
    rendered.push(usedBy?.length ? { ...diff, usedBy } : diff);
  }

  return { files: rendered, truncated: Math.max(0, files.length - MAX_FILES) };
}

/** Text that came from the pull request, shown as inline code so it cannot be read as Markdown. */
function code(text: string): string {
  const flat = text.replace(/\p{Cc}+/gu, " ").replace(/`/g, "'");
  return `\`${flat.length > 300 ? flat.slice(0, 297) + "..." : flat}\``;
}

function countsText(counts: DiffCounts): string {
  const parts = (["added", "removed", "changed"] as const)
    .filter((status) => counts[status] > 0)
    .map((status) => `${counts[status]} ${status}`);
  return parts.length > 0 ? parts.join(", ") : "no change to the tree itself";
}

const STATUS_TEXT: Record<RenderedDiff["status"], string> = {
  added: "New tree",
  removed: "Deleted tree",
  modified: "Modified",
};

function section(file: RenderedDiff): string {
  const lines = [`### ${code(file.path)}`];
  if (file.counts) lines.push(`**${STATUS_TEXT[file.status]}**: ${countsText(file.counts)}.`);
  if (file.usedBy?.length) {
    const verb = file.usedBy.length === 1 ? "uses" : "use";
    lines.push(`Also changes ${file.usedBy.map(code).join(", ")}, which ${verb} it as a subtree.`);
  }
  if (file.note) lines.push(`Not drawn: ${code(file.note)}`);
  else if (file.mermaid) lines.push("```mermaid\n" + file.mermaid + "\n```");
  else lines.push("Too large to draw here.");
  return lines.join("\n\n");
}

export interface MarkdownOptions {
  /** Where the full-size SVG files can be downloaded. */
  artifactUrl?: string;
  maxChars?: number;
}

/** The diff of every changed tree as GitHub Markdown, for a comment or a job summary. */
export function buildMarkdown(result: RenderResult, options: MarkdownOptions = {}): string {
  const maxChars = options.maxChars ?? MAX_COMMENT_CHARS;
  const footer = [
    "`+` added, `-` removed, `~` changed (settings show old → new). Unmarked nodes are unchanged.",
  ];
  if (options.artifactUrl) {
    footer.push(`Full-size SVG drawings are in the \`bt-diff\` artifact of [this run](${options.artifactUrl}).`);
  }

  const parts = [COMMENT_MARKER, "## Behavior tree diff"];
  let length = parts.join("\n\n").length + footer.join("\n\n").length + 200;
  let left = result.truncated;
  for (const [i, file] of result.files.entries()) {
    const text = section(file);
    if (length + text.length > maxChars) {
      left += result.files.length - i;
      break;
    }
    parts.push(text);
    length += text.length + 2;
  }
  if (left > 0) parts.push(`${left} more changed tree(s) not shown.`);
  return [...parts, ...footer].join("\n\n");
}

/**
 * Leave exactly one comment on the PR describing the diffs, updating the one
 * left by an earlier run. Requires write access to pull requests.
 */
export async function publishDiffComment(
  client: GithubClient,
  ref: Pick<PullRequestRef, "owner" | "repo" | "prNumber">,
  result: RenderResult,
  options: MarkdownOptions = {},
): Promise<void> {
  const { owner, repo, prNumber } = ref;
  const own = (await client.listIssueComments(owner, repo, prNumber)).filter(
    (c) => c.author === COMMENT_AUTHOR && c.body.includes(COMMENT_MARKER),
  );

  // A PR that no longer touches any tree should end up with no comment at all, not a
  // stale one describing trees it used to touch.
  const stale = result.files.length > 0 ? own.slice(1) : own;
  if (result.files.length > 0) {
    const body = buildMarkdown(result, options);
    if (own[0]) await client.updateIssueComment(owner, repo, own[0].id, body);
    else await client.createIssueComment(owner, repo, prNumber, body);
  }
  for (const comment of stale) await client.deleteIssueComment(owner, repo, comment.id);
}
