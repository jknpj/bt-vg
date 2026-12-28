export interface ChangedFile {
  path: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  /** Where a renamed file was before. */
  previousPath?: string;
}

export interface IssueComment {
  id: number;
  body: string;
  /** Login of the account that wrote it. */
  author: string;
}

export interface OpenPullRequest {
  number: number;
  baseSha: string;
  headSha: string;
}

export interface GithubClient {
  listChangedBtJsonFiles(owner: string, repo: string, prNumber: number): Promise<ChangedFile[]>;
  fetchFileAtRef(owner: string, repo: string, filePath: string, ref: string): Promise<string | null>;
  /** Paths of the files directly inside a directory; empty when it does not exist. */
  listDirectory(owner: string, repo: string, dir: string, ref: string): Promise<string[]>;
  /** The commit a pull request's changes are measured from. */
  mergeBase(owner: string, repo: string, baseSha: string, headSha: string): Promise<string>;
  /** The open pull request made from `head` ("owner:branch") whose newest commit is `headSha`. */
  findOpenPullRequest(
    owner: string,
    repo: string,
    head: string,
    headSha: string,
  ): Promise<OpenPullRequest | null>;
  listIssueComments(owner: string, repo: string, issueNumber: number): Promise<IssueComment[]>;
  createIssueComment(owner: string, repo: string, issueNumber: number, body: string): Promise<void>;
  updateIssueComment(owner: string, repo: string, commentId: number, body: string): Promise<void>;
  deleteIssueComment(owner: string, repo: string, commentId: number): Promise<void>;
}

interface PullSummary {
  number: number;
  base: { sha: string };
  head: { sha: string };
}

interface OctokitLike {
  paginate<T>(method: unknown, params: Record<string, unknown>): Promise<T[]>;
  rest: {
    pulls: {
      listFiles: unknown;
      list: unknown;
    };
    issues: {
      listComments: unknown;
      createComment(params: {
        owner: string;
        repo: string;
        issue_number: number;
        body: string;
      }): Promise<unknown>;
      updateComment(params: {
        owner: string;
        repo: string;
        comment_id: number;
        body: string;
      }): Promise<unknown>;
      deleteComment(params: { owner: string; repo: string; comment_id: number }): Promise<unknown>;
    };
    repos: {
      getContent(params: {
        owner: string;
        repo: string;
        path: string;
        ref: string;
      }): Promise<{ data: unknown }>;
      compareCommitsWithBasehead(params: {
        owner: string;
        repo: string;
        basehead: string;
      }): Promise<{ data: { merge_base_commit?: { sha?: string } } }>;
    };
  };
}

function isNotFound(err: unknown): boolean {
  return (err as { status?: number }).status === 404;
}

/** Real GithubClient backed by an authenticated Octokit instance. */
export class OctokitGithubClient implements GithubClient {
  constructor(private readonly octokit: OctokitLike) {}

  async listChangedBtJsonFiles(owner: string, repo: string, prNumber: number): Promise<ChangedFile[]> {
    const files = await this.octokit.paginate<{
      filename: string;
      status: string;
      previous_filename?: string;
    }>(
      this.octokit.rest.pulls.listFiles,
      { owner, repo, pull_number: prNumber, per_page: 100 },
    );
    return files
      .filter((f) => f.filename.endsWith(".bt.json"))
      .map((f) => ({
        path: f.filename,
        status: f.status as ChangedFile["status"],
        ...(f.previous_filename && { previousPath: f.previous_filename }),
      }));
  }

  async fetchFileAtRef(owner: string, repo: string, filePath: string, ref: string): Promise<string | null> {
    let data: unknown;
    try {
      ({ data } = await this.octokit.rest.repos.getContent({ owner, repo, path: filePath, ref }));
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
    if (!data || typeof data !== "object" || !("content" in data) || (data as { type?: string }).type !== "file") {
      throw new Error(`${filePath}@${ref} did not resolve to a single file`);
    }
    return Buffer.from((data as { content: string }).content, "base64").toString("utf8");
  }

  async listDirectory(owner: string, repo: string, dir: string, ref: string): Promise<string[]> {
    let data: unknown;
    try {
      ({ data } = await this.octokit.rest.repos.getContent({ owner, repo, path: dir, ref }));
    } catch (err) {
      if (isNotFound(err)) return [];
      throw err;
    }
    if (!Array.isArray(data)) return [];
    return (data as Array<{ type?: string; path?: string }>)
      .filter((entry) => entry.type === "file" && typeof entry.path === "string")
      .map((entry) => entry.path!);
  }

  async mergeBase(owner: string, repo: string, baseSha: string, headSha: string): Promise<string> {
    const { data } = await this.octokit.rest.repos.compareCommitsWithBasehead({
      owner,
      repo,
      basehead: `${baseSha}...${headSha}`,
    });
    return data.merge_base_commit?.sha ?? baseSha;
  }

  async findOpenPullRequest(
    owner: string,
    repo: string,
    head: string,
    headSha: string,
  ): Promise<OpenPullRequest | null> {
    const pulls = await this.octokit.paginate<PullSummary>(this.octokit.rest.pulls.list, {
      owner,
      repo,
      state: "open",
      head,
      per_page: 100,
    });
    const pull = pulls.find((p) => p.head.sha === headSha);
    return pull ? { number: pull.number, baseSha: pull.base.sha, headSha: pull.head.sha } : null;
  }

  async listIssueComments(owner: string, repo: string, issueNumber: number): Promise<IssueComment[]> {
    const comments = await this.octokit.paginate<{
      id: number;
      body?: string;
      user?: { login?: string } | null;
    }>(this.octokit.rest.issues.listComments, {
      owner,
      repo,
      issue_number: issueNumber,
      per_page: 100,
    });
    return comments.map((c) => ({ id: c.id, body: c.body ?? "", author: c.user?.login ?? "" }));
  }

  async createIssueComment(owner: string, repo: string, issueNumber: number, body: string): Promise<void> {
    await this.octokit.rest.issues.createComment({ owner, repo, issue_number: issueNumber, body });
  }

  async updateIssueComment(owner: string, repo: string, commentId: number, body: string): Promise<void> {
    await this.octokit.rest.issues.updateComment({ owner, repo, comment_id: commentId, body });
  }

  async deleteIssueComment(owner: string, repo: string, commentId: number): Promise<void> {
    await this.octokit.rest.issues.deleteComment({ owner, repo, comment_id: commentId });
  }
}
