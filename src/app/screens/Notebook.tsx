import { useEffect, useState } from 'react';
import { api, errorText, type PublicConfig } from '../api';
import { describeMeasurement, verdict } from '../../shared/measurements';
import type { FieldElementDay, MechanismDay, NotebookDay, NotebookEntry, NotebookMeasurement } from '../../shared/notebook';
import { navigate } from '../router';

type Season = { id: string; name: string };
const SECTION_LABELS: Record<string, string> = { problem: 'Problem', did: 'Did', result: 'Result', next: 'Next', rootCause: 'Root cause' };

/** The documentation notebook: season → practice day → robot → mechanism, each with Dev and Build. */
export function Notebook({ config }: { config: PublicConfig }) {
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [season, setSeason] = useState<string | null>(null);
  const [days, setDays] = useState<NotebookDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ current: string; seasons: Season[] }>('/api/seasons').then((r) => {
      setSeasons(r.seasons);
      setSeason(r.current);
    }, (e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    if (!season) return;
    setDays(null);
    api<{ days: NotebookDay[] }>(`/api/notebook?season=${season}`).then((r) => setDays(r.days), (e) => setError(errorText(e)));
  }, [season]);

  return (
    <main className="notebook">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <p className="kicker">{config.team.name}</p>
      <h1>Notebook</h1>
      <div className="notebook-bar">
        <select value={season ?? ''} onChange={(e) => setSeason(e.target.value)} aria-label="Season">
          {seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id}{s.name !== s.id ? ` · ${s.name}` : ''}
            </option>
          ))}
        </select>
        <span className="links">
          {config.robots.map((r) => (
            <button key={r.id} className="link" onClick={() => navigate(`/notebook/${r.id}`)} style={{ color: r.color }}>
              {r.name} details
            </button>
          ))}
        </span>
      </div>
      {season && (
        <p className="export-links">
          Export {season}:{' '}
          <a href={`/api/export/notebook.md?season=${season}`} download>Markdown (Docs, Canva)</a>
          {' · '}
          <a href={`/api/export/notebook.csv?season=${season}`} download>CSV (Sheets)</a>
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {days === null && !error && <p>Loading…</p>}
      {days?.length === 0 && <p>No entries in this season yet.</p>}
      {days?.map((d) => <Day key={d.date} day={d} config={config} />)}
    </main>
  );
}

function Day({ day, config }: { day: NotebookDay; config: PublicConfig }) {
  const date = new Date(`${day.date}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  return (
    <article className="nb-day">
      <h2>{date}</h2>
      <p className="nb-overview">{day.overview}</p>
      <div className="chips">
        {day.steps.map((s) => {
          const step = config.process.steps.find((p) => p.id === s.stepId);
          return (
            <span key={s.stepId} className="mini-tile wide" style={{ background: step?.color }} title={step?.name}>
              {s.letter} ×{s.count}
            </span>
          );
        })}
      </div>
      {day.robots.map((r) => {
        const color = config.robots.find((x) => x.id === r.robotId)?.color ?? '#8a96ad';
        return (
          <section key={r.robotId ?? 'shared'} className="nb-robot" style={{ borderColor: color }}>
            <h3 style={{ color }}>{r.name}</h3>
            {r.mechanisms.map((m) => <Mechanism key={m.subsystemId ?? 'general'} mech={m} config={config} />)}
          </section>
        );
      })}
      {day.field.length > 0 && <FieldBuild field={day.field} config={config} />}
    </article>
  );
}

function Mechanism({ mech, config }: { mech: MechanismDay; config: PublicConfig }) {
  return (
    <div className="nb-mech">
      <h4>{mech.name}</h4>
      <div className="nb-tracks">
        <Track title="Dev (code)" entries={mech.dev} config={config} />
        <Track title="Build (hardware)" entries={mech.build} config={config} />
      </div>
    </div>
  );
}

function Track({ title, entries, config }: { title: string; entries: NotebookEntry[]; config: PublicConfig }) {
  return (
    <div className="nb-track">
      <h5 className="label">{title}</h5>
      {entries.length === 0 && <p className="hint">Nothing logged</p>}
      <ul>
        {entries.map((e) => {
          const step = config.process.steps.find((s) => s.id === e.stepId);
          const time = new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          return (
            <li key={e.kind === 'commit' ? e.sha : e.id}>
              <span className="mini-tile" style={{ background: step?.color }} title={step?.name}>{step?.letter}</span>
              <div>
                {e.kind === 'commit' ? (
                  <>
                    <strong>{e.summary}</strong>
                    <dl>
                      {Object.entries(e.sections).map(([k, v]) => (
                        <div key={k}>
                          <dt>{SECTION_LABELS[k] ?? k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                    <small>
                      {time} · {e.author} · code commit
                      {e.url && (
                        <>
                          {' · '}
                          <a href={e.url} target="_blank" rel="noreferrer">{e.sha.slice(0, 7)}</a>
                        </>
                      )}
                    </small>
                  </>
                ) : e.kind === 'measurement' ? (
                  <MeasurementLine m={e} time={time} />
                ) : (
                  <>
                    {e.transcript && <p className="said">“{e.transcript}”</p>}
                    {e.note && <p>{e.note}</p>}
                    {e.hasAudio && !e.transcript && <p className="hint">Voice note not transcribed yet</p>}
                    <small>
                      {time} · {e.author}
                      {e.photoCount ? ` · 📷×${e.photoCount}` : ''}
                    </small>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function MeasurementLine({ m, time }: { m: NotebookMeasurement; time: string }) {
  const v = verdict(m.value, m.target, m.tolerance);
  return (
    <>
      <p>
        📏 <strong>{m.what}</strong>: {describeMeasurement(m)} {v && <span className={`verdict ${v}`}>{v === 'pass' ? '✓' : '✗'}</span>}
      </p>
      {(m.method || m.source) && <p className="hint">{[m.method && `How: ${m.method}`, m.source && `Target from: ${m.source}`].filter(Boolean).join(' · ')}</p>}
      {m.note && <p>{m.note}</p>}
      <small>
        {time} · {m.author} · measurement
      </small>
    </>
  );
}

/** The team's practice field, element by element, checked against the manual's numbers. */
function FieldBuild({ field, config }: { field: FieldElementDay[]; config: PublicConfig }) {
  return (
    <section className="nb-robot" style={{ borderColor: '#c9d3e6' }}>
      <h3>Field build</h3>
      {field.map((f) => (
        <div key={f.element} className="nb-mech">
          <h4>{f.element[0].toUpperCase() + f.element.slice(1)}</h4>
          <div className="nb-track">
            <ul>
              {f.measurements.map((m) => {
                const step = config.process.steps.find((s) => s.id === m.stepId);
                return (
                  <li key={m.id}>
                    <span className="mini-tile" style={{ background: step?.color ?? '#2a3958' }}>{step?.letter ?? '📏'}</span>
                    <div>
                      <MeasurementLine m={m} time={new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ))}
    </section>
  );
}
