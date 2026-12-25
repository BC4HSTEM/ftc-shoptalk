import { ITEM_KINDS, KIND_INFO, seasonLabel, yearsText, type AlumniPerson } from '../../shared/alumni';

/** One alumnus as the team sees them: profile, then each kind of item they listed. */
export function AlumniCard({ p, children }: { p: AlumniPerson; children?: React.ReactNode }) {
  return (
    <article className="alumni-card">
      {p.photo && <img className="alumni-photo" src={p.photo} alt={`${p.name}`} loading="lazy" />}
      <h2>
        {p.name}
        {p.gradYear && <small> · class of {p.gradYear}</small>}
      </h2>
      {p.seasons.length > 0 && (
        <p className="alumni-season-list">
          {p.seasons.map((id) => (
            <span key={id} className="alumni-season">{seasonLabel(id)}</span>
          ))}
        </p>
      )}
      {p.seasons.length === 0 && p.teamYears && <p className="hint">On the team {p.teamYears}</p>}
      {p.teamRoles && <p className="hint">On the team: {p.teamRoles}</p>}
      {p.fllYears && <p className="hint">FIRST LEGO League: {p.fllYears}</p>}
      {p.message && (
        <figure className="alumni-quote">
          <blockquote>“{p.message}”</blockquote>
          <figcaption>— {p.name}, to future teams</figcaption>
        </figure>
      )}
      {ITEM_KINDS.map((kind) => {
        const items = p.items.filter((i) => i.kind === kind);
        if (!items.length) return null;
        return (
          <section key={kind}>
            <h3 className="label">{KIND_INFO[kind].heading}</h3>
            <ul>
              {items.map((i) => (
                <li key={i.id}>
                  <strong>{i.title}</strong>
                  {i.place && <> · {i.place}</>}
                  {yearsText(i) && <small> · {yearsText(i)}</small>}
                  {i.url && (
                    <>
                      {' '}
                      <a href={i.url} target="_blank" rel="noopener noreferrer nofollow">link</a>
                    </>
                  )}
                  {i.detail && <p className="small">{i.detail}</p>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {children}
    </article>
  );
}
