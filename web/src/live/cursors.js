import * as vscode from 'vscode';

export class Cursors {
  #styles = new Map();
  #places = new Map();
  #stop = vscode.window.onDidChangeVisibleTextEditors(() => this.#places.forEach((_, id) => this.#show(id)));

  setPeople(people) {
    for (const id of this.#styles.keys()) if (!people.some((person) => person.id === id)) this.#remove(id);
    for (const { id, name, color } of people) {
      if (this.#styles.has(id)) continue;
      this.#styles.set(id, vscode.window.createTextEditorDecorationType({
        backgroundColor: `${color}40`,
        borderRadius: '2px',
        after: { contentText: name, color: 'white', backgroundColor: color, margin: '0 0 0 2px', fontWeight: '600', textDecoration: 'none; font-size: 75%; padding: 0 4px; border-radius: 3px; opacity: .85' },
      }));
    }
  }

  move(id, place) {
    this.#places.set(id, place);
    this.#show(id);
  }

  placeOf = (id) => this.#places.get(id);

  #show(id) {
    const { path, start, end } = this.#places.get(id);
    const style = this.#styles.get(id);
    if (!style) return;
    for (const editor of vscode.window.visibleTextEditors) editor.setDecorations(style, editor.document.uri.path === path ? [new vscode.Range(...start, ...end)] : []);
  }

  #remove(id) {
    this.#styles.get(id).dispose();
    this.#styles.delete(id);
    this.#places.delete(id);
  }

  dispose() {
    this.#stop.dispose();
    [...this.#styles.keys()].forEach((id) => this.#remove(id));
  }
}
