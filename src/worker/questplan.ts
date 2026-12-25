/**
 * "Plan with Garrett" (docs/quest.md): asks Workers AI for suggested tasks. Rules and parsing live in
 * src/shared/questplan.ts. The repo's file names come from GitHub's public API; when it does not answer, Garrett
 * plans without them.
 */
import { answerText } from './partydraft';
import { codeFiles, parsePlan, type Plan, type PlanInput, planPrompt } from '../shared/questplan';

/** Code file paths on one branch of a public repo, or [] if GitHub does not answer quickly. */
export async function repoFiles(repo: string, branch: string, fetcher: typeof fetch = fetch): Promise<string[]> {
  const ref = branch.split('/').map(encodeURIComponent).join('/');
  try {
    const r = await fetcher(`https://api.github.com/repos/${repo}/git/trees/${ref}?recursive=1`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'ftc-shoptalk' },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return [];
    const body = (await r.json()) as { tree?: { path?: string; type?: string }[] };
    return codeFiles((body.tree ?? []).filter((t) => t.type === 'blob' && t.path).map((t) => t.path!));
  } catch {
    return [];
  }
}

export type Planner = (input: Omit<PlanInput, 'files'>, branch: string) => Promise<Plan | { error: string }>;

export function makePlanner(ai: Ai | undefined, model: string | null, repo: string | undefined, fetcher?: typeof fetch): Planner {
  return async (input, branch) => {
    if (!ai || !model) return { error: 'Garrett needs the AI summarizer, which is off for this team.' };
    const files = repo ? await repoFiles(repo, branch, fetcher) : [];
    const { system, user } = planPrompt({ ...input, files });
    try {
      const r = await ai.run(model as never, {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        // gpt-oss thinks before it answers and the thinking counts here; a 5-task plan needs ~1,200 tokens.
        max_tokens: 6000,
        temperature: 0.3,
      } as never);
      return parsePlan(answerText(r), files) ?? { error: 'Garrett’s answer did not come back as a plan. Try again.' };
    } catch {
      return { error: 'Garrett could not be reached just now. Try again in a minute.' };
    }
  };
}
