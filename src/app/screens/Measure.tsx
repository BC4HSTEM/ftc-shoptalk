import { useCallback, useEffect, useState } from 'react';
import { api, errorText, getAuthor, type Person, type PublicConfig } from '../api';
import { NamePicker } from '../components/NamePicker';
import { describeMeasurement, UNITS, verdict } from '../../shared/measurements';
import { navigate } from '../router';
import { RobotOptions } from '../components/RobotOptions';
import { teamRobots } from '../../shared/robots';

type Row = {
  id: string;
  kind: 'mechanism' | 'field';
  robotId: string | null;
  subsystemId: string | null;
  element: string | null;
  what: string;
  value: number;
  unit: string;
  target: number | null;
  tolerance: number | null;
  method: string | null;
  source: string | null;
  stepId: string | null;
  note: string | null;
  author: string;
  measuredAt: string;
};

const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

/**
 * Add a measurement for a robot mechanism (/measure/<robot>/<subsystem>) or the field build (/measure/field),
 * and see the ones already taken.
 */
export function Measure({ config, robotId, subsystemId }: { config: PublicConfig; robotId?: string; subsystemId?: string }) {
  const [author, setAuthor] = useState<Person | null>(getAuthor);
  const [kind, setKind] = useState<'mechanism' | 'field'>(robotId === 'field' ? 'field' : 'mechanism');
  const [robot, setRobot] = useState(robotId && robotId !== 'field' ? robotId : teamRobots(config.robots)[0].id);
  const [sub, setSub] = useState(subsystemId ?? '');
  const [element, setElement] = useState('');
  const [what, setWhat] = useState('');
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState<string>('cm');
  const [target, setTarget] = useState('');
  const [tolerance, setTolerance] = useState('');
  const [method, setMethod] = useState('');
  const [source, setSource] = useState('');
  const [stepId, setStepId] = useState<string>('test');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [elements, setElements] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const query = kind === 'field' ? 'kind=field' : `kind=mechanism&robot=${robot}${sub ? `&subsystem=${sub}` : ''}`;
  const reload = useCallback(() => {
    api<{ measurements: Row[]; elements: string[] }>(`/api/measurements?${query}`).then(
      (r) => {
        setRows(r.measurements);
        setElements(r.elements);
      },
      (e) => setError(errorText(e)),
    );
  }, [query]);
  useEffect(reload, [reload]);

  if (!author) return <NamePicker onPicked={setAuthor} />;
  const subsystems = config.subsystems.filter((s) => !s.robots || s.robots.includes(robot));
  const valid = what.trim() && value.trim() !== '' && !Number.isNaN(Number(value)) && (kind === 'mechanism' || element.trim());

  async function save() {
    setError(null);
    try {
      await api('/api/measurements', {
        body: {
          id: crypto.randomUUID(),
          kind,
          robotId: kind === 'mechanism' ? robot : undefined,
          subsystemId: kind === 'mechanism' && sub ? sub : undefined,
          element: kind === 'field' ? element : undefined,
          what,
          value: Number(value),
          unit,
          target: num(target),
          tolerance: num(tolerance),
          method,
          source,
          stepId,
          note,
          authorId: author!.id,
          measuredAt: new Date().toISOString(),
        },
      });
      setValue('');
      setNote('');
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <main className="measure">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>Measurements</h1>
      <div className="chips">
        <button className={`chip ${kind === 'mechanism' ? 'on' : ''}`} onClick={() => setKind('mechanism')}>Robot mechanism</button>
        <button className={`chip ${kind === 'field' ? 'on' : ''}`} onClick={() => setKind('field')}>Field build</button>
      </div>

      <form
        className="measure-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {kind === 'mechanism' ? (
          <>
            <label>
              Robot
              <select value={robot} onChange={(e) => setRobot(e.target.value)}>
                <RobotOptions robots={config.robots} />
              </select>
            </label>
            <label>
              Mechanism
              <select value={sub} onChange={(e) => setSub(e.target.value)}>
                <option value="">General</option>
                {subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </>
        ) : (
          <label className="wide">
            Field element
            <input list="elements" placeholder="e.g. hive, flower, wall" value={element} onChange={(e) => setElement(e.target.value)} maxLength={60} />
            <datalist id="elements">{elements.map((x) => <option key={x} value={x} />)}</datalist>
          </label>
        )}
        <label className="wide">
          What was measured
          <input list="whats" placeholder={kind === 'field' ? 'e.g. height to top rim' : 'e.g. roller gap, spin-up time'} value={what} onChange={(e) => setWhat(e.target.value)} maxLength={80} />
          <datalist id="whats">{[...new Set(rows.map((r) => r.what))].map((x) => <option key={x} value={x} />)}</datalist>
        </label>
        <label>
          Value
          <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="12.5" />
        </label>
        <label>
          Unit
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            {UNITS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
        <label>
          Target <small>(optional)</small>
          <input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="12" />
        </label>
        <label>
          ± Tolerance <small>(optional)</small>
          <input inputMode="decimal" value={tolerance} onChange={(e) => setTolerance(e.target.value)} placeholder="0.5" />
        </label>
        <label className="wide">
          Target from <small>(optional)</small>
          <input value={source} onChange={(e) => setSource(e.target.value)} placeholder={kind === 'field' ? 'e.g. Game manual section 9' : 'e.g. requirement, CAD'} maxLength={120} />
        </label>
        <label className="wide">
          How it was measured <small>(optional)</small>
          <input value={method} onChange={(e) => setMethod(e.target.value)} placeholder="e.g. calipers, tape measure, 10 timed runs" maxLength={200} />
        </label>
        <label>
          PARTY step
          <select value={stepId} onChange={(e) => setStepId(e.target.value)}>
            {config.process.steps.map((s) => <option key={s.id} value={s.id}>{s.letter}: {s.name}</option>)}
          </select>
        </label>
        <label className="wide">
          Note <small>(optional)</small>
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
        </label>
        <button type="submit" className="wide" disabled={!valid}>Save measurement</button>
        {error && <p className="error wide">{error}</p>}
      </form>
      {saved && <p className="toast">Measurement saved ✓</p>}

      <h2 className="label">{kind === 'field' ? 'Field build measurements' : 'Measurements for this mechanism'}</h2>
      {rows.length === 0 && <p className="hint">None yet this season.</p>}
      <table className="measure-table">
        <tbody>
          {rows.map((r) => {
            const v = verdict(r.value, r.target, r.tolerance);
            return (
              <tr key={r.id}>
                <td>{new Date(r.measuredAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</td>
                <td>{r.kind === 'field' ? r.element : (config.subsystems.find((s) => s.id === r.subsystemId)?.name ?? 'General')}</td>
                <td>{r.what}</td>
                <td>
                  {describeMeasurement(r)} {v && <span className={`verdict ${v}`}>{v === 'pass' ? '✓' : '✗'}</span>}
                </td>
                <td>{r.author}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="note">Signed in as {author.name}. <button className="link" onClick={() => setAuthor(null)}>Change</button></p>
    </main>
  );
}
