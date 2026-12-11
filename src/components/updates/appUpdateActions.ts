import { useGameStore } from '../../store/gameStore'
import { useUIStore } from '../../store/uiStore'
import { translate, type TranslationKey } from '../../i18n/translate'

export async function runUpdateAction(action: 'check' | 'install') {
  const api = window.electronAPI
  let message: TranslationKey | undefined
  try {
    const result = await (action === 'install' ? api?.installUpdate?.() : api?.checkUpdate?.())
    if (!result || (!result.success && result.reason === 'unsupported')) message = 'uiUpdateUnsupported'
    else if (!result.success && result.reason === 'busy') message = 'uiUpdateBusy'
    else if (!result.success && result.reason === 'install') message = 'uiUpdateInstallFailed'
  } catch (error) {
    console.warn('[Updater] Could not reach the update service:', error)
    message = action === 'install' ? 'uiUpdateInstallFailed' : 'uiUpdateCheckFailed'
  }
  if (message) {
    const language = useGameStore.getState().settings.language === 'en' ? 'en' : 'de'
    useUIStore.getState().showNotification(translate(language, message), 'info', translate(language, 'uiSystemUpdate'))
  }
}
