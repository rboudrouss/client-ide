import * as vscode from 'vscode';

const COLORS = {
  '--page': 'editor-background',
  '--side': 'titleBar-activeBackground',
  '--border': 'sideBar-border',
  '--text': 'descriptionForeground',
  '--accent': 'progressBar-background',
};

function takeColors() {
  const shown = getComputedStyle(document.querySelector('.monaco-workbench'));
  const colors = Object.fromEntries(Object.entries(COLORS).map(([name, color]) => [name, shown.getPropertyValue(`--vscode-${color}`) || 'transparent']));
  for (const [name, color] of Object.entries(colors)) document.documentElement.style.setProperty(name, color);
  document.querySelector('meta[name=theme-color]').content = colors['--side'];
  localStorage.setItem('colors', JSON.stringify(colors));
}

export function followTheme() {
  takeColors();
  vscode.window.onDidChangeActiveColorTheme(() => requestAnimationFrame(takeColors));
}
