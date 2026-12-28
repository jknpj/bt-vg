// Runs on `pull_request`, where a fork PR gets a read-only token and no secrets. So this
// only reads and renders, leaving anything that needs write access to the publish step.
import * as fs from "fs";
import * as path from "path";
import { OctokitGithubClient } from "./github";
import { buildMarkdown, renderPullRequestDiffs } from "./handler";
import { createOctokit, readEventPayload, repoFromEnv, runUrlFromEnv } from "./octokit";

interface PullRequestEvent {
  pull_request: { number: number; base: { sha: string }; head: { sha: string } };
}

/** A job summary may be 1 MiB; this leaves room for what other steps write. */
const MAX_SUMMARY_CHARS = 900000;

export async function runRender(token: string, outDir: string): Promise<void> {
  const { owner, repo } = repoFromEnv();
  const event = readEventPayload<PullRequestEvent>();

  const client = new OctokitGithubClient(
    createOctokit(token) as unknown as ConstructorParameters<typeof OctokitGithubClient>[0],
  );

  const result = await renderPullRequestDiffs(client, {
    owner,
    repo,
    prNumber: event.pull_request.number,
    baseSha: event.pull_request.base.sha,
    headSha: event.pull_request.head.sha,
  });

  fs.mkdirSync(outDir, { recursive: true });
  result.files.forEach((file, index) => {
    if (file.svg) fs.writeFileSync(path.join(outDir, `${index}-${path.basename(file.path)}.svg`), file.svg);
  });

  const markdown = buildMarkdown(result, { artifactUrl: runUrlFromEnv(), maxChars: MAX_SUMMARY_CHARS });
  fs.writeFileSync(path.join(outDir, "diff.md"), markdown);
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile && result.files.length > 0) fs.appendFileSync(summaryFile, markdown + "\n");

  console.log(`rendered ${result.files.length} tree(s) to ${outDir}`);
}
