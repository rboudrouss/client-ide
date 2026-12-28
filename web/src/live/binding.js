import { Range } from 'monaco-editor';

export class Binding {
  #text;
  #model;
  #stops;
  #isApplying = false;

  constructor(document, model) {
    this.#text = document.getText();
    this.#model = model;
    const content = this.#text.toString();
    if (model.getValue() !== content) model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], () => null);
    const listening = model.onDidChangeContent(({ changes }) => this.#isApplying || document.transact(() => this.#send(changes), this));
    const receive = ({ delta }, { origin }) => origin !== this && this.#receive(delta);
    this.#text.observe(receive);
    this.#stops = [() => listening.dispose(), () => this.#text.unobserve(receive)];
  }

  #send(changes) {
    for (const { rangeOffset, rangeLength, text } of changes.toSorted((a, b) => b.rangeOffset - a.rangeOffset)) {
      if (rangeLength) this.#text.delete(rangeOffset, rangeLength);
      if (text) this.#text.insert(rangeOffset, text);
    }
  }

  #receive(delta) {
    this.#isApplying = true;
    let index = 0;
    for (const { retain, insert, delete: deleted } of delta) {
      if (retain) index += retain;
      else {
        const [start, end] = [index, index + (deleted ?? 0)].map((offset) => this.#model.getPositionAt(offset));
        this.#model.applyEdits([{ range: Range.fromPositions(start, end), text: insert ?? '', forceMoveMarkers: true }]);
        index += insert?.length ?? 0;
      }
    }
    this.#isApplying = false;
  }

  dispose = () => this.#stops.forEach((stop) => stop());
}
