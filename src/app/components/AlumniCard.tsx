import { ITEM_KINDS, KIND_INFO, yearsText, type AlumniPerson } from '../../shared/alumni';

/** One alumnus as the team sees them: profile, then each kind of item they listed. */
export function AlumniCard({ p, children }: { p: AlumniPerson; children?: React.ReactNode }) {
  return (
    <article className="alumni-card">
      {p.photo && <img className="alumni-photo" src={p.photo} alt={`${p.name}`} loading="lazy" />}
      <h2>
        {p.name}
        {p.gradYear && <small> · class of {p.gradYear}</small>}
      </h2>
      {(p.teamYears || p.teamRoles) && (
        <p className="hint">
          On the team{p.teamYears ? ` ${p.teamYears}` : ''}
          {p.teamRoles ? `: ${p.teamRoles}` : ''}
        </p>
      )}
      {p.message && <blockquote>{p.message}</blockquote>}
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
