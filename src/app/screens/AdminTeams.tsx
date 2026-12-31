import { useCallback, useEffect, useState } from 'react';
import { adminTeams, createTeam, errorText, removeTeamLogo, saveTeam, setTeamActive, switchTeam, uploadTeamLogo, type AdminTeam, type Me } from '../api';
import { KIT_LABELS, KIT_WORDS, KITS, slugFrom, type Kit, type TeamForm } from '../../shared/kits';
import { TeamBadge } from '../components/TeamBadge';
import { navigate } from '../router';

/**
 * Program admins (mentor PIN): every team in the program. Add a team, change its settings in a form (never JSON),
 * upload its logo, and work on any team from this device.
 */
export function AdminTeams({ me, onSwitched }: { me: Me; onSwitched: () => void }) {
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newKit, setNewKit] = useState<Kit>('FLL');

  const reload = useCallback(() => adminTeams().then(setTeams, (e) => setError(errorText(e))), []);
  useEffect(() => void reload(), [reload]);
  const run = (action: () => Promise<unknown>) => {
    setError(null);
    return action().then(reload, (e) => setError(errorText(e)));
  };

  const current = me.team?.id ?? 'home';
  const open = teams.find((t) => t.id === editing);

  return (
    <main className="alumni">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>Teams</h1>
      <p className="note">
        Every team in the program has its own roster, notes, robots and starting PIN. Program admins add teams here and can work on
        any of them from this device. Team mentors see only their own team.
      </p>
      {error && <p className="error">{error}</p>}

      <ul className="team-list">
        {teams.map((t) => (
          <li key={t.id} className={t.active ? '' : 'hidden-team'}>
            <TeamBadge team={t} />
            <span className="team-actions">
              {t.id === current ? (
                <span className="pill pill-open">This device</span>
              ) : (
                t.active && (
                  <button className="secondary" onClick={() => void run(async () => (await switchTeam(t.id), onSwitched()))}>
                    Work on this team
                  </button>
                )
              )}
              <button className="link" onClick={() => setEditing(editing === t.id ? null : t.id)}>
                {editing === t.id ? 'Close' : t.editable ? 'Edit' : 'Settings'}
              </button>
              {t.editable && (
                <button className="link" onClick={() => void run(() => setTeamActive(t.id, !t.active))}>
                  {t.active ? 'Hide' : 'Show again'}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>

      {open && (
        <TeamEditor
          key={open.id}
          team={open}
          onSave={(form) => run(() => saveTeam(open.id, form))}
          onLogo={(file) => run(() => uploadTeamLogo(open.id, file))}
          onRemoveLogo={() => run(() => removeTeamLogo(open.id))}
        />
      )}

      <h2>Add a team</h2>
      <form
        className="team-add"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const t = await createTeam(newName.trim(), newKit);
            setNewName('');
            setEditing(t.id);
          });
        }}
      >
        <input placeholder="Team name" value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} />
        <select value={newKit} onChange={(e) => setNewKit(e.target.value as Kit)}>
          {KITS.map((k) => (
            <option key={k} value={k}>{KIT_LABELS[k]}</option>
          ))}
        </select>
        <button type="submit" disabled={!newName.trim()}>Add team</button>
      </form>
      <p className="hint small">
        A new team starts with its kit's notebooks and topics. Change them, then add its roster and starting PIN: tap <strong>Work on
        this team</strong>, then <strong>Team roster</strong>.
      </p>
    </main>
  );
}

