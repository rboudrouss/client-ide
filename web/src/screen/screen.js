import { registerCommand } from '../commands.js';
import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';

export function startScreen(machine) {
  let connect;
  const links = new ReadableStream({ start: (controller) => { connect = (link) => controller.enqueue(link); } });
  let desktop;
  let speaker;

  machine.on('screen', async (link) => {
    connect(link);
    desktop ??= import('./desktop.js').then(({ Desktop }) => Desktop.start(machine, links));
  });
  machine.on('sound', async ({ name, args }) => {
    speaker ??= import('unkernel-source/web/audio.ts').then(({ createAudioOut }) => createAudioOut());
    (await speaker)[name]?.(...args);
  });
  registerCommand({ id: 'screen.show', category: 'View', title: 'Show Windows of Programs', menu: { id: MenuId.MenubarViewMenu, group: '4_ports', order: 2 } }, async () => {
    if (!desktop) throw new Error('No program has opened a window.');
    (await desktop).show();
  });
}
