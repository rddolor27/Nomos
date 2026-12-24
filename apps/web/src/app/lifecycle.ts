import { bindPageLifecycle } from '@nomos/sim-protocol';
import type { App } from './app.ts';

export function bindLifecycle(doc: Document, win: Window, app: App): void {
  bindPageLifecycle(doc, win, (msg) => {
    if (msg.type === 'resume' && app.paused) return;
    app.worker.postMessage(msg);
  });
}
