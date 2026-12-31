// Shared by the recorders: keeps exactly one chain of runs alive.
// 23 Dec 2026: with the database down, every hourly backup run assumed nobody was recording and
// started another chain; 11 recorders re-sending their backlogs kept the database down.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Backup (schedule) runs only: true if this run should take over.
 * An unanswered heartbeat means the database is unreachable, not that nobody is recording,
 * so the run leaves; the next hourly one checks again.
 */
export async function shouldTakeOver(heartbeatAge: () => Promise<number | null | undefined>, maxAgeS: number, log: (...a: unknown[]) => void, waitMs = 20_000): Promise<boolean> {
  for (let i = 0; i < 4; i++) {
    const age = await heartbeatAge();
    if (age !== undefined) {
      if (age !== null && age < maxAgeS) { log(`a recorder is already live (${age}s) — exiting`); return false; }
      log(`backup run taking over (last write ${age ?? "never"}s ago)`);
      return true;
    }
    if (i < 3) await sleep(waitMs);
  }
  log("database unreachable — not starting another recorder");
  return false;
}

/**
 * True if a newer run of this workflow is already recording, so this one must not hand off
 * (extra chains die out by themselves). Runs under 3 min old don't count: backup runs that are
 * about to exit look the same. If GitHub can't be asked, hand off: a duplicate beats a gap.
 */
export async function newerRunExists(o: { repo: string; token: string; workflow: string; runId: number; branch: string }, now = Date.now()): Promise<boolean> {
  try {
    const r = await fetch(`https://api.github.com/repos/${o.repo}/actions/workflows/${o.workflow}/runs?status=in_progress&branch=${encodeURIComponent(o.branch)}&per_page=50`, {
      headers: { Authorization: `Bearer ${o.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    });
    if (!r.ok) return false;
    const j = (await r.json()) as { workflow_runs?: { id: number; run_started_at: string }[] };
    return (j.workflow_runs ?? []).some((x) => x.id > o.runId && now - Date.parse(x.run_started_at) > 3 * 60_000);
  } catch { return false; }
}
