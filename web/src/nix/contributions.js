const VIEW = 'client-ide.flake';
const HAS_FLAKE = 'client-ide.hasFlake';
const COMMANDS = {
  run: { title: 'Run', icon: '$(play)', of: ['program'] },
  build: { title: 'Build', icon: '$(tools)', of: ['program', 'package'] },
  loadShell: { title: 'Load as Development Shell', icon: '$(terminal)', of: ['shell'] },
  updateInput: { title: 'Update', icon: '$(sync)', of: ['input'] },
};

const idOf = (name) => `client-ide.nix.item.${name}`;

export const NIX_CONTRIBUTIONS = {
  commands: Object.entries(COMMANDS).map(([name, { title, icon }]) => ({ command: idOf(name), title, icon, category: 'Nix' })),
  menus: {
    commandPalette: Object.keys(COMMANDS).map((name) => ({ command: idOf(name), when: 'false' })),
    'view/item/context': Object.entries(COMMANDS).flatMap(([name, { of }]) => of.map((kind) => ({ command: idOf(name), when: `view == ${VIEW} && viewItem == ${kind}`, group: 'inline' }))),
  },
  taskDefinitions: [{ type: 'nix', required: ['command'], properties: { command: { type: 'string', description: 'The command given to nix, for example "build".' }, args: { type: 'array', description: 'Its arguments.' } } }],
  views: { explorer: [{ id: VIEW, name: 'Flake', when: HAS_FLAKE, visibility: 'collapsed' }] },
};
