import { MessageSquare, Volume2 } from 'lucide-react'
import { useGameStore } from '../../store/gameStore'
import { persistAppSettings } from '../../services/settingsPersistence'
import { getChatNotificationPreferences, INHERIT_NOTIFICATION_SOUND, previewChatNotification } from '../../services/notificationService'
import { getNotificationSoundPresetId, getSoundPresets, playNotificationSound } from '../../services/soundService'
import { SettingsRange, SettingsRow, SettingsSelect, SettingsToggle } from '../clips/ClipSettingsControls'
import '../clips/clip-settings.css'

const button = "inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 transition-colors hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed"

export function ChatNotificationSettings() {
  const settings = useGameStore(state => state.settings), de = settings.language === 'de'
  const presets = getSoundPresets(de ? 'de' : 'en')
  const preferences = getChatNotificationPreferences(settings)
  const chosen = presets.find(preset => preset.id === getNotificationSoundPresetId(preferences.preset)) ?? presets[0]
  const selected = settings.chatNotificationPreset === INHERIT_NOTIFICATION_SOUND ? INHERIT_NOTIFICATION_SOUND : chosen.id
  return <section className="settings-glass-card rounded-xl border border-white/10 p-5" data-chat-notification-settings>
    <h3 className="text-sm font-semibold text-white mb-1">{de ? 'Nachrichten von Freunden' : 'Friend messages'}</h3>
    <p className="text-xs text-white/40 mb-4">{de ? 'Einzelne Freunde kannst du direkt im Chat oder über die drei Punkte stummschalten.' : 'Mute individual friends in the chat or through their three-dot menu.'}</p>
    <SettingsToggle title={de ? 'Nachrichten-Popups' : 'Message popups'} checked={settings.chatNotificationPopups !== false} onChange={() => { void persistAppSettings({ chatNotificationPopups: settings.chatNotificationPopups === false }) }}/>
    <SettingsToggle title={de ? 'Nachrichtenton' : 'Message sound'} checked={settings.chatNotificationSound !== false} onChange={() => { void persistAppSettings({ chatNotificationSound: settings.chatNotificationSound === false }) }}/>
    <SettingsSelect id="chat-notification-preset" title={de ? 'Ton für Nachrichten' : 'Message tone'} description={chosen.desc}
      value={selected} options={[...presets.map(({ id, name }) => ({ value: id, label: name })), { value: INHERIT_NOTIFICATION_SOUND, label: de ? 'Allgemeinen Ton verwenden' : 'Use general notification sound' }]}
      onChange={value => { void persistAppSettings({ chatNotificationPreset: value }) }}/>
    <SettingsRange id="chat-notification-volume" title={de ? 'Lautstärke für Nachrichten' : 'Message volume'}
      value={preferences.volume} onChange={value => { void persistAppSettings({ chatNotificationVolume: value }) }}/>
    <SettingsRow title={de ? 'Vorschau' : 'Preview'} description={de ? 'Die Testnachricht verwendet deine aktuellen Einstellungen.' : 'The test message uses your current settings.'}>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className={button} disabled={chosen.id === 'silent' || preferences.volume === 0} onClick={() => playNotificationSound(chosen.id, preferences.volume)} data-chat-sound-preview>
          <Volume2 size={14} aria-hidden="true"/>{de ? 'Ton anhören' : 'Play sound'}
        </button>
        <button type="button" className={button} disabled={!preferences.popup && !preferences.sound} onClick={previewChatNotification} data-chat-notification-preview>
          <MessageSquare size={14} aria-hidden="true"/>{de ? 'Testnachricht anzeigen' : 'Preview test message'}
        </button>
      </div>
    </SettingsRow>
    <p className="mt-3 text-xs text-white/50">
      <a className="underline underline-offset-2 hover:text-white" href="https://notificationsounds.com/notification-sounds/just-maybe-577" target="_blank" rel="noreferrer">Just Maybe</a>
      {' & '}
      <a className="underline underline-offset-2 hover:text-white" href="https://notificationsounds.com/notification-sounds/me-too-603" target="_blank" rel="noreferrer">Me Too!</a>
      {de ? ' von Notification Sounds · ' : ' by Notification Sounds · '}
      <a className="underline underline-offset-2 hover:text-white" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
    </p>
  </section>
}
