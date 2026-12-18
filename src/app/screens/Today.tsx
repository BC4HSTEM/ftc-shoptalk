import { useEffect, useState } from 'react';
import type { PublicConfig } from '../api';
import { navigate } from '../router';

type Row = { id: string; robotId: string; subsystemId: string | null; stepId: string; author: string; capturedAt: string; note: string | null; transcript: string | null; hasAudio: number; photoCount: number };

/** Everything the team sent today, grouped by robot. */
export function Today({ config }: { config: PublicConfig }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/captures')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => setRows((d as { captures: Row[] }).captures))
      .catch((e: Error) => setError(navigator.onLine ? e.message : 'Offline. Connect to see today’s notes.'));
  }, []);

  return (
    <main>
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>Today's notes</h1>
      {error && <p className="error">{error}</p>}
      {rows?.length === 0 && <p className="note">Nothing yet today.</p>}
      {config.robots.map((robot) => {
        const mine = rows?.filter((r) => r.robotId === robot.id) ?? [];
        if (!mine.length) return null;
        return (
          <section key={robot.id}>
            {robot.mirrors ? <h3 className="mentor-heading">{robot.name} · mentor code</h3> : <h2 style={{ color: robot.color }}>{robot.name}</h2>}
            <ul className="today">
              {mine.map((r) => {
                const step = config.process.steps.find((s) => s.id === r.stepId);
                return (
                  <li key={r.id}>
                    <span className="mini-tile" style={{ background: step?.color }}>{step?.letter}</span>
                    <div>
                      <small>
                        {new Date(r.capturedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {r.author}
                        {r.subsystemId && ` · ${r.subsystemId}`}
                        {r.hasAudio ? ' · 🎙' : ''}
                        {r.photoCount ? ` · 📷×${r.photoCount}` : ''}
                      </small>
                      {r.transcript && <p className="said">“{r.transcript}”</p>}
                      {r.note && <p>{r.note}</p>}
                      {r.hasAudio && !r.transcript ? <p className="hint">Voice note still being transcribed on the phone</p> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </main>
  );
}
