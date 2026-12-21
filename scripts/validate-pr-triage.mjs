import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { validateDefaultBranchRuns } from "./validate-default-branch-runs.mjs";
import { validateDottoreReadiness } from "./validate-dottore-readiness.mjs";

function extractNamedStep(workflow, stepName) {
  const marker = `      - name: ${stepName}\n`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, `Missing workflow step: ${stepName}`);

  const contentStart = start + marker.length;
  const nextStep = workflow.indexOf("\n      - ", contentStart);
  const nextJobMatch = workflow.slice(contentStart).match(/\n  [A-Za-z_][A-Za-z0-9_-]*:\s*\n/u);
  const nextJob = nextJobMatch?.index === undefined ? -1 : contentStart + nextJobMatch.index;
  const boundaries = [nextStep, nextJob].filter((boundary) => boundary !== -1);
  const end = boundaries.length > 0 ? Math.min(...boundaries) : undefined;

  return workflow.slice(start, end).trimEnd();
}

function extractJob(workflow, jobId) {
  const marker = `  ${jobId}:\n`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, `Missing workflow job: ${jobId}`);

  const contentStart = start + marker.length;
  const nextJobMatch = workflow.slice(contentStart).match(/\n  [A-Za-z_][A-Za-z0-9_-]*:\s*\n/u);
  const end = nextJobMatch?.index === undefined ? undefined : contentStart + nextJobMatch.index;
  return workflow.slice(start, end).trimEnd();
}

