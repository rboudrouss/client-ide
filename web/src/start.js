import { isWaitingToRun } from './projects/current.js';

if (isWaitingToRun()) import('./share/embedded.js').then(({ showCover }) => showCover());
else import('./main.js');
