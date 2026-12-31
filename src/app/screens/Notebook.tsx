import { AREA_NAMES, ROW_NAMES, STEP_ROWS, areaFor } from '../../shared/rubric';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { monthGrid, monthOf, monthTitle } from '../calendar';
import { api, can, errorText, fetchRoster, getAuthor, type Me, type Person, type PublicConfig } from '../api';
import { describeMeasurement, verdict } from '../../shared/measurements';
import type { FieldElementDay, MechanismDay, NotebookCapture, NotebookDay, NotebookEntry, NotebookMeasurement } from '../../shared/notebook';
import { navigate } from '../router';
import { mentorRobots, teamRobots } from '../../shared/robots';

type Season = { id: string; name: string };
const SECTION_LABELS: Record<string, string> = { problem: 'Problem', did: 'Did', result: 'Result', next: 'Next', rootCause: 'Root cause' };

type Party = NonNullable<Extract<NotebookEntry, { kind: 'capture' }>['party']>;

/** True on a phone that may use the website area (mentor mode, or a personal PIN): shows publish and approve buttons. */
const MentorMode = createContext(false);

/**
 * Whether a note is on the team website. Mentors publish or take it down; everyone sees the badge.
 * Only published notes are public, with only the photos and videos a mentor approved (MediaStrip).
 */
function Publish({ entry }: { entry: Extract<NotebookEntry, { kind: 'capture' }> }) {
  const mentor = useContext(MentorMode);
  const [at, setAt] = useState<string | null>(entry.publishedAt ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!mentor) return at ? <span className="hint"> · on the website</span> : null;
  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ publishedAt: string | null }>(`/api/admin/captures/${entry.id}/publish`, { method: 'PUT', body: { published: !at } });
      setAt(r.publishedAt);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {' · '}
      <button className="link small" disabled={busy} onClick={toggle} title={at ? 'Take this note off the team website' : 'Show this note (first name, words, approved photos and videos) on the team website'}>
        {at ? 'On the website: take down' : 'Publish to website'}
      </button>
      {error && <span className="error"> {error}</span>}
    </>
  );
}

type MediaItem = NonNullable<Extract<NotebookEntry, { kind: 'capture' }>['media']>[number];

/**
 * A note's photos and videos, for the team (tap to open or play). Mentors approve each one: the team website
 * shows a note's approved photos and videos once the note is published, and Canva gets approved photos only.
 */
