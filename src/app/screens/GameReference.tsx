import { useEffect, useState } from 'react';
import { api, type GameWatch, type PublicConfig } from '../api';
import { referenceFor, staleSources } from '../../shared/gameref';
import { seasonIdForDate } from '../../shared/season';
import { navigate } from '../router';

const RESOURCES = 'https://ftc-resources.firstinspires.org';
const CHATBOT = 'https://ftc-cmchatbot.firstinspires.org/';
const QA = 'https://ftc.game/qa';

/** Quick reference: the facts students look up most, each tied to the manual section it came from. */
export function GameReference({ config }: { config: PublicConfig }) {
  const [docs, setDocs] = useState<GameWatch['documents'] | null>(null);
  useEffect(() => {
    // Without Game Watch the cards still show; they just can't be checked against newer versions.
    api<GameWatch>('/api/game').then((g) => setDocs(g.documents), () => setDocs([]));
  }, []);

  const ref = referenceFor(seasonIdForDate(new Date().toLocaleDateString('en-CA')));
  return (
    <main className="game gameref">
      <button className="link" onClick={() => navigate('/game')}>‹ Game manual</button>
      <p className="kicker">{config.team.name}</p>
      <h1>Quick reference{ref ? `: ${ref.game}` : ''}</h1>
      {!ref && <p className="hint">No quick reference for this season yet. Use the game manual.</p>}
      {ref && (
        <>
          <p className="hint">
            Short summaries in our own words, checked against the {ref.checkedAgainst}. The manual is always the
            official answer: each card links to its section.
          </p>
          <nav className="links">
            <a href={CHATBOT} target="_blank" rel="noreferrer">Ask FIRST’s manual chatbot</a>
            <a href={QA} target="_blank" rel="noreferrer">Official Q&amp;A</a>
          </nav>
          <p className="hint small">The chatbot is FIRST’s AI helper: good for finding the right rule, but its answers are not official rulings.</p>
          {ref.cards.map((card) => {
            const stale = docs ? staleSources(card, docs) : [];
            return (
              <details key={card.id} className={`gameref-card${stale.length ? ' stale' : ''}`} open>
                <summary><h2>{card.title}</h2></summary>
                {stale.length > 0 && (
                  <p className="gameref-stale">
                    Check the manual: {stale.map((s) => `${s.source.label} is now ${s.now} (this card was written from ${s.source.version})`).join('; ')}.
                  </p>
                )}
                <ul>
                  {card.lines.map((line) => {
                    const [label, value] = line.split(' | ');
                    return value !== undefined ? (
                      <li key={line} className="row"><span>{label}</span><b>{value}</b></li>
                    ) : (
                      <li key={line}>{line}</li>
                    );
                  })}
                </ul>
                <p className="gameref-src">
                  {card.sources.map((s) => (
                    <a key={s.path} href={`${RESOURCES}${s.path}`} target="_blank" rel="noreferrer">{s.label} ({s.version})</a>
                  ))}
                </p>
              </details>
            );
          })}
        </>
      )}
    </main>
  );
}
