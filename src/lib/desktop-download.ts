/** DerniÃ¨re version publiÃ©e de Luna Desktop (Windows). */
import release from "./desktop-release.json";

export const DESKTOP_VERSION = release.version;
const releases = "https://github.com/Blue965/Luna-ai/releases";
export const DESKTOP_DOWNLOAD_URL = `${releases}/download/desktop-v${DESKTOP_VERSION}/Luna-Desktop-${DESKTOP_VERSION}-windows-x64.exe`;
export const DESKTOP_RELEASE_URL = `${releases}/tag/desktop-v${DESKTOP_VERSION}`;

