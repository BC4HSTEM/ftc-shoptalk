import { useEffect, useState } from 'react';
import type { ResolvedConfig } from '../shared/config/schema';

type PublicConfig = Pick<ResolvedConfig, 'team' | 'process' | 'robots' | 'subsystems'>;

export function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => setConfig(data as PublicConfig))
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <main className="center">Could not load team config: {error}</main>;
  if (!config) return <main className="center">Loading…</main>;

  const { process, team, robots } = config;
  return (
    <main>
      <p className="kicker">
        {team.name}
        {team.number ? ` · ${team.program} #${team.number}` : ''}
      </p>
      <h1>{process.title}</h1>
      {process.tagline && <p className="tagline">{process.tagline}</p>}

      <ol className="steps">
        {process.steps.map((s) => (
          <li key={s.id} className="step">
            <span className="tile" style={{ background: s.color }}>
              {s.letter}
            </span>
            <div>
              <h2>{s.name}</h2>
              <p>{s.description}</p>
            </div>
          </li>
        ))}
      </ol>

      <h2 className="robots-title">Robots</h2>
      <ul className="robots">
        {robots.map((r) => (
          <li key={r.id} style={{ borderColor: r.color }}>
            <span className="dot" style={{ background: r.color }} />
            {r.name}
          </li>
        ))}
      </ul>
      <p className="note">Voice and photo capture arrive in milestone 2.</p>
    </main>
  );
}
