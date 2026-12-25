import { useState } from 'react';
import { FTC_SEASONS, seasonLabel } from '../../shared/alumni';

/** "FTC seasons you were on the team": the ten newest show, older ones on request (or when one is ticked). */
export function SeasonsPicker({ value, onChange, legend = 'FTC seasons you were on the team' }: { value: string[]; onChange: (v: string[]) => void; legend?: string }) {
  const [older, setOlder] = useState(false);
  const showOlder = older || FTC_SEASONS.slice(10).some((s) => value.includes(s.id));
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((s) => s !== id) : [...value, id]);
  return (
    <fieldset className="alumni-seasons">
      <legend>{legend}</legend>
      {(showOlder ? FTC_SEASONS : FTC_SEASONS.slice(0, 10)).map((s) => (
        <label key={s.id}>
          <input type="checkbox" checked={value.includes(s.id)} onChange={() => toggle(s.id)} /> {seasonLabel(s.id)}
        </label>
      ))}
      {!showOlder && <button type="button" className="link" onClick={() => setOlder(true)}>Earlier seasons</button>}
    </fieldset>
  );
}
