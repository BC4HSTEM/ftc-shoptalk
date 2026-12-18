import { useEffect, useState } from 'react';
import type { PublicConfig } from '../api';
import { listQueue, onQueueChange, transcriptStateOf, type QueuedCapture } from '../queue';
import { VoiceBanner } from './VoiceBanner';

/** Captures saved on this phone, with their send status. */
export function QueueList({ config, robotId }: { config: PublicConfig; robotId?: string }) {
  const [items, setItems] = useState<QueuedCapture[]>([]);
  const [all, setAll] = useState<QueuedCapture[]>([]);
  useEffect(() => {
    const load = () =>
      void listQueue().then((list) => {
        setAll(list);
        setItems(list.filter((i) => !robotId || i.meta.robotId === robotId).slice(0, 10));
      });
    load();
    return onQueueChange(load);
  }, [robotId]);

  const waiting = all.filter((i) => ['pending', 'working'].includes(transcriptStateOf(i))).length;
  const failedItems = all.filter((i) => transcriptStateOf(i) === 'failed');
  const failed = failedItems.length;

  if (!items.length) return null;
  return (
    <section className="queue">
      {config.speechModel && <VoiceBanner waiting={waiting} failed={failed} error={failedItems[0]?.transcriptError} model={config.speechModel} />}
      <h2 className="label">On this phone</h2>
      <ul>
        {items.map((i) => {
          const step = config.process.steps.find((s) => s.id === i.meta.stepId);
          const onPhone = [...i.photoStates, ...(i.videoStates ?? [])].filter((s) => s === 'on-phone').length;
          return (
            <li key={i.meta.id}>
              <span className="mini-tile" style={{ background: step?.color }}>{step?.letter ?? '?'}</span>
              <span className="what">
                {[i.meta.hasAudio && '🎙', i.photos.length > 0 && `📷×${i.photos.length}`, (i.videos?.length ?? 0) > 0 && `🎬×${i.videos!.length}`, i.meta.note && '✎'].filter(Boolean).join(' ')}
                {i.meta.subsystemId && <small> · {i.meta.subsystemId}</small>}
                {i.transcript && <small className="said">“{i.transcript}”</small>}
                {transcriptStateOf(i) === 'working' && <small className="said">transcribing…</small>}
              </span>
              <span className={`status ${i.status}`} title={i.error}>
                {i.status === 'queued' ? 'waiting' : i.status === 'sent' ? 'sent ✓' : 'rejected'}
                {onPhone > 0 && <small> · photos or videos kept on this phone</small>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