export async function validatePullRequestTriage() {
  validateDottoreReadiness();
  await validateDefaultBranchRuns();
  const triageWorkflow = readFileSync(new URL("../.github/workflows/pull-request-triage.yml", import.meta.url), "utf8");
  const reviewSignal = readFileSync(
    new URL("../.github/workflows/owner-approval-review-signal.yml", import.meta.url),
    "utf8",
  );
  const reviewEvaluator = readFileSync(
    new URL("../.github/workflows/owner-approval-review.yml", import.meta.url),
    "utf8",
  );
  const approvalEvaluator = readFileSync(new URL("./evaluate-owner-approval.mjs", import.meta.url), "utf8");
  const codeOwners = readFileSync(new URL("../.github/CODEOWNERS", import.meta.url), "utf8");
  const codeqlWorkflow = readFileSync(new URL("../.github/workflows/codeql.yml", import.meta.url), "utf8");
  const triggersSectionStart = triageWorkflow.indexOf("\non:\n");
  const triggersSectionEnd = triageWorkflow.indexOf("\nconcurrency:\n", triggersSectionStart);
  const jobsSectionStart = triageWorkflow.indexOf("\njobs:\n");

  assert.notEqual(triggersSectionStart, -1, "Missing workflow trigger section");
  assert.notEqual(triggersSectionEnd, -1, "Missing end of workflow trigger section");
  assert.notEqual(jobsSectionStart, -1, "Missing workflow jobs section");
  assert.equal(
    triageWorkflow.slice(triggersSectionStart + 1, triggersSectionEnd),
    "on:\n  pull_request_target:\n    types: [opened, reopened, edited, synchronize, ready_for_review]\n    branches: [staging, main]\n",
  );

  const jobIds = [
    ...triageWorkflow.slice(jobsSectionStart + "\njobs:\n".length).matchAll(/^  ([A-Za-z_][A-Za-z0-9_-]*):\s*$/gmu),
  ].map((match) => match[1]);
  assert.ok(jobIds.includes("branch-policy"));
  assert.ok(jobIds.includes("owner-approval"));
  assert.ok(jobIds.includes("template-check"));
  assert.doesNotMatch(triageWorkflow, /pull_request_review|github\.event\.review/u);

  const [policyEnvironment, policyBody] = extractNamedStep(triageWorkflow, "Validate pull request target").split(
    "        run: |\n",
  );
  assert.equal(
    policyEnvironment,
    [
      "      - name: Validate pull request target",
      "        env:",
      "          AUTHOR_LOGIN: ${{ github.event.pull_request.user.login }}",
      "          BASE_REF: ${{ github.event.pull_request.base.ref }}",
      "          HEAD_REF: ${{ github.event.pull_request.head.ref }}",
      "          HEAD_REPO: ${{ github.event.pull_request.head.repo.full_name }}",
      "          REPOSITORY: ${{ github.repository }}",
      "",
    ].join("\n"),
  );
  assert.deepEqual([...new Set([...policyBody.matchAll(/\$\{?([A-Z][A-Z0-9_]*)/gu)].map((match) => match[1]))].sort(), [
    "AUTHOR_LOGIN",
    "BASE_REF",
    "HEAD_REF",
    "HEAD_REPO",
    "REPOSITORY",
  ]);

  // This trusted workflow runs on Ubuntu; execute its real Bash policy where Bash is native.
  if (process.platform !== "win32") {
    const policy = policyBody
      .split("\n")
      .map((line) => line.slice(10))
      .join("\n");
    for (const [name, overrides, expected] of [
      ["staging contribution", { BASE_REF: "staging", AUTHOR_LOGIN: "contributor" }, 0],
      ["staging fork", { BASE_REF: "staging", HEAD_REPO: "contributor/fork" }, 0],
      ["owner staging promotion", { HEAD_REF: "staging" }, 0],
      ["owner same-repository hotfix", {}, 0],
      ["owner ordinary branch", { HEAD_REF: "fix/example" }, 1],
      ["outsider hotfix", { AUTHOR_LOGIN: "contributor" }, 1],
      ["member hotfix", { AUTHOR_LOGIN: "another-maintainer" }, 1],
      ["owner hotfix from fork", { HEAD_REPO: "SpicyMarinara/fork" }, 1],
      ["owner staging from fork", { HEAD_REF: "staging", HEAD_REPO: "SpicyMarinara/fork" }, 1],
      ["outsider staging promotion", { HEAD_REF: "staging", AUTHOR_LOGIN: "contributor" }, 1],
      ["unrelated target", { BASE_REF: "development" }, 1],
      ["non-prefix branch", { HEAD_REF: "hotfix" }, 1],
    ]) {
      const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", policy], {
        encoding: "utf8",
        timeout: 5_000,
        env: {
          PATH: process.env.PATH,
          BASE_REF: "main",
          AUTHOR_LOGIN: "SpicyMarinara",
          HEAD_REF: "hotfix/example",
          HEAD_REPO: "Pasta-Devs/Marinara-Agents",
          REPOSITORY: "Pasta-Devs/Marinara-Agents",
          ...overrides,
        },
      });
      assert.equal(result.status, expected, `${name}: ${result.stderr || result.stdout}`);
    }
  }

  const ownerApprovalJob = extractJob(triageWorkflow, "owner-approval");
  assert.match(ownerApprovalJob, /if: github\.event\.pull_request\.base\.ref == 'staging'/u);
  assert.match(ownerApprovalJob, /statuses: write/u);
  assert.match(ownerApprovalJob, /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/u);
  assert.match(ownerApprovalJob, /PASTA_DEVS_MEMBERS_TOKEN/u);
  assert.match(ownerApprovalJob, /run: node scripts\/evaluate-owner-approval\.mjs/u);
  assert.doesNotMatch(ownerApprovalJob, /github\.event\.pull_request\.head/u);

  assert.match(reviewSignal, /on:\n  pull_request_review:\n    types: \[submitted, edited, dismissed\]/u);
  assert.match(reviewSignal, /permissions: \{\}/u);
  assert.doesNotMatch(reviewSignal, /secrets\.|github\.token|actions\/checkout|PASTA_DEVS_MEMBERS_TOKEN/u);

  assert.match(
    reviewEvaluator,
    /on:\n  workflow_run:\n    workflows: \[Owner Approval Review Signal\]\n    types: \[completed\]/u,
  );
  assert.match(reviewEvaluator, /statuses: write/u);
  assert.match(reviewEvaluator, /ref: \$\{\{ github\.event\.repository\.default_branch \}\}/u);
  assert.match(reviewEvaluator, /GET \/repos\/\{owner\}\/\{repo\}\/commits\/\{commit_sha\}\/pulls/u);
  assert.match(reviewEvaluator, /commit_sha: context\.payload\.workflow_run\.head_sha/u);
  assert.match(reviewEvaluator, /GET \/search\/issues/u);
  assert.match(reviewEvaluator, /type:pr repo:/u);
  assert.match(reviewEvaluator, /candidate\.data\.head\.sha === context\.payload\.workflow_run\.head_sha/u);
  assert.match(reviewEvaluator, /PASTA_DEVS_MEMBERS_TOKEN/u);
  assert.match(reviewEvaluator, /run: node scripts\/evaluate-owner-approval\.mjs/u);
  assert.doesNotMatch(reviewEvaluator, /ref:.*workflow_run|head_repository/u);

  assert.match(approvalEvaluator, /\/orgs\/\$\{encodeURIComponent\(organization\)\}\/memberships\//u);
  assert.match(approvalEvaluator, /\/statuses\/\$\{encodeURIComponent\(headSha\)\}/u);
  // Both approval jobs check out only this script, so anything else it imported would be missing there.
  for (const [, specifier] of approvalEvaluator.matchAll(/\b(?:from|import)\s*\(?\s*["']([^"']+)["']/gu)) {
    assert.match(specifier, /^node:/u, `evaluate-owner-approval.mjs imports ${specifier}; widen both sparse checkouts`);
  }

  const exemptionStep = extractNamedStep(triageWorkflow, "Exempt trusted contributor");
  assert.equal(
    exemptionStep,
    [
      "      - name: Exempt trusted contributor",
      "        if: >-",
      "          github.event.pull_request.author_association == 'MEMBER' ||",
      "          github.event.pull_request.author_association == 'OWNER' ||",
      "          github.event.pull_request.author_association == 'COLLABORATOR'",
      '        run: echo "Trusted contributor; pull request template validation is not required."',
    ].join("\n"),
  );

  assert.match(codeOwners, /^\* @SpicyMarinara$/mu);
  assert.match(codeqlWorkflow, /pull_request:\s*\n\s*branches:\s*\[main, staging\]/u);
}

// Run the same script GitHub executes, with only the calls the freeze is allowed to make.
async function testPullRequestFreeze() {
  const workflow = readFileSync(
    new URL("../.github/workflows/issue-status-from-prs.yml", import.meta.url),
    "utf8",
  ).replace(/\r\n/gu, "\n");
  const source = extractNamedStep(workflow, "Explain the freeze before closing").split("script: |\n")[1];
  assert.ok(source);
  const AsyncFunction = (async () => {}).constructor;
  const run = new AsyncFunction("github", "context", source);
  const repo = { owner: "Pasta-Devs", repo: "example" };
  const context = { repo, payload: { pull_request: { number: 42 }, sender: { login: "someone-else" } } };
  const calls = [];
  let permission = "read";
  let state = "open";
  const comments = [];
  const events = [];
  const github = {
    rest: {
      repos: {
        getCollaboratorPermissionLevel: async (target) => {
          assert.deepEqual(target, { ...repo, username: "author" });
          return { data: { permission } };
        },
      },
      pulls: {
        get: async () => ({ data: { state, user: { login: "author" }, draft: true } }),
        update: async (target) => {
          assert.deepEqual(target, { ...repo, pull_number: 42, state: "closed" });
          calls.push("close");
        },
      },
      issues: {
        listComments: async () => ({ data: comments }),
        listEvents: async (target) => {
          assert.deepEqual(target, { ...repo, issue_number: 42, per_page: 100 });
          return { data: events };
        },
        createComment: async ({ body, ...target }) => {
          assert.deepEqual(target, { ...repo, issue_number: 42 });
          assert.match(body, /Il Dottore/u);
          assert.match(body, /temporary code freeze/iu);
          comments.push({ user: { login: "github-actions[bot]" }, body });
          calls.push("notice");
        },
      },
    },
    paginate: async (method, params) => (await method(params)).data,
  };
  for (permission of ["write", "admin"]) await run(github, context);
  state = "closed";
  permission = "read";
  await run(github, context);
  state = "open";
  events.push({ event: "reopened" });
  await run(github, context);
  events.pop();
  permission = undefined;
  await assert.rejects(run(github, context), /permission/iu);
  permission = "read";
  const post = github.rest.issues.createComment;
  github.rest.issues.createComment = async () => {
    throw new Error("Cannot post");
  };
  await assert.rejects(run(github, context), /Cannot post/u);
  assert.deepEqual(calls, []);
  // If a maintainer reopens the PR during the notice, the pending job must leave it alone.
  github.rest.issues.createComment = async (target) => {
    await post(target);
    events.push({ event: "reopened" });
  };
  await run(github, context);
  assert.deepEqual(calls, ["notice"]);
  comments.length = 0;
  calls.length = 0;
  events.length = 0;
  github.rest.issues.createComment = post;
  const close = github.rest.pulls.update;
  github.rest.pulls.update = async () => {
    throw new Error("Cannot close");
  };
  await assert.rejects(run(github, context), /Cannot close/u);
  assert.deepEqual(calls, ["notice"]);
  // A retry reuses the bot's notice, never a contributor's imitation.
  github.rest.pulls.update = close;
  permission = "none";
  await run(github, context);
  assert.deepEqual(calls, ["notice", "close"]);
  comments[0].user.login = "author";
  await run(github, context);
  assert.deepEqual(calls.slice(-2), ["notice", "close"]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await testPullRequestFreeze();
  await validatePullRequestTriage();
  console.info("Pull request workflow gates are stable and use a trusted token-backed staging approval status.");
}
