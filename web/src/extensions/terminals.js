import { WorkerExtHostTerminalService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/api/common/extHostTerminalService';
import { TaskDTO, TaskHandleDTO, CustomExecutionDTO, WorkerExtHostTask } from '@codingame/monaco-vscode-api/vscode/vs/workbench/api/common/extHostTask';

Object.defineProperty(WorkerExtHostTerminalService.prototype, '_hasRemoteAuthority', { get: () => true, set() {} });

const { registerTaskSystem } = WorkerExtHostTask.prototype;
Object.assign(WorkerExtHostTask.prototype, {
  registerTaskSystem() {
    registerTaskSystem.call(this, 'file', { scheme: 'file', authority: '', platform: 'linux' });
    this._proxy.$registerSupportedExecutions(true, true, true);
  },
  async executeTask(extension, task) {
    const known = task._id !== undefined;
    if (!known && !task.execution) throw new Error('Tasks to execute must include an execution');
    const dto = known ? TaskHandleDTO.from(task, this._workspaceProvider) : TaskDTO.from(task, extension);
    if (!dto) throw new Error('Task is not valid');
    if (!known && CustomExecutionDTO.is(dto.execution)) await this.addCustomExecution(dto, task);
    const execution = await this.getTaskExecution(await this._proxy.$getTaskExecution(dto), task);
    this._proxy.$executeTask(dto).catch(() => {});
    return execution;
  },
  provideTasksInternal(validTypes, registrations, handler, provided) {
    const tasks = [];
    for (const task of provided ?? []) {
      const dto = TaskDTO.from(task, handler.extension);
      if (!dto) continue;
      tasks.push(dto);
      if (CustomExecutionDTO.is(dto.execution)) registrations.push(this.addCustomExecution(dto, task, handler));
    }
    return { tasks, extension: handler.extension };
  },
  resolveTaskInternal: async (task) => task,
  $resolveVariables: async (folder, { variables }) => ({ variables: Object.fromEntries(variables.map((variable) => [variable, variable])) }),
  $jsonTasksSupported: async () => true,
});
