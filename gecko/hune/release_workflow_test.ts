// SPDX-License-Identifier: MPL-2.0
//
// Contract checks of the release workflows (docs/releases.md): the release
// key and the R2 keys are read only by jobs in the environment "release"
// (after approval), the update test that needs a signed build runs there
// after signing, the rollout workflow has its own concurrency group and
// runs only from main or release/*, the upstream watch never opens a pull
// request twice for one Floorp release, and a checkout keeps credentials
// only in a job that pushes. The YAML is read as text, job by job; GitHub's
// own behaviour (approval, the environment's branch policy) is set with
// `gh api` (docs/releases.md, "Setup") and seen only on GitHub.
//
//   deno test -A hune/release_workflow_test.ts

import { assert, assertEquals, assertNotEquals } from "@std/assert";

const DIR = new URL("../../.github/workflows/", import.meta.url);
const WORKFLOWS = ["release.yml", "release-rollout.yml", "upstream-watch.yml"];
const SECRETS = [
  "HUNE_RELEASE_KEY",
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
];

function read(name: string): string {
  return Deno.readTextFileSync(new URL(name, DIR)).replaceAll("\r\n", "\n");
}

/** The jobs of a workflow: id and text, split at the two-space indent. */
function jobs(text: string): Map<string, string> {
  const lines = text.split("\n");
  const start = lines.indexOf("jobs:");
  assert(start >= 0, "no jobs:");
  const out = new Map<string, string>();
  let id = "";
  for (const line of lines.slice(start + 1)) {
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (m) {
      id = m[1];
      out.set(id, "");
    } else if (id && !/^\s*#/.test(line)) {
      out.set(id, `${out.get(id)}${line}\n`); // comments left out
    }
  }
  return out;
}

/** The steps of a job, split at "      - ". */
function steps(job: string): string[] {
  return job.split(/\n(?= {6}- )/).slice(1);
}

function concurrencyGroup(text: string): string {
  return /^concurrency:\n {2}group: (\S+)$/m.exec(text)?.[1] ?? "";
}

Deno.test("release secrets are read only in the environment release", () => {
  for (const name of WORKFLOWS) {
    for (const [id, job] of jobs(read(name))) {
      const used = SECRETS.filter((s) => job.includes(`secrets.${s}`));
      if (!used.length) continue;
      assert(
        /^ {4}environment: release$/m.test(job),
        `${name}: job ${id} reads ${
          used.join(", ")
        } outside the environment release`,
      );
    }
  }
  // Nothing at the workflow level either (it would reach every job).
  for (const name of WORKFLOWS) {
    const head = read(name).split("\njobs:\n")[0];
    for (const s of SECRETS) assert(!head.includes(`secrets.${s}`), name);
  }
});

Deno.test("release: signing, then the N-1 update test, then publishing, in one approved job", () => {
  const all = jobs(read("release.yml"));
  const signing = [...all].filter(([, job]) =>
    job.includes("hune/release.ts sign")
  );
  assertEquals(signing.length, 1, "one job signs");
  const [id, job] = signing[0];
  assert(/^ {4}environment: release$/m.test(job), `${id} is not approved`);
  const order = [
    "hune/release.ts sign",
    "hune/update-smoke.ts",
    "aws s3 sync",
    "--draft=false",
    '"s3://$R2_BUCKET/updates/hune-release.json"', // the manifest, last
  ].map((s) => job.indexOf(s));
  assert(order.every((i) => i >= 0), `${id}: ${order}`);
  assertEquals([...order].sort((a, b) => a - b), order, `${id}: order`);
  // The key reaches the signing step only.
  const withKey = steps(job).filter((s) =>
    s.includes("secrets.HUNE_RELEASE_KEY")
  );
  assert(withKey.every((s) => !s.includes("update-smoke")));
  // No other job runs the update test or signs.
  for (const [other, text] of all) {
    if (other === id) continue;
    assert(!text.includes("update-smoke.ts"), other);
    assert(!text.includes("release.ts sign"), other);
  }
});

Deno.test("rollout: own concurrency group, main or release/* only, approved", () => {
  const rollout = read("release-rollout.yml");
  const release = read("release.yml");
  assertEquals(concurrencyGroup(release), "release");
  assertEquals(concurrencyGroup(rollout), "release-rollout");
  assertNotEquals(concurrencyGroup(rollout), concurrencyGroup(release));
  const job = jobs(rollout).get("rollout") ?? "";
  assert(/^ {4}environment: release$/m.test(job));
  assert(job.includes("github.ref == 'refs/heads/main'"));
  assert(job.includes("startsWith(github.ref, 'refs/heads/release/')"));
});

Deno.test("upstream watch: a closed pull request is not opened again", () => {
  const job = jobs(read("upstream-watch.yml")).get("bump") ?? "";
  const list = job.indexOf(
    'gh pr list --repo "$GITHUB_REPOSITORY" --state all --head "$BRANCH"',
  );
  assert(list >= 0, "gh pr list --state all --head");
  assert(list < job.indexOf("gh pr create"));
  assert(list < job.indexOf("git push"));
});

Deno.test("checkouts keep credentials only in a job that pushes", () => {
  for (const name of WORKFLOWS) {
    for (const [id, job] of jobs(read(name))) {
      for (const step of steps(job)) {
        if (!step.includes("uses: actions/checkout@")) continue;
        if (step.includes("persist-credentials: false")) continue;
        assert(
          /\bgit (-C \S+ )?push\b/.test(job),
          `${name}: job ${id} keeps checkout credentials but never pushes`,
        );
      }
    }
  }
});