function MediaStrip({ entry }: { entry: Extract<NotebookEntry, { kind: 'capture' }> }) {
  const mentor = useContext(MentorMode);
  const [items, setItems] = useState<MediaItem[]>(entry.media ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  if (!items.length) return null;
  const toggle = async (m: MediaItem) => {
    const k = `${m.kind}${m.n}`;
    setBusy(k);
    setError(null);
    try {
      const r = await api<{ approvedAt: string | null }>(`/api/admin/media/${entry.id}/${m.kind}/${m.n}`, { method: 'PATCH', body: { approved: !m.approvedAt } });
      setItems((all) => all.map((x) => (x === m ? { ...x, approvedAt: r.approvedAt } : x)));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <div className="media-strip">
        {items.map((m) => {
          const src = `/api/media/${entry.id}/${m.kind}/${m.n}`;
          return (
            <div className="media-item" key={`${m.kind}${m.n}`}>
              {m.kind === 'video' ? (
                <video src={src} controls playsInline preload="metadata" />
              ) : (
                // Opened here, not as a link: the home-screen app has no Back button to get out of a bare picture.
                <button className="photo-open" onClick={() => setOpen(src)} aria-label={`Open photo ${m.n + 1}`}>
                  <img src={src} alt={`Photo ${m.n + 1}`} loading="lazy" />
                </button>
              )}
              {(mentor || m.approvedAt) && <span className={`badge${m.approvedAt ? '' : ' off'}`}>{m.approvedAt ? 'approved' : 'not approved'}</span>}
              {mentor && (
                <button className="small" disabled={busy === `${m.kind}${m.n}`} onClick={() => void toggle(m)}>
                  {m.approvedAt ? 'Hide' : 'Approve'}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {mentor && (
        <p className="hint small">
          Approved photos and videos go on the team website when the note is published. Canva gets approved photos only, never videos.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {open && <PhotoViewer src={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** A photo over the whole screen, with Close. Tapping anywhere or pressing Escape also closes it. */
function PhotoViewer({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="photo-viewer" role="dialog" aria-modal="true" aria-label="Photo" onClick={onClose}>
      <button className="photo-close" onClick={onClose}>✕ Close</button>
      <img src={src} alt="" />
    </div>
  );
}

/**
 * A capture's PARTY entry. An AI draft shows under the builder's words with numbers to check, until a student
 * checks it: Edit, fix, pick your name, Save. Without a draft a student can write one by hand.
 */
function PartyEntry({ entry, config }: { entry: Extract<NotebookEntry, { kind: 'capture' }>; config: PublicConfig }) {
  const [party, setParty] = useState<Party | null>(entry.party ?? null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState<Record<string, string>>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [who, setWho] = useState<number | ''>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const steps = config.process.steps;

  const startEdit = () => {
    setText(Object.fromEntries(steps.map((s) => [s.id, party?.steps[s.id] ?? ''])));
    setWho(getAuthor()?.id ?? '');
    setError(null);
    setEditing(true);
    fetchRoster().then(setPeople, () => setPeople([]));
  };
  const [drafting, setDrafting] = useState(false);
  const draftNow = async () => {
    setDrafting(true);
    setError(null);
    try {
      const r = await api<{ party: Party | null; error: string | null }>(`/api/captures/${entry.id}/draft`, { method: 'POST' });
      if (r.party) setParty(r.party);
      else setError(r.error ?? 'No draft yet: the note may be too short to sort. Write the steps yourself.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setDrafting(false);
    }
  };
  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ party: Party }>(`/api/captures/${entry.id}/party`, { method: 'PUT', body: { steps: text, checkedById: who } });
      setParty({ ...r.party, model: party?.model ?? '' });
      setEditing(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="nb-party editing">
        <strong>{party ? 'Check the PARTY entry' : 'Write the PARTY entry'}</strong>
        {steps.map((s) => (
          <label key={s.id}>
            <span><b style={{ background: s.color }}>{s.letter}</b> {s.name}</span>
            <textarea rows={3} value={text[s.id] ?? ''} onChange={(e) => setText({ ...text, [s.id]: e.target.value })} />
          </label>
        ))}
        <label>
          <span>Checked by</span>
          <select value={who} onChange={(e) => setWho(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Pick your name</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="voice-actions">
          <button disabled={saving || who === ''} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
          <button className="secondary" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </div>
    );
  }
  if (!party) {
    if (!entry.note && !entry.transcript) return null;
    return (
      <>
        {config.aiDrafts && (
          <button className="link small" disabled={drafting} onClick={draftNow}>
            {drafting ? 'Sorting into PARTY… (up to 30 s)' : '✨ Sort into PARTY with AI'}
          </button>
        )}
        {config.aiDrafts && ' · '}
        <button className="link small" onClick={startEdit}>+ Write PARTY entry</button>
        {error && <p className="error">{error}</p>}
      </>
    );
  }
  const shown = steps.filter((s) => party.steps[s.id]);
  const checked = Boolean(party.checkedBy);
  const mark = (t: string) =>
    !checked && party.flags.length
      ? t.split(/(\d+(?:\.\d+)?)/).map((part, i) => (party.flags.includes(part) ? <mark key={i} title="Not in the words above: check it">{part}</mark> : part))
      : t;
  return (
    <details className={`nb-party${checked ? ' checked' : ''}`} open>
      <summary>
        {checked ? 'PARTY entry' : 'PARTY draft'}{' '}
        <span className="hint">{checked ? `checked by ${party.checkedBy}` : 'AI · check it against the words above'}</span>
      </summary>
      <ul>
        {shown.map((s) => (
          <li key={s.id}>
            <b style={{ background: s.color }}>{s.letter}</b>
            <span><small>{s.name}</small> {mark(party.steps[s.id])}</span>
          </li>
        ))}
      </ul>
      {!checked && party.flags.length > 0 && <p className="hint">Highlighted numbers aren’t in the words above. Check them.</p>}
      <button className="link small" onClick={startEdit}>{checked ? 'Edit' : 'Check and edit'}</button>
    </details>
  );
}

/** The documentation notebook: season → practice day → robot → mechanism, each with Dev and Build. */
export function Notebook({ config, me }: { config: PublicConfig; me: Me }) {
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [season, setSeason] = useState<string | null>(null);
  const [days, setDays] = useState<NotebookDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** A day picked on the calendar: the list shows only that day, fully open. */
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    api<{ current: string; seasons: Season[] }>('/api/seasons').then((r) => {
      setSeasons(r.seasons);
      setSeason(r.current);
    }, (e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    if (!season) return;
    setDays(null);
    setPicked(null);
    api<{ days: NotebookDay[] }>(`/api/notebook?season=${season}`).then((r) => setDays(r.days), (e) => setError(errorText(e)));
  }, [season]);

  return (
    <MentorMode.Provider value={can(me, 'website')}>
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
          {teamRobots(config.robots).map((r) => (
            <button key={r.id} className="link" onClick={() => navigate(`/notebook/${r.id}`)} style={{ color: r.color }}>
              {r.name} details
            </button>
          ))}
          {mentorRobots(config.robots).map((r) => (
            <button key={r.id} className="link mentor-link" onClick={() => navigate(`/notebook/${r.id}`)}>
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
          {config.team.program === 'FLL' && (
            <>
              <br />
              Judging:{' '}
              <a href={`/api/export/judging.html?season=${season}`} target="_blank" rel="noopener">Notes by rubric row, to print as PDF</a>
            </>
          )}
          {can(me, 'canva') && (
            <>
              <br />
              For Canva (published notes only):{' '}
              <a href={`/api/admin/export/canva.csv?season=${season}`} download>Bulk Create CSV</a>
              {' · '}
              <a href={`/api/admin/export/notepad.html?season=${season}`} target="_blank" rel="noopener">Notepad to print as PDF</a>
              {config.team.program === 'FLL' && (
                <>
                  {' · '}
                  <a href={`/api/admin/export/judging-canva.csv?season=${season}`} download>Rubric rows (Bulk Create CSV)</a>
                </>
              )}
            </>
          )}
        </p>
      )}
      {me.role !== 'mentor' && !(me.areas?.length > 0) && (
        <p className="hint small">
          Publishing and Canva are for mentors.{' '}
          <button className="link" onClick={() => navigate('/unlock')}>Sign in with your PIN</button>
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {days === null && !error && <p>Loading…</p>}
      {days?.length === 0 && <p>No entries in this season yet.</p>}
      {days && days.length > 0 && <Calendar days={days} picked={picked} onPick={setPicked} />}
      {picked && (
        <button className="link" onClick={() => setPicked(null)}>
          ‹ All days
        </button>
      )}
      {days
        ?.filter((d) => !picked || d.date === picked)
        .map((d, i) => <Day key={`${d.date}${picked ? '-picked' : ''}`} day={d} config={config} open={Boolean(picked) || i === 0} openAll={Boolean(picked)} />)}
    </main>
    </MentorMode.Provider>
  );
}

/** A month at a time; days with entries show how many and can be tapped. */
function Calendar({ days, picked, onPick }: { days: NotebookDay[]; picked: string | null; onPick: (d: string | null) => void }) {
  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const months = useMemo(() => [...new Set(days.map((d) => monthOf(d.date)))].sort(), [days]);
  const [month, setMonth] = useState(months[months.length - 1]);
  useEffect(() => setMonth(months[months.length - 1]), [months]);
  const at = months.indexOf(month);
  const total = (d: NotebookDay) => d.counts.notes + d.counts.commits + d.counts.measurements;
  return (
    <section className="nb-cal" aria-label="Calendar">
      <div className="nb-cal-head">
        <button className="link" disabled={at <= 0} onClick={() => setMonth(months[at - 1])} aria-label="Earlier month">‹</button>
        <strong>{monthTitle(month)}</strong>
        <button className="link" disabled={at >= months.length - 1} onClick={() => setMonth(months[at + 1])} aria-label="Later month">›</button>
      </div>
      <div className="nb-cal-grid">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => <span key={i} className="nb-cal-wd">{w}</span>)}
        {monthGrid(month).flat().map((date, i) => {
          if (!date) return <span key={i} />;
          const d = byDate.get(date);
          const num = Number(date.slice(8));
          if (!d) return <span key={date} className="nb-cal-day empty">{num}</span>;
          return (
            <button key={date} className={`nb-cal-day has${picked === date ? ' picked' : ''}`} onClick={() => onPick(picked === date ? null : date)} title={d.overview}>
              {num}
              <small>{total(d)}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Day({ day, config, open, openAll }: { day: NotebookDay; config: PublicConfig; open: boolean; openAll: boolean }) {
  const date = new Date(`${day.date}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const c = day.counts;
  const n = (k: number, w: string) => k && `${k} ${w}${k === 1 ? '' : 's'}`;
  const counts = [n(c.commits, 'commit'), n(c.notes, 'note'), n(c.measurements, 'measurement'), n(c.photos, 'photo')]
    .filter(Boolean)
    .join(' · ');
  return (
    <details className="nb-day" open={open}>
      <summary>
        <h2>{date}</h2>
        <span className="hint">{counts}</span>
      </summary>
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
            {r.mechanisms.map((m) => <Mechanism key={m.subsystemId ?? 'general'} mech={m} config={config} open={openAll} />)}
          </section>
        );
      })}
      {day.field.length > 0 && <FieldBuild field={day.field} config={config} open={openAll} />}
    </details>
  );
}

function Mechanism({ mech, config, open }: { mech: MechanismDay; config: PublicConfig; open: boolean }) {
  return (
    <details className="nb-mech" open={open}>
      <summary>
        <h4>{mech.name}</h4>
        <span className="hint">
          {mech.dev.length} dev · {mech.build.length} build
        </span>
      </summary>
      <div className="nb-tracks">
        {mech.dev.length > 0 && <Track title="Dev (code)" entries={mech.dev} config={config} />}
        {mech.build.length > 0 && <Track title="Build (hardware)" entries={mech.build} config={config} />}
      </div>
    </details>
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
                    {Object.keys(e.sections).length ? (
                      <details className="nb-commit">
                        <summary>
                          <strong>{e.summary}</strong>
                        </summary>
                        <dl>
                          {Object.entries(e.sections).map(([k, v]) => (
                            <div key={k}>
                              <dt>{SECTION_LABELS[k] ?? k}</dt>
                              <dd>{v}</dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    ) : (
                      <strong>{e.summary}</strong>
                    )}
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
                    <PartyEntry entry={e} config={config} />
                    {config.team.program === 'FLL' && <RubricTags entry={e} config={config} />}
                    {e.hasAudio && !e.transcript && <p className="hint">Voice note not transcribed yet</p>}
                    <MediaStrip entry={e} />
                    <small>
                      {time} · {e.author}
                      {e.photoCount > 0 && !e.media?.length ? ` · 📷×${e.photoCount}` : ''}
                      {(e.videoCount ?? 0) > 0 && !e.media?.some((m) => m.kind === 'video') ? ` · 🎬×${e.videoCount}` : ''}
                      <Publish entry={e} />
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

/** FLL Challenge: the missions a note is about and the rubric rows it is evidence for. */
function RubricTags({ entry, config }: { entry: NotebookCapture; config: PublicConfig }) {
  const area = areaFor(config.robots.find((r) => r.id === entry.robotId));
  const stepIds = entry.party ? Object.keys(entry.party.steps).filter((k) => entry.party!.steps[k]?.trim()) : [entry.stepId];
  const rows = area === 'core-values' ? [] : [...new Set(stepIds.flatMap((s) => STEP_ROWS[s] ?? []))];
  const missions = (entry.missions ?? []).map((id) => (config.missions ?? []).find((m) => m.id === id)?.code ?? id);
  return (
    <p className="rubric-tag">
      {AREA_NAMES[area]}
      {rows.length > 0 && `: ${rows.map((r) => ROW_NAMES[r]).join(', ')}`}
      {missions.length > 0 && ` · ${missions.join(', ')}`}
    </p>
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
function FieldBuild({ field, config, open }: { field: FieldElementDay[]; config: PublicConfig; open: boolean }) {
  return (
    <section className="nb-robot" style={{ borderColor: '#c9d3e6' }}>
      <h3>Field build</h3>
      {field.map((f) => (
        <details key={f.element} className="nb-mech" open={open}>
          <summary>
            <h4>{f.element[0].toUpperCase() + f.element.slice(1)}</h4>
            <span className="hint">{f.measurements.length} measured</span>
          </summary>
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
        </details>
      ))}
    </section>
  );
}
