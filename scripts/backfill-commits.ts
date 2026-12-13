/**
 * One-time load of the PARTY commits already in a repo (new commits arrive through the GitHub Action).
 *
 *   SHOPTALK_URL=https://your-shoptalk.workers.dev SHOPTALK_INGEST_TOKEN=... \
 *     npx tsx scripts/backfill-commits.ts ~/path/to/season-repo owner/name
 *
 * Sends main first, then each robot's main, then feature branches, so a commit that was synced to several
 * branches is filed under the first one (shared work stays shared). Safe to run again: ShopTalk ignores
 * commits it already has.
 */
import { execFileSync } from 'node:child_process';

const [repoPath, repo] = process.argv.slice(2);
const url = process.env.SHOPTALK_URL;
const token = process.env.SHOPTALK_INGEST_TOKEN;
if (!repoPath || !repo || !url || !token) {
  console.error('Usage: SHOPTALK_URL=... SHOPTALK_INGEST_TOKEN=... npx tsx scripts/backfill-commits.ts <repo path> <owner/name>');
  process.exit(1);
}

const git = (...args: string[]) => execFileSync('git', ['-C', repoPath, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

git('fetch', '--quiet', 'origin');
const remote = git('branch', '-r', '--format=%(refname:short)')
  .split('\n')
  .map((b) => b.trim())
  .filter((b) => b.startsWith('origin/') && !b.endsWith('/HEAD'))
  .map((b) => b.slice('origin/'.length));
const rank = (b: string) => (b === 'main' ? 0 : /^bots\/[^/]+\/main$/.test(b) ? 1 : b.startsWith('bots/') ? 2 : 3);
const branches = remote.filter((b) => rank(b) < 3).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

const RS = '\u001e';
const US = '\u001f';
let totals = { received: 0, stored: 0 };
for (const branch of branches) {
  const log = git('log', '--no-merges', `--format=%H${US}%an${US}%aI${US}%B${RS}`, `origin/${branch}`);
  const commits = log
    .split(RS)
    .map((r) => r.replace(/^\n/, ''))
    .filter(Boolean)
    .map((r) => {
      const [sha, author, timestamp, message] = r.split(US);
      return { sha, author, timestamp, message: message.trim(), url: `https://github.com/${repo}/commit/${sha}` };
    });
  for (let i = 0; i < commits.length; i += 200) {
    const res = await fetch(`${url}/api/ingest/commits`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ repo, branch, commits: commits.slice(i, i + 200) }),
    });
    const body = (await res.json()) as { received?: number; stored?: number; error?: string; errors?: string[] };
    if (!res.ok) throw new Error(`${branch}: HTTP ${res.status} ${body.error ?? body.errors?.join('; ')}`);
    totals = { received: totals.received + (body.received ?? 0), stored: totals.stored + (body.stored ?? 0) };
    console.log(`${branch}: ${body.stored} new of ${body.received}`);
  }
}
console.log(`Done: ${totals.stored} PARTY commits stored (${totals.received} commits read).`);
