import { seasonLabel } from '../../shared/alumni';
import type { MemberProfile } from '../../shared/members';

/** One team member as the team sees them. */
export function MemberCard({ p, children }: { p: MemberProfile; children?: React.ReactNode }) {
  return (
    <article className="alumni-card">
      {p.photo && <img className="alumni-photo" src={p.photo} alt={p.name} loading="lazy" />}
      <h2>
        {p.name}
        {p.role === 'mentor' && <small> · mentor</small>}
      </h2>
      {p.teamRole && <p className="hint">On the team: {p.teamRole}</p>}
      {p.seasons.length > 0 && (
        <p className="alumni-season-list">
          {p.seasons.map((id) => (
            <span key={id} className="alumni-season">{seasonLabel(id)}</span>
          ))}
        </p>
      )}
      {p.fllYears && <p className="hint">FIRST LEGO League: {p.fllYears}</p>}
      {p.items.length > 0 && (
        <section>
          <h3 className="label">Interests and hobbies</h3>
          <ul>
            {p.items.map((i) => (
              <li key={i.id}>
                <strong>{i.title}</strong>
                {i.detail && <p className="small">{i.detail}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {p.futurePlans && (
        <section>
          <h3 className="label">Future plans</h3>
          <p>{p.futurePlans}</p>
        </section>
      )}
      {children}
    </article>
  );
}