/** The settings form for one team. The home team's settings are in shoptalk.config.json, so they show here read-only. */
function TeamEditor({ team, onSave, onLogo, onRemoveLogo }: {
  team: AdminTeam;
  onSave: (f: TeamForm) => Promise<unknown>;
  onLogo: (f: File) => Promise<unknown>;
  onRemoveLogo: () => Promise<unknown>;
}) {
  const [f, setF] = useState<TeamForm>(team.form);
  const [saved, setSaved] = useState(false);
  const words = KIT_WORDS[f.kit];
  const ro = !team.editable;
  const set = (patch: Partial<TeamForm>) => (setF({ ...f, ...patch }), setSaved(false));

  return (
    <form
      className="team-editor"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(f).then(() => setSaved(true));
      }}
    >
      {ro && <p className="hint">This team's settings are in shoptalk.config.json in the ShopTalk repo.</p>}
      <fieldset disabled={ro}>
        <label>
          Team name <input value={f.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label>
          Team number <input value={f.number} inputMode="numeric" maxLength={10} onChange={(e) => set({ number: e.target.value.replace(/\D/g, '') })} />
        </label>
        <label>
          Kit
          <select value={f.kit} onChange={(e) => set({ kit: e.target.value as Kit })}>
            {KITS.map((k) => (
              <option key={k} value={k}>{KIT_LABELS[k]}</option>
            ))}
          </select>
        </label>
        <div className="row">
          <label>
            Main colour <input type="color" value={f.colors.primary} onChange={(e) => set({ colors: { ...f.colors, primary: e.target.value } })} />
          </label>
          <label>
            Accent colour <input type="color" value={f.colors.accent} onChange={(e) => set({ colors: { ...f.colors, accent: e.target.value } })} />
          </label>
        </div>
        <div className="row">
          <label>
            Season <input value={f.season.id} maxLength={9} onChange={(e) => set({ season: { ...f.season, id: e.target.value } })} />
          </label>
          <label>
            Season name <input value={f.season.name} maxLength={40} onChange={(e) => set({ season: { ...f.season, name: e.target.value } })} />
          </label>
        </div>

        <h3>{words.robots}</h3>
        <NamedList
          items={f.robots}
          withColor
          addLabel={`Add a ${words.robot.toLowerCase()}`}
          onChange={(robots) => set({ robots: robots as TeamForm['robots'] })}
        />
        <h3>{words.topics}</h3>
        <NamedList items={f.topics} addLabel={`Add a ${words.topic.toLowerCase()}`} onChange={(topics) => set({ topics })} />

        {(f.kit === 'FLL' || f.missions.length > 0) && (
          <>
            <h3>Robot game missions</h3>
            <p className="hint small">Type each mission's number, name and most points from this season's Robot Game Rulebook. Students tag notes with them.</p>
            <MissionList missions={f.missions} onChange={(missions) => set({ missions })} />
          </>
        )}

        <label className="check">
          <input type="checkbox" checked={f.aiDrafts} onChange={(e) => set({ aiDrafts: e.target.checked })} />
          AI drafts and the practice listener (parents have approved; tick each student's consent on the roster)
        </label>
      </fieldset>
      {!ro && (
        <p>
          <button type="submit">Save</button> {saved && <span className="hint">Saved.</span>}
        </p>
      )}
      <div className="logo-upload">
        {team.logo && <img src={team.logo} alt={`${team.name} logo`} className="logo-preview" />}
        <label>
          {team.logo ? 'Replace the logo' : 'Team logo'} (PNG, JPEG, WebP or SVG, up to 1 MB). The ShopTalk logo stays too.
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            onChange={(e) => {
              const input = e.currentTarget;
              const file = input.files?.[0];
              // Clear it so picking the same file again (after a mix-up) still uploads.
              if (file) void onLogo(file).finally(() => (input.value = ''));
            }}
          />
        </label>
        {team.logo && (
          <button type="button" className="link" onClick={() => void onRemoveLogo()}>
            Remove logo
          </button>
        )}
      </div>
    </form>
  );
}

type Mission = TeamForm['missions'][number];

/** The mission list: number, name and most points; add one at the end with the next number. */
function MissionList({ missions, onChange }: { missions: Mission[]; onChange: (v: Mission[]) => void }) {
  const change = (i: number, patch: Partial<Mission>) => onChange(missions.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const add = () => {
    let n = missions.length + 1;
    while (missions.some((m) => m.id === `m${String(n).padStart(2, '0')}`)) n++;
    const code = `M${String(n).padStart(2, '0')}`;
    onChange([...missions, { id: code.toLowerCase(), code, name: `Mission ${n}`, points: null }]);
  };
  return (
    <ul className="named-list missions-list">
      {missions.map((m, i) => (
        <li key={m.id}>
          <input className="code" value={m.code} maxLength={8} onChange={(e) => change(i, { code: e.target.value })} aria-label="Mission number" />
          <input value={m.name} maxLength={40} onChange={(e) => change(i, { name: e.target.value })} aria-label="Mission name" />
          <input
            className="points"
            inputMode="numeric"
            placeholder="pts"
            value={m.points ?? ''}
            onChange={(e) => change(i, { points: e.target.value === '' ? null : Math.min(500, Number(e.target.value.replace(/\D/g, '')) || 0) })}
            aria-label="Most points"
          />
          <button type="button" className="link" onClick={() => onChange(missions.filter((_, j) => j !== i))} aria-label={`Remove ${m.code}`}>
            Remove
          </button>
        </li>
      ))}
      <li>
        <button type="button" className="secondary" onClick={add}>Add a mission</button>
      </li>
    </ul>
  );
}

type Named = { id: string; name: string; color?: string };

/** A short list of named things (robots, topics): rename, recolour, remove, add. Ids are made from the name once. */
function NamedList({ items, onChange, addLabel, withColor }: { items: Named[]; onChange: (v: Named[]) => void; addLabel: string; withColor?: boolean }) {
  const [adding, setAdding] = useState('');
  const add = () => {
    const name = adding.trim();
    if (!name) return;
    let id = slugFrom(name);
    for (let n = 2; items.some((i) => i.id === id); n++) id = `${slugFrom(name)}-${n}`;
    onChange([...items, withColor ? { id, name, color: '#8fb3ff' } : { id, name }]);
    setAdding('');
  };
  return (
    <ul className="named-list">
      {items.map((it, i) => (
        <li key={it.id}>
          {withColor && <input type="color" value={it.color ?? '#8fb3ff'} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} />}
          <input value={it.name} maxLength={40} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          <button type="button" className="link" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={`Remove ${it.name}`}>
            Remove
          </button>
        </li>
      ))}
      <li>
        <input placeholder={addLabel} value={adding} maxLength={40} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
        <button type="button" className="secondary" onClick={add} disabled={!adding.trim()}>Add</button>
      </li>
    </ul>
  );
}
