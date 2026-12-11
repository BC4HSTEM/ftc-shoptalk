import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { PublicConfig } from '../api';
import { navigate } from '../router';

type Label = { url: string; title: string; subtitle: string; color: string; svg?: string };

/** Printable QR labels: one per robot, plus one per robot × subsystem. Tape them to carts and mechanisms. */
export function AdminQr({ config }: { config: PublicConfig }) {
  const [labels, setLabels] = useState<Label[]>([]);

  useEffect(() => {
    const origin = location.origin;
    const list: Label[] = config.robots.flatMap((r) => [
      { url: `${origin}/capture/${r.id}`, title: r.name, subtitle: 'Any subsystem', color: r.color },
      ...config.subsystems
        .filter((s) => !s.robots || s.robots.includes(r.id))
        .map((s) => ({ url: `${origin}/capture/${r.id}/${s.id}`, title: r.name, subtitle: s.name, color: r.color })),
    ]);
    void Promise.all(list.map(async (l) => ({ ...l, svg: await QRCode.toString(l.url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) }))).then(setLabels);
  }, [config]);

  return (
    <main className="qr-page">
      <div className="no-print">
        <button className="link" onClick={() => navigate('/')}>‹ Home</button>
        <h1>QR labels</h1>
        <p className="note">Print on plain paper or label sheets. Scanning opens ShopTalk on that robot and subsystem.</p>
        <button onClick={() => print()}>Print</button>
      </div>
      <div className="qr-grid">
        {labels.map((l) => (
          <figure key={l.url} className="qr-label" style={{ borderColor: l.color }}>
            <div className="qr" dangerouslySetInnerHTML={{ __html: l.svg ?? '' }} />
            <figcaption>
              <strong>{l.title}</strong>
              <span>{l.subtitle}</span>
              <small>🎙 {config.process.steps.map((s) => s.letter).join('')} ShopTalk</small>
            </figcaption>
          </figure>
        ))}
      </div>
    </main>
  );
}
