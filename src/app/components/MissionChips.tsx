import type { PublicConfig } from '../api';

/** FLL Challenge: pick the missions a note is about (any number, or none). */
export function MissionChips({ missions, picked, onChange }: { missions: NonNullable<PublicConfig['missions']>; picked: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="chips missions">
      {missions.map((m) => {
        const on = picked.includes(m.id);
        return (
          <button key={m.id} className={`chip ${on ? 'on' : ''}`} title={m.name} aria-pressed={on} onClick={() => onChange(on ? picked.filter((x) => x !== m.id) : [...picked, m.id])}>
            <strong>{m.code}</strong> {m.name}
          </button>
        );
      })}
    </div>
  );
}
