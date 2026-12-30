import { AbstractExtensionGalleryService } from '@codingame/monaco-vscode-extension-gallery-service-override/vscode/vs/platform/extensionManagement/common/extensionGalleryService';

export const MACHINE_PLATFORM = 'alpine-arm64';
const SUITABLE = [MACHINE_PLATFORM, 'linux-arm64', 'universal', undefined, 'web'];
const PRE_RELEASE = 'Microsoft.VisualStudio.Code.PreRelease';

const BETTER_WITHOUT_PROGRAMS = ['redhat.java', 'rust-lang.rust-analyzer'];

const isSuitable = ({ targetPlatform }) => SUITABLE.includes(targetPlatform);
const isPreRelease = ({ properties }) => properties?.some(({ key, value }) => key === PRE_RELEASE && value === 'true');

function forMachine({ publisher, extensionName, versions }) {
  const preferred = BETTER_WITHOUT_PROGRAMS.includes(`${publisher.publisherName}.${extensionName}`.toLowerCase()) ? ['universal', ...SUITABLE] : SUITABLE;
  const best = new Map();
  for (const version of versions.filter(isSuitable)) {
    const chosen = best.get(version.version);
    if (!chosen || preferred.indexOf(version.targetPlatform) < preferred.indexOf(chosen.targetPlatform)) best.set(version.version, version);
  }
  return best.size ? [...best.values()] : versions;
}

const latestForMachine = (extension) => {
  const [latest, ...others] = forMachine(extension);
  return isPreRelease(latest) ? [latest] : [latest, ...others];
};

export function chooseVersionsForMachine() {
  const service = AbstractExtensionGalleryService.prototype;
  const { queryRawGalleryExtensions: query, getLatestRawGalleryExtension: getLatest } = service;
  service.queryRawGalleryExtensions = async function queryForMachine(request, ...rest) {
    const { galleryExtensions, ...answer } = await query.call(this, request, ...rest);
    const choose = request.flags.includes('IncludeLatestVersionOnly') ? latestForMachine : forMachine;
    return { ...answer, galleryExtensions: galleryExtensions.map((extension) => ({ ...extension, versions: choose(extension) })) };
  };
  service.getLatestRawGalleryExtension = async function getLatestForMachine(...request) {
    const extension = await getLatest.apply(this, request);
    return extension && { ...extension, versions: forMachine(extension) };
  };
}
