import { getService, IEditorService } from '@codingame/monaco-vscode-api';
import { Codicon } from '@codingame/monaco-vscode-api/vscode/vs/base/common/codicons';
import { registerEditorPane, SimpleEditorInput, SimpleEditorPane } from '@codingame/monaco-vscode-workbench-service-override';

const TYPE = 'client-ide.screen';
const BESIDE = -2;

class ScreenInput extends SimpleEditorInput {
  constructor(tab) {
    super();
    this.tab = tab;
    this.setName('Program');
  }

  get typeId() {
    return TYPE;
  }

  getIcon = () => Codicon.window;
}

class ScreenPane extends SimpleEditorPane {
  #tab;

  initialize() {
    return Object.assign(document.createElement('div'), { className: 'screen-pane' });
  }

  async renderInput({ tab }) {
    this.#tab = tab;
    this.container.append(tab.view);
    return { dispose: () => tab.view.parentNode === this.container && tab.park() };
  }

  focus() {
    super.focus();
    this.#tab?.onFocus();
  }
}

registerEditorPane(TYPE, 'Screen', ScreenPane, [ScreenInput]);

export class ScreenTab {
  #input;
  #name = '';
  #parking = Object.assign(document.createElement('div'), { className: 'screen-parking' });
  view = Object.assign(document.createElement('div'), { className: 'screen' });

  constructor({ onClose, onFocus }) {
    this.onClose = onClose;
    this.onFocus = onFocus;
    document.body.append(this.#parking);
    this.park();
  }

  set name(name) {
    if (name === this.#name) return;
    this.#name = name;
    this.#input?.setName(name);
  }

  park() {
    this.#parking.append(this.view);
  }

  async open() {
    const editors = await getService(IEditorService);
    if (!this.#input) {
      const input = new ScreenInput(this);
      input.setName(this.#name);
      input.onWillDispose(() => {
        if (this.#input !== input) return;
        this.#input = undefined;
        this.onClose();
      });
      this.#input = input;
    }
    const isAlone = !editors.visibleEditorPanes.length || editors.visibleEditorPanes.some(({ input }) => input === this.#input);
    await editors.openEditor(this.#input, { pinned: true }, isAlone ? undefined : BESIDE);
  }

  close() {
    const input = this.#input;
    this.#input = undefined;
    input?.dispose();
  }
}
