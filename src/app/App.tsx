import { useEffect, useState } from 'react';
import { fetchConfig, type PublicConfig } from './api';
import { startAutoFlush } from './queue';
import { usePath } from './router';
import { AdminQr } from './screens/AdminQr';
import { Capture } from './screens/Capture';
import { Home } from './screens/Home';
import { Today } from './screens/Today';

export function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = usePath();

  useEffect(() => {
    fetchConfig().then(setConfig, (e: Error) => setError(e.message));
    startAutoFlush();
  }, []);

  if (error) return <main className="center">Could not load team config: {error}</main>;
  if (!config) return <main className="center">Loading…</main>;

  const [first, second, third] = path;
  if (first === 'capture' && second) return <Capture config={config} robotId={second} subsystemId={third} />;
  if (first === 'today') return <Today config={config} />;
  if (first === 'admin' && second === 'qr') return <AdminQr config={config} />;
  return <Home config={config} />;
}
