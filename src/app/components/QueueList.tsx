import { useEffect, useState } from 'react';
import type { PublicConfig } from '../api';
import { listQueue, onQueueChange, type QueuedCapture } from '../queue';

/** Captures saved on this phone, with their send status. */
export function QueueList({ config, robotId }: { config: PublicConfig; robotId?: string }) {
  const [items, setItems] = useState<QueuedCapture[]>([]);
  useEffect(() => {
    const load = () => void listQueue().then((all) => setItems(all.filter((i) => !robotId || i.meta.robotId === robotId).slice(0, 10)));
    load();
    return onQueueChange(load);
  }, [robotId]);

  if (!items.length) return null;
  return (
    <section className="queue">
      <h2 className="label">On this phone</h2>
      <ul>
        {items.map((i) => {
          const step = config.process.steps.find((s) => s.id === i.meta.stepId);
          const onPhone = i.photoStates.filter((s) => s === 'on-phone').length;
          return (
            <li key={i.meta.id}>
              <span className="mini-tile" style={{ background: step?.color }}>{step?.letter ?? '?'}</span>
              <span className="what">
                {[i.audio && '🎙', i.photos.length > 0 && `📷×${i.photos.length}`, i.meta.note && '✎'].filter(Boolean).join(' ')}
                {i.meta.subsystemId && <small> · {i.meta.subsystemId}</small>}
              </span>
              <span className={`status ${i.status}`} title={i.error}>
                {i.status === 'queued' ? 'waiting' : i.status === 'sent' ? 'sent ✓' : 'rejected'}
                {onPhone > 0 && <small> · photos stored on this phone</small>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
