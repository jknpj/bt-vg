import type { ChangedFile, GithubClient, IssueComment, OpenPullRequest } from "../src/action/github";
import {
  buildMarkdown,
  COMMENT_AUTHOR,
  COMMENT_MARKER,
  publishDiffComment,
  renderPullRequestDiffs,
  type PullRequestRef,
} from "../src/action/handler";
import { readTree } from "./vgFixtures";

const DIR = "code/datums/ai/trees";
const REF: PullRequestRef = { owner: "o", repo: "r", prNumber: 7, baseSha: "base", headSha: "head" };

/** A repository held in memory: file text by commit, and the comments of one pull request. */
class FakeGithub implements GithubClient {
  comments: IssueComment[] = [];
  nextId = 1;

  constructor(
    private readonly commits: Record<string, Record<string, string>>,
    private readonly changed: ChangedFile[],
  ) {}

  async listChangedBtJsonFiles(): Promise<ChangedFile[]> {
    return this.changed;
  }
  async fetchFileAtRef(_o: string, _r: string, filePath: string, ref: string): Promise<string | null> {
    return this.commits[ref]?.[filePath] ?? null;
  }
  async listDirectory(_o: string, _r: string, dir: string, ref: string): Promise<string[]> {
    return Object.keys(this.commits[ref] ?? {}).filter((p) => p.startsWith(dir + "/"));
  }
  async mergeBase(): Promise<string> {
    return "merge-base";
  }
  async findOpenPullRequest(): Promise<OpenPullRequest | null> {
    return null;
  }
  async listIssueComments(): Promise<IssueComment[]> {
    return this.comments;
  }
  async createIssueComment(_o: string, _r: string, _n: number, body: string): Promise<void> {
    this.comments.push({ id: this.nextId++, body, author: COMMENT_AUTHOR });
  }
  async updateIssueComment(_o: string, _r: string, id: number, body: string): Promise<void> {
    this.comments.find((c) => c.id === id)!.body = body;
  }
  async deleteIssueComment(_o: string, _r: string, id: number): Promise<void> {
    this.comments = this.comments.filter((c) => c.id !== id);
  }
}

const tree = (name: string) => `${DIR}/${name}.bt.json`;
const before = {
  [tree("combat")]: readTree("combat"),
  [tree("guard")]: readTree("guard"),
  [tree("chatter")]: readTree("chatter"),
};

function withCombatChanged(): FakeGithub {
  const combat = JSON.parse(readTree("combat")) as { children: unknown[] };
  combat.children.push({ type: "wait" });
  return new FakeGithub(
    {
      "merge-base": before,
      // The base branch moved on after the PR was opened; it must not be the "before".
      base: { ...before, [tree("combat")]: "{}" },
      head: { ...before, [tree("combat")]: JSON.stringify(combat) },
    },
    [{ path: tree("combat"), status: "modified" }],
  );
}

describe("renderPullRequestDiffs", () => {
  it("diffs a changed tree from the merge base and names the trees that use it", async () => {
    const result = await renderPullRequestDiffs(withCombatChanged(), REF);
    expect(result.truncated).toBe(0);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toMatchObject({
      path: tree("combat"),
      status: "modified",
      counts: { added: 1, removed: 0, changed: 0 },
      usedBy: ["guard"],
    });
    expect(result.files[0].svg).toContain("<svg");
  });

  it("handles added, deleted and renamed trees", async () => {
    const github = new FakeGithub(
      {
        "merge-base": before,
        head: { [tree("combat")]: before[tree("combat")], [tree("sentry")]: before[tree("guard")], [tree("new")]: '{"type": "wait"}' },
      },
      [
        { path: tree("new"), status: "added" },
        { path: tree("chatter"), status: "removed" },
        { path: tree("sentry"), status: "renamed", previousPath: tree("guard") },
      ],
    );
    const { files } = await renderPullRequestDiffs(github, REF);
    expect(files.map((f) => [f.status, f.counts])).toEqual([
      ["added", { added: 1, removed: 0, changed: 0 }],
      ["removed", { added: 0, removed: 1, changed: 0 }],
      ["modified", { added: 0, removed: 0, changed: 0 }],
    ]);
  });

  it("reports a file that is not a tree instead of failing", async () => {
    const github = new FakeGithub(
      { "merge-base": before, head: { ...before, [tree("guard")]: "{ not json" } },
      [{ path: tree("guard"), status: "modified" }],
    );
    const { files } = await renderPullRequestDiffs(github, REF);
    expect(files[0].failed).toBe(true);
    expect(files[0].note).toMatch(/^failed to render: invalid JSON/);
    expect(buildMarkdown({ files, truncated: 0 })).toContain("Not drawn: `failed to render: invalid JSON");
  });
});

