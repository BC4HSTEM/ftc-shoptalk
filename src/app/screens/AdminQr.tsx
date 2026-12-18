import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { PublicConfig } from '../api';
import { navigate } from '../router';
import { RobotOptions } from '../components/RobotOptions';
import { qrLabels, type QrLabel } from '../qrlabels';

type Label = QrLabel & { svg?: string };

/** Printable QR labels: shop stations, one per robot, plus one per robot × subsystem. Tape them to carts and mechanisms. */
export function AdminQr({ config }: { config: PublicConfig }) {
  const [labels, setLabels] = useState<Label[]>([]);
  const [pick, setPick] = useState('all');

  useEffect(() => {
    const list = qrLabels(config.robots, config.subsystems, location.origin, pick);
    void Promise.all(list.map(async (l) => ({ ...l, svg: await QRCode.toString(l.url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) }))).then(setLabels);
  }, [config, pick]);

  return (
    <main className="qr-page">
      <div className="no-print">
        <button className="link" onClick={() => navigate('/')}>‹ Home</button>
        <h1>QR labels</h1>
        <p className="note">Print on plain paper or label sheets. Scanning opens ShopTalk on that robot and subsystem.</p>
        <label>
          Print{' '}
          <select value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="all">Everything</option>
            <option value="stations">Shop stations only</option>
            <RobotOptions robots={config.robots} suffix=" only" />
          </select>
        </label>{' '}
        <button onClick={() => print()}>Print {labels.length} labels</button>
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
