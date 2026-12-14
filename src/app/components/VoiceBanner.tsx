import { useEffect, useState } from 'react';
import { keepAudioOnly, retryTranscripts, transcribePending } from '../queue';
import { giveModelConsent, hasModelConsent, MODEL_MB, modelState, onModelState, type ModelState } from '../transcribe';

/**
 * Voice-to-text status for voice notes waiting on this phone: ask once before the model download,
 * then show download progress or a retry button.
 */
export function VoiceBanner({ waiting, failed, error, model }: { waiting: number; failed: number; error?: string; model: string }) {
  const [state, setState] = useState<ModelState>(modelState);
  const [consent, setConsent] = useState(hasModelConsent);
  useEffect(() => onModelState(setState), []);

  if (!waiting && !failed) return null;

  if (!consent) {
    const mb = MODEL_MB[model] ?? 80;
    return (
      <div className="voice-banner">
        <strong>
          {waiting} voice note{waiting === 1 ? '' : 's'} to turn into text
        </strong>
        <p>
          Text is made on this phone, so recordings never leave it. It needs a one-time download of about {mb} MB. Wi-Fi is best.
        </p>
        <button
          onClick={() => {
            giveModelConsent();
            setConsent(true);
            void transcribePending();
          }}
        >
          Download and transcribe
        </button>
      </div>
    );
  }

  if (state.phase === 'downloading') {
    const pct = state.total ? Math.round((100 * state.loaded) / state.total) : 0;
    return (
      <div className="voice-banner">
        <strong>Downloading the speech model… {pct}%</strong>
        <progress max={100} value={pct} />
        <p>Only the first time. Keep this screen open.</p>
      </div>
    );
  }
  if (failed) {
    return (
      <div className="voice-banner">
        <strong>
          {failed} voice note{failed === 1 ? '' : 's'} could not be transcribed
        </strong>
        {(error || state.phase === 'error') && <p className="error">{error || (state.phase === 'error' && state.message)}</p>}
        <div className="voice-actions">
          <button onClick={() => void retryTranscripts()}>Try again</button>
          <button className="secondary" onClick={() => void keepAudioOnly()}>Keep as audio only</button>
        </div>
      </div>
    );
  }
  return (
    <div className="voice-banner">
      <strong>Turning {waiting} voice note{waiting === 1 ? '' : 's'} into text…</strong>
    </div>
  );
}
