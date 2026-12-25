import { useState } from 'react';
import { errorText, lockMentor, type Me, type PublicConfig } from '../api';
import { navigate } from '../router';
import type { QuestStatus } from '../../shared/quest';

export const STATUS_LABELS: Record<QuestStatus, string> = {
  self: 'Side quest',
  proposed: 'Waiting for a mentor',
  open: 'Open',
  declined: 'Not yet: see the note',
  done: 'Done',
  archived: 'Archived',
};

export function StatusPill({ status }: { status: QuestStatus }) {
  return <span className={`pill pill-${status}`}>{STATUS_LABELS[status]}</span>;
}

/** The step tile for a process letter (P, A, …) in the team's own colors. */
export function StepTile({ config, index }: { config: PublicConfig; index: number }) {
  const step = config.process.steps[index];
  if (!step) return null;
  return (
    <span className="mini-tile" style={{ background: step.color }} title={step.name}>
      {step.letter}
    </span>
  );
}

/** Opens the PIN screen, then comes back here. */
export const signInHere = () => navigate(`/unlock?back=${encodeURIComponent(location.pathname)}`);

/**
 * Who's at the keyboard. Dev computers are shared, so this stays on every quest screen: the name of the person whose
 * PIN is on, and a quick way to hand the keyboard to someone else.
 */
export function KeyboardBar({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const lock = () => lockMentor().then(onChanged, (e) => setError(errorText(e)));
  if (me.role === 'mentor') {
    return (
      <p className="keyboard mentor">
        Mentor mode. <button className="link" onClick={() => void lock()}>Lock</button>
      </p>
    );
  }
  if (!me.person) {
    return (
      <p className="keyboard">
        Who’s at the keyboard? <button onClick={signInHere}>Sign in with your PIN</button>
        <span className="hint"> You can look around without signing in.</span>
      </p>
    );
  }
  return (
    <p className="keyboard">
      At the keyboard: <strong>{me.person.name}</strong> ·{' '}
      <button className="link" onClick={signInHere}>Switch person</button> ·{' '}
      <button className="link" onClick={() => void lock()}>Sign out</button>
      {error && <span className="error"> {error}</span>}
    </p>
  );
}

/** A branch name with a copy button: students paste it into SourceTree or the terminal. */
export function BranchName({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="branch">
      <code>{name}</code>
      <button
        className="link"
        onClick={() =>
          void navigator.clipboard?.writeText(name).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}

const COPY_ICON = 'M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z';
const TICK_ICON = 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z';

/** Commands to type, in a box with a copy icon in its corner, like most code sites. */
export function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-block">
      <pre>{code}</pre>
      <button
        type="button"
        className="code-copy"
        aria-label={copied ? 'Copied' : 'Copy'}
        title={copied ? 'Copied' : 'Copy'}
        onClick={() =>
          void navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d={copied ? TICK_ICON : COPY_ICON} fill="currentColor" />
        </svg>
        {copied && <span>Copied</span>}
      </button>
    </div>
  );
}
