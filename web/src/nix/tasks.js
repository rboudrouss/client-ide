import * as vscode from 'vscode';

const TASKS = [['build'], ['run'], ['flake', 'check'], ['flake', 'update'], ['fmt']];
const GROUPS = { build: vscode.TaskGroup.Build, 'flake check': vscode.TaskGroup.Test };

export function nixTask(command, args = []) {
  const words = [...command.split(' '), ...args];
  const task = new vscode.Task({ type: 'nix', command, args }, vscode.TaskScope.Workspace, words.join(' '), 'nix', new vscode.ShellExecution('nix', words), []);
  task.group = GROUPS[command];
  return task;
}

export const runNix = (command, args) => vscode.tasks.executeTask(nixTask(command, args));

export const provideNixTasks = (hasFlake) => vscode.tasks.registerTaskProvider('nix', {
  provideTasks: async () => (await hasFlake() ? TASKS.map((words) => nixTask(words.join(' '))) : []),
  resolveTask: ({ definition: { command, args } }) => nixTask(command, args),
});
