import getAccessibility from '@codingame/monaco-vscode-accessibility-service-override';
import getAuthentication from '@codingame/monaco-vscode-authentication-service-override';
import getComments from '@codingame/monaco-vscode-comments-service-override';
import getConfiguration from '@codingame/monaco-vscode-configuration-service-override';
import getDebug from '@codingame/monaco-vscode-debug-service-override';
import getDialogs from '@codingame/monaco-vscode-dialogs-service-override';
import getEmmet from '@codingame/monaco-vscode-emmet-service-override';
import getEnvironment from '@codingame/monaco-vscode-environment-service-override';
import getExplorer from '@codingame/monaco-vscode-explorer-service-override';
import getGallery from '@codingame/monaco-vscode-extension-gallery-service-override';
import getExtensions from '@codingame/monaco-vscode-extensions-service-override';
import getKeybindings from '@codingame/monaco-vscode-keybindings-service-override';
import getLanguageDetection from '@codingame/monaco-vscode-language-detection-worker-service-override';
import getLanguages from '@codingame/monaco-vscode-languages-service-override';
import getLifecycle from '@codingame/monaco-vscode-lifecycle-service-override';
import getLog from '@codingame/monaco-vscode-log-service-override';
import getMarkers from '@codingame/monaco-vscode-markers-service-override';
import getModel from '@codingame/monaco-vscode-model-service-override';
import getMultiDiffEditor from '@codingame/monaco-vscode-multi-diff-editor-service-override';
import getNotebook from '@codingame/monaco-vscode-notebook-service-override';
import getNotifications from '@codingame/monaco-vscode-notifications-service-override';
import getOutline from '@codingame/monaco-vscode-outline-service-override';
import getOutput from '@codingame/monaco-vscode-output-service-override';
import getPreferences from '@codingame/monaco-vscode-preferences-service-override';
import getQuickAccess from '@codingame/monaco-vscode-quickaccess-service-override';
import getScm from '@codingame/monaco-vscode-scm-service-override';
import getSearch from '@codingame/monaco-vscode-search-service-override';
import getSecretStorage from '@codingame/monaco-vscode-secret-storage-service-override';
import getSnippets from '@codingame/monaco-vscode-snippets-service-override';
import getStorage from '@codingame/monaco-vscode-storage-service-override';
import getTask from '@codingame/monaco-vscode-task-service-override';
import getTerminal from '@codingame/monaco-vscode-terminal-service-override';
import getTesting from '@codingame/monaco-vscode-testing-service-override';
import getTextmate from '@codingame/monaco-vscode-textmate-service-override';
import getTheme from '@codingame/monaco-vscode-theme-service-override';
import getTimeline from '@codingame/monaco-vscode-timeline-service-override';
import getUserDataProfile from '@codingame/monaco-vscode-user-data-profile-service-override';
import getBanner from '@codingame/monaco-vscode-view-banner-service-override';
import getStatusBar from '@codingame/monaco-vscode-view-status-bar-service-override';
import getTitleBar from '@codingame/monaco-vscode-view-title-bar-service-override';
import getWalkthrough from '@codingame/monaco-vscode-walkthrough-service-override';
import getWelcome from '@codingame/monaco-vscode-welcome-service-override';
import getWorkbench from '@codingame/monaco-vscode-workbench-service-override';
import getWorkingCopy from '@codingame/monaco-vscode-working-copy-service-override';
import getWorkspaceTrust from '@codingame/monaco-vscode-workspace-trust-service-override';

export const services = (terminals) => ({
  ...getLog(),
  ...getExtensions({ enableWorkerExtensionHost: true }),
  ...getModel(),
  ...getNotifications(),
  ...getDialogs(),
  ...getConfiguration(),
  ...getKeybindings(),
  ...getTextmate(),
  ...getTheme(),
  ...getLanguages(),
  ...getPreferences(),
  ...getOutline(),
  ...getBanner(),
  ...getStatusBar(),
  ...getTitleBar(),
  ...getSnippets(),
  ...getOutput(),
  ...getTerminal(terminals),
  ...getSearch(),
  ...getMarkers(),
  ...getStorage(),
  ...getLifecycle(),
  ...getEnvironment(),
  ...getWorkspaceTrust(),
  ...getWorkingCopy(),
  ...getScm(),
  ...getExplorer(),
  ...getQuickAccess({ isKeybindingConfigurationVisible: () => true, shouldUseGlobalPicker: () => true }),
  ...getGallery({ webOnly: true }),
  ...getAccessibility(),
  ...getAuthentication(),
  ...getComments(),
  ...getDebug(),
  ...getEmmet(),
  ...getLanguageDetection(),
  ...getMultiDiffEditor(),
  ...getNotebook(),
  ...getSecretStorage(),
  ...getTask(),
  ...getTesting(),
  ...getTimeline(),
  ...getUserDataProfile(),
  ...getWalkthrough(),
  ...getWelcome(),
  ...getWorkbench(),
});
