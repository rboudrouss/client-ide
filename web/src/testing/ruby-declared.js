const GROUP = /^(\s*)(?:RSpec\.)?(?:x|f)?(?:describe|context|feature|it_behaves_like|it_should_behave_like|include_examples)\b[ (]\s*(.+?)\)?\s*(?:do(?:\s*\|.*\|)?)?\s*$/;
const TEST_CLASS = /^(\s*)class\s+([\w:]+)\s*<\s*[\w:]*Test(?:Case)?\b/;
const TEST = /^(\s*)(?:def\s+(test_\w+[?!]?)|(?:x|f)?(?:it|test|specify|scenario|example)\b(?!\s*[=.])(?:[ (]\s*(.+?)\)?)?\s*(?:do\b.*|(?<!#)\{(.*?)\}?\s*)$)/;
const SHARED = /^(\s*)(?:RSpec\.)?shared_(?:examples|examples_for|context)\b/;
const LITERAL = /^(["'])((?:\\.|(?!\1).)*)\1/;

export const asStep = (name) => name.replaceAll('::', '∷');
const nameOf = (text) => asStep(LITERAL.exec(text)?.[2] ?? text.replace(/,\s*(?::\w+|\w+:.*)$/, ''));

function declarationIn(line) {
  const [isTest, indentation, method, description, body] = TEST.exec(line) ?? [];
  if (isTest) return { indentation, name: method ?? nameOf(description ?? body?.trim() ?? 'example'), isRepeated: !method && (!LITERAL.test(description) || description.includes('#{')), isCase: true };
  const [isClass, before, name] = TEST_CLASS.exec(line) ?? [];
  if (isClass) return { indentation: before, name: nameOf(name) };
  const [isGroup, start, described] = GROUP.exec(line) ?? [];
  return isGroup && { indentation: start, name: nameOf(described) };
}

export function testsIn(file, text) {
  const lines = text.split('\n');
  const root = { id: file, indentation: '', children: [], end: lines.length };
  let above = [root];
  let sharedUntil = -1;
  lines.forEach((line, index) => {
    const [isShared, margin] = SHARED.exec(line) ?? [];
    const endOf = (indentation) => {
      if (/\bend\s*$|\}\s*$|^\s*def \w+(\(.*?\))? =/.test(line) || !/\bdo\b|^\s*(class|def)\b/.test(line)) return index;
      const length = lines.slice(index).findIndex((end) => new RegExp(`^${indentation}end\\b`).test(end));
      return length < 0 ? lines.length - 1 : index + length;
    };
    if (isShared) sharedUntil = Math.max(sharedUntil, endOf(margin));
    if (index <= sharedUntil) return;
    const { indentation, name, ...declaration } = declarationIn(line) ?? {};
    if (!name) return;
    above = above.filter(({ end }) => index <= end);
    const parent = above.at(-1);
    const end = endOf(indentation);
    const test = { ...declaration, id: `${parent.id}::${name}`, name, lines: [index + 1, end + 1], end, children: [] };
    parent.children.push(test);
    if (!test.isCase) above.push(test);
  });
  return root.children;
}