describe("buildMarkdown", () => {
  it("writes one section per tree with a diagram", async () => {
    const markdown = buildMarkdown(await renderPullRequestDiffs(withCombatChanged(), REF), {
      artifactUrl: "https://example.test/run/1",
    });
    expect(markdown.startsWith(COMMENT_MARKER)).toBe(true);
    expect(markdown).toContain("### `code/datums/ai/trees/combat.bt.json`");
    expect(markdown).toContain("**Modified**: 1 added.");
    expect(markdown).toContain("Also changes `guard`, which uses it as a subtree.");
    expect(markdown).toContain("```mermaid\nflowchart TD");
    expect(markdown).toContain("[this run](https://example.test/run/1)");
  });

  it("makes the verb agree with the number of trees using a subtree", () => {
    const files = [{ path: "combat.bt.json", status: "modified" as const, usedBy: ["guard", "patrol"] }];
    const markdown = buildMarkdown({ files, truncated: 0 });
    expect(markdown).toContain("Also changes `guard`, `patrol`, which use it as a subtree.");
  });

  it("cannot be broken out of by a file name or an error message", () => {
    const markdown = buildMarkdown({
      truncated: 0,
      files: [{ path: "a`b\n# big.bt.json", status: "modified", note: "bad ``` <img>" }],
    });
    expect(markdown).toContain("### `a'b # big.bt.json`");
    expect(markdown).toContain("Not drawn: `bad ''' <img>`");
  });

  it("stops before the comment size limit", async () => {
    const { files } = await renderPullRequestDiffs(withCombatChanged(), REF);
    const many = { files: Array.from({ length: 20 }, () => files[0]), truncated: 2 };
    const markdown = buildMarkdown(many, { maxChars: 4 * files[0].mermaid!.length });
    expect(markdown.length).toBeLessThan(4 * files[0].mermaid!.length);
    expect(markdown).toMatch(/\n\n(19|20) more changed tree\(s\) not shown\./);
  });
});

describe("publishDiffComment", () => {
  it("keeps one comment across runs and removes it when no tree is changed", async () => {
    const github = withCombatChanged();
    const result = await renderPullRequestDiffs(github, REF);
    github.comments.push({ id: 90, body: `${COMMENT_MARKER} written by a user`, author: "someone" });

    await publishDiffComment(github, REF, result);
    await publishDiffComment(github, REF, result);
    const own = github.comments.filter((c) => c.author === COMMENT_AUTHOR);
    expect(own).toHaveLength(1);
    expect(own[0].body).toContain("## Behavior tree diff");

    await publishDiffComment(github, REF, { files: [], truncated: 0 });
    expect(github.comments).toEqual([
      { id: 90, body: `${COMMENT_MARKER} written by a user`, author: "someone" },
    ]);
  });

  it("removes duplicates left by overlapping runs", async () => {
    const github = withCombatChanged();
    const result = await renderPullRequestDiffs(github, REF);
    github.comments.push(
      { id: 1, body: COMMENT_MARKER, author: COMMENT_AUTHOR },
      { id: 2, body: COMMENT_MARKER, author: COMMENT_AUTHOR },
    );
    await publishDiffComment(github, REF, result);
    expect(github.comments.map((c) => c.id)).toEqual([1]);
    expect(github.comments[0].body).toContain("```mermaid");
  });
});
