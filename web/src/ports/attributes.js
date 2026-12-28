import { MainThreadTunnelService } from '@codingame/monaco-vscode-extensions-service-override/vscode/vs/workbench/api/browser/mainThreadTunnelService';

Object.assign(MainThreadTunnelService.prototype, {
  async $registerPortsAttributesProvider() {},
  async $unregisterPortsAttributesProvider() {},
});
