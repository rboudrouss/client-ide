import { getService, IEditorService } from '@codingame/monaco-vscode-api';
import { Codicon } from '@codingame/monaco-vscode-api/vscode/vs/base/common/codicons';
import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import { registerEditorPane, SimpleEditorInput, SimpleEditorPane } from '@codingame/monaco-vscode-workbench-service-override';
import { registerCommand } from '../commands.js';
import { createWelcome } from './view.js';

const TYPE = 'client-ide.welcome';

class WelcomeInput extends SimpleEditorInput {
  constructor(guest) {
    super();
    this.guest = guest;
    this.setName('Welcome');
  }

  get typeId() {
    return TYPE;
  }

  getIcon = () => Codicon.home;
  matches = (other) => other instanceof WelcomeInput;
}

class WelcomePane extends SimpleEditorPane {
  initialize() {
    return Object.assign(document.createElement('div'), { style: 'height: 100%' });
  }

  async renderInput({ guest }) {
    const view = await createWelcome(guest);
    this.container.replaceChildren(view);
    return { dispose: () => view.remove() };
  }
}

registerEditorPane(TYPE, 'Welcome', WelcomePane, [WelcomeInput]);

export async function showWelcome(guest) {
  await (await getService(IEditorService)).openEditor(new WelcomeInput(guest), { pinned: true });
}

export function registerWelcome(guest) {
  registerCommand({ id: 'welcome.show', category: 'Help', title: 'Welcome', menu: { id: MenuId.MenubarHelpMenu, group: '1_welcome', order: 0 } }, () => showWelcome(guest));
}
