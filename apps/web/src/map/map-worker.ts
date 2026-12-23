import type { PlaceRequest, TownRequest } from '@nomos/sim-protocol/place';
import type { MapAppMessage } from '@nomos/sim-protocol/world-map';
import type { PlaceContext } from '@nomos/worldgen';
import { answerGenerate, answerPlace, answerTown } from './generate.ts';

// Started with new Worker(new URL(...)), so Vite builds it apart from every first-load chunk.
let contexts: PlaceContext[] = [];
const readClockMs = (): number => performance.now();
// The place builder's chunk imports this one, and WebKit then runs the module twice (Playwright WebKit 27.2, 9 October
// 2026), so only the first run listens.
const scope = self as unknown as { mapWorkerListening?: boolean };

function onMessage(event: MessageEvent<MapAppMessage | PlaceRequest | TownRequest>): void {
  const msg = event.data;
  if (msg.type === 'place') {
    // Never throws; failures come back as place-error.
    void answerPlace(msg, contexts, readClockMs).then(({ reply, transfer }) => self.postMessage(reply, { transfer }));
    return;
  }
  if (msg.type === 'town') {
    void answerTown(readClockMs).then(({ reply, transfer }) => self.postMessage(reply, { transfer }));
    return;
  }
  const answer = answerGenerate(msg, readClockMs);
  contexts = answer.contexts;
  self.postMessage(answer.reply, { transfer: answer.transfer });
}

if (!scope.mapWorkerListening) {
  scope.mapWorkerListening = true;
  self.onmessage = onMessage;
}
