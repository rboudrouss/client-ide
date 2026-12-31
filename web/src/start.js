import { canStart, failedToLoad, started } from './loading.js';
import { startMachine } from './machine/connection.js';
import { isLeaving, isWaitingToRun } from './projects/current.js';

if (isWaitingToRun()) import('./share/embedded.js').then(({ showCover }) => showCover()).then(started, failedToLoad);
else if (canStart()) {
  if (!isLeaving()) startMachine();
  import('./main.js').catch(failedToLoad);
}
