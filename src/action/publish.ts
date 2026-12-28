// Runs on `workflow_run`, which executes the base repository's workflow with write
// access even when the PR came from a fork. Nothing the PR's own run produced is read:
// its artifact could hold anything, so the diff is drawn again here from the API.
import { OctokitGithubClient } from "./github";
import { publishDiffComment, renderPullRequestDiffs } from "./handler";
import { createOctokit, readEventPayload, repoFromEnv } from "./octokit";

interface WorkflowRunEvent {
  workflow_run: {
    html_url: string;
    head_sha: string;
    head_branch: string | null;
    head_repository: { owner: { login: string } } | null;
  };
}

export async function runPublish(token: string): Promise<void> {
  const { owner, repo } = repoFromEnv();
  const run = readEventPayload<WorkflowRunEvent>().workflow_run;
  if (!run.head_branch || !run.head_repository) {
    console.log("the triggering run has no head branch, nothing to publish");
    return;
  }

  const client = new OctokitGithubClient(
    createOctokit(token) as unknown as ConstructorParameters<typeof OctokitGithubClient>[0],
  );
  const head = `${run.head_repository.owner.login}:${run.head_branch}`;
  const pull = await client.findOpenPullRequest(owner, repo, head, run.head_sha);
  if (!pull) {
    // Closed, or pushed to again; the run for the newer commit will comment.
    console.log(`no open pull request from ${head} at ${run.head_sha}, nothing to publish`);
    return;
  }

  const ref = { owner, repo, prNumber: pull.number, baseSha: pull.baseSha, headSha: pull.headSha };
  const result = await renderPullRequestDiffs(client, ref);
  await publishDiffComment(client, ref, result, { artifactUrl: run.html_url });
  console.log(`published the diff of ${result.files.length} tree(s) on #${pull.number}`);
}
