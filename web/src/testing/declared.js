import { parse } from 'sucrase/dist/esm/parser/index.js';
import { TokenType } from 'sucrase/dist/esm/parser/tokenizer/types.js';

const SUITES = ['describe', 'suite', 'context'];
const TESTS = ['test', 'it', 'specify'];
const OPENING = new Set([TokenType.parenL, TokenType.braceL, TokenType.dollarBraceL, TokenType.bracketL, TokenType.braceBarL, TokenType.bracketBarL]);
const CLOSING = new Set([TokenType.parenR, TokenType.braceR, TokenType.bracketR, TokenType.braceBarR]);
const ESCAPES = { n: '\n', t: '\t' };

const unquoted = (text) => text.slice(1, -1).replaceAll(/\\(.)/g, (_, character) => ESCAPES[character] ?? character);

export function testsDeclaredIn(source, { isTypeScript, hasMarkup }) {
  const { tokens } = parse(source.replace(/^#!.*/, ''), hasMarkup, isTypeScript, false);
  const lineStarts = [0];
  for (let at = source.indexOf('\n'); at >= 0; at = source.indexOf('\n', at + 1)) lineStarts.push(at + 1);
  const lineOf = (offset) => {
    let [low, high] = [0, lineStarts.length];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (lineStarts[middle] <= offset) low = middle;
      else high = middle;
    }
    return low + 1;
  };
  const textOf = ({ start, end }) => source.slice(start, end);
  const isA = (index, type) => tokens[index]?.type === type;

  const closingOf = (index) => {
    let depth = 0;
    for (let i = index; i < tokens.length; i++) {
      if (OPENING.has(tokens[i].type)) depth++;
      else if (CLOSING.has(tokens[i].type) && --depth === 0) return i;
    }
    return tokens.length - 1;
  };
  const closingBackquote = (index) => {
    let i = index + 1;
    while (i < tokens.length && !isA(i, TokenType.backQuote)) i = isA(i, TokenType.dollarBraceL) ? closingOf(i) + 1 : i + 1;
    return i;
  };

  function declarationAt(index) {
    const word = textOf(tokens[index]);
    const isSuite = SUITES.includes(word);
    if (!isA(index, TokenType.name) || !(isSuite || TESTS.includes(word)) || isA(index - 1, TokenType.dot)) return undefined;
    let at = index + 1;
    let isRepeated = false;
    while (isA(at, TokenType.dot)) {
      const modifier = textOf(tokens[at + 1]);
      at += 2;
      if (['each', 'for', 'skipIf', 'runIf'].includes(modifier)) {
        isRepeated ||= modifier === 'each' || modifier === 'for';
        at = (isA(at, TokenType.backQuote) ? closingBackquote(at) : closingOf(at)) + 1;
      }
    }
    if (!isA(at, TokenType.parenL)) return undefined;
    const first = at + 1;
    const close = closingOf(at);
    let name;
    if (isA(first, TokenType.string)) name = unquoted(textOf(tokens[first]));
    else if (isA(first, TokenType.backQuote)) {
      const end = closingBackquote(first);
      name = source.slice(tokens[first].end, tokens[end].start);
      isRepeated ||= end > first + 2;
    } else return undefined;
    return { name, isSuite, isRepeated, first, close, lines: [lineOf(tokens[index].start), lineOf(tokens[close].start)] };
  }

  function between(start, end) {
    const found = [];
    for (let i = start; i < end; i++) {
      const declaration = declarationAt(i);
      if (!declaration) continue;
      const { name, isSuite, isRepeated, first, close, lines } = declaration;
      const children = isSuite ? between(first, close) : [];
      if (!isSuite || children.length) found.push({ name, isSuite, isRepeated, lines, children });
      i = close;
    }
    return found;
  }
  return between(0, tokens.length);
}
