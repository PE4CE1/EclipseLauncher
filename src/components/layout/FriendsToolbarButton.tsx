import { Users } from 'lucide-react'
import { useTranslation } from '../../hooks/useTranslation'
import { useGameStore } from '../../store/gameStore'
import { useUIStore } from '../../store/uiStore'
import { normalizeFriendsPresentation } from '../../types/appearance'
import './topbar-actions.css'

export function FriendsToolbarButton() {
  const enabled = useGameStore(state => normalizeFriendsPresentation(state.settings.friendsPresentation) === 'drawer')
  const hasRequests = useGameStore(state => !!state.settings.incomingFriendRequests?.length)
  const open = useUIStore(state => state.isFriendsOpen)
  const { t } = useTranslation()
  if (!enabled) return null

  const label = t('uiOpenFriends')
  const show = () => {
    const ui = useUIStore.getState()
    ui.setIsNotificationDropdownOpen(false)
    if (window.electronAPI?.openFriendsWindow) void window.electronAPI.openFriendsWindow()
    else ui.setIsFriendsOpen(true)
  }
  return <button id="topbar-friends-btn" type="button" className="topbar-action topbar-icon-action"
    aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? 'desktop-friends-sidebar' : undefined} data-open={open || undefined} onClick={show}>
    <Users size={15} aria-hidden="true" />
    {hasRequests && <span className="topbar-unread-dot" aria-hidden="true" />}
  </button>
}
