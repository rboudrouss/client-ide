import { startMachine } from './machine/connection.js';
import { isLeaving, isWaitingToRun } from './projects/current.js';

if (isWaitingToRun()) import('./share/embedded.js').then(({ showCover }) => showCover());
else {
  if (!isLeaving()) startMachine();
  import('./main.js');
}
