import { useEffect, useState } from 'react';
import { api, errorText, type PublicConfig } from '../api';
import type { MechanismDetail } from '../../shared/profiles';
import { navigate } from '../router';

type Reply = { source: { branch: string; sha: string | null; updatedAt: string } | null; notes?: string | null; mechanisms: MechanismDetail[] };

/** "Mechanism details" for one robot, read from its Robot Workbench profile in the season repo. */
export function MechanismDetails({ config, robotId }: { config: PublicConfig; robotId: string }) {
  const robot = config.robots.find((r) => r.id === robotId);
  const [data, setData] = useState<Reply | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Reply>(`/api/robots/${robotId}/mechanisms`).then(setData, (e) => setError(errorText(e)));
  }, [robotId]);

  if (!robot) return <main className="center">Unknown robot "{robotId}".</main>;
  return (
    <main className="notebook">
      <button className="link" onClick={() => navigate('/notebook')}>‹ Notebook</button>
      <h1 style={{ color: robot.color }}>{robot.name}</h1>
      <p className="kicker">Mechanism details</p>
      {error && <p className="error">{error}</p>}
      {data && !data.source && (
        <p>No robot profile yet. It arrives from the season repo (robot-profiles/{robotId}.json) on the next push to bots/{robotId}/main.</p>
      )}
      {data?.source && (
        <p className="note">
          From robot-profiles/{robotId}.json on {data.source.branch}
          {data.source.sha ? ` (${data.source.sha.slice(0, 7)})` : ''}, updated {new Date(`${data.source.updatedAt}Z`).toLocaleString()}. Change it in the Robot Workbench.
        </p>
      )}
      {data?.notes && <p className="hint">{data.notes}</p>}
      <div className="mech-grid">
        {data?.mechanisms.map((m) => {
          const sub = config.subsystems.find((s) => s.id === m.subsystemId);
          const title = m.type === 'localizer' ? 'Odometry' : m.type === 'balls' ? 'Game pieces' : (sub?.name ?? m.name);
          const hardwareName = m.type !== 'balls' && m.name.toLowerCase() !== title.toLowerCase() ? `"${m.name}" · ` : '';
          return (
            <section key={`${m.type}:${m.name}`} className="mech-card">
              <h3>
                {title} <small>{hardwareName}{m.type}</small>
              </h3>
              <table>
                <tbody>
                  {m.facts.map(([k, v]) => (
                    <tr key={k}>
                      <th>{k}</th>
                      <td>{v.startsWith('#') && v.length === 7 ? <span className="swatch" style={{ background: v }} /> : null}{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {m.notes && <p className="hint">{m.notes}</p>}
            </section>
          );
        })}
      </div>
    </main>
  );
}
