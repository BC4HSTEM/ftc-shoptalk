import { useCallback, useEffect, useState } from 'react';
import { fetchConfig, fetchMe, type Me, type PublicConfig } from './api';
import { setSpeechModel, startAutoFlush } from './queue';
import { usePath } from './router';
import { AdminQr } from './screens/AdminQr';
import { AdminRoster } from './screens/AdminRoster';
import { Capture } from './screens/Capture';
import { Home } from './screens/Home';
import { Join } from './screens/Join';
import { MechanismDetails } from './screens/MechanismDetails';
import { MentorUnlock } from './screens/MentorUnlock';
import { Measure } from './screens/Measure';
import { NewEntry } from './screens/NewEntry';
import { Notebook } from './screens/Notebook';
import { Today } from './screens/Today';
import { Game } from './screens/Game';
import { GameReference } from './screens/GameReference';
import { GameAsk } from './screens/GameAsk';

export function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = usePath();

  const refreshMe = useCallback(() => fetchMe().then(setMe), []);

  useEffect(() => {
    fetchConfig().then((c) => {
      if (c.speechModel) setSpeechModel(c.speechModel);
      setConfig(c);
      startAutoFlush();
    }, (e: Error) => setError(e.message));
    void refreshMe();
  }, [refreshMe]);

  if (error) return <main className="center">Could not load team config: {error}</main>;
  if (!config || !me) return <main className="center">Loading…</main>;
  if (!me.joined) return <Join config={config} onJoined={() => void refreshMe()} />;

  const [first, second, third] = path;
  if (first === 'capture' && second) return <Capture config={config} robotId={second} subsystemId={third} />;
  if (first === 'today') return <Today config={config} />;
  if (first === 'game') return second === 'reference' ? <GameReference config={config} /> : second === 'ask' ? <GameAsk /> : <Game config={config} me={me} />;
  if (first === 'new') return <NewEntry config={config} />;
  if (first === 'measure') return <Measure config={config} robotId={second} subsystemId={third} />;
  if (first === 'notebook') return second ? <MechanismDetails config={config} robotId={second} /> : <Notebook config={config} />;
  if (first === 'admin') {
    if (me.role !== 'mentor') return <MentorUnlock onUnlocked={() => void refreshMe()} />;
    if (second === 'qr') return <AdminQr config={config} />;
    if (second === 'roster') return <AdminRoster onLocked={() => void refreshMe()} />;
  }
  return <Home config={config} me={me} />;
}
