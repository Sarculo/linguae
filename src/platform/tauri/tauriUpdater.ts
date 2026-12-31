import { invoke } from '@tauri-apps/api/core';
import type { InstallUpdateResult, PlatformUpdater, UpdateCheckResult } from '../types';

export class TauriUpdater implements PlatformUpdater {
  getAppVersion(): Promise<string> {
    return invoke('linguae_get_app_version');
  }

  checkForUpdate(): Promise<UpdateCheckResult> {
    return invoke('linguae_check_for_update');
  }

  downloadAndInstallUpdate(check: UpdateCheckResult): Promise<InstallUpdateResult> {
    return invoke('linguae_download_and_install_update', { check });
  }
}
