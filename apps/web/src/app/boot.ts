import workerUrl from '@nomos/sim-worker/worker?worker&url';
import townMapUrl from '../../../../assets/maps/town.nmap?url';

export interface Boot {
  worker: Worker;
  map: Promise<ArrayBuffer>;
  // A worker error fired before the app listened.
  failed?: boolean;
}

declare global {
  interface Window {
    __boot?: Boot;
  }
}

// Hashed in production, so a stored tier verdict lapses when the sim build changes.
export const SIM_BUILD = workerUrl;

async function fetchMap(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`map ${response.status}`);
  return response.arrayBuffer();
}

// The build's inline <head> script started both downloads; vite dev has none. These imports also put the worker and map
// in the build.
export function takeBoot(): Boot {
  if (window.__boot) return window.__boot;
  const boot: Boot = { worker: new Worker(workerUrl, { type: 'module', name: 'sim' }), map: fetchMap(townMapUrl) };
  boot.worker.addEventListener('error', () => {
    boot.failed = true;
  });
  performance.mark('worker:new');
  return boot;
}
