import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ArrowUpRight, Clock3, Gamepad2, Library, MessageCircle, Trophy, User, X } from 'lucide-react'
import { useGameStore } from '../../store/gameStore'
import { fetchUserProfile } from '../../services/socialService'
import { formatLastSeen } from '../../services/assetHelper'
import { formatProfileTime, profileSocialUrl, safeProfileMedia } from '../../services/profileModel'
import { fetchSteamUserProfile } from '../../services/steamService'
import type { EclipseFriend } from '../../types/game'
import { ProfileAvatar } from '../profile/ProfileAvatar'
import { PictureImage } from './BigPictureArtwork'

async function loadProfile(id: string): Promise<Partial<EclipseFriend> | null> {
  const profile = await fetchUserProfile(id)
  if (profile) return profile
  if (!/^\d{17}$/.test(id)) return null
  const steam = await fetchSteamUserProfile(id)
  if (!steam?.steamId64) return null
  return {
    username: steam.username, avatarUrl: steam.avatarFull, steamProfileUrl: 'https://steamcommunity.com/profiles/' + steam.steamId64,
    status: steam.onlineState === 'in-game' ? 'ingame' : steam.onlineState === 'online' ? 'online' : 'offline',
    currentGame: steam.stateMessage?.replace(/<[^>]+>/g, ' ').replace(/^in-game:?\s*/i, '').trim(),
  }
}

export function BigPictureFriendProfile({ id, de, back, close, chat, openProfile }: {
  id: string; de: boolean; back: () => void; close: () => void; chat: (id: string) => void
  openProfile?: (id: string) => void
}) {
  const account = useGameStore(state => state.settings.userUid)
  const friend = useGameStore(state => state.settings.eclipseFriends?.find(entry => entry.id === id))
  const request = useGameStore(state => state.settings.incomingFriendRequests?.find(entry => entry.fromUid === id))
  const { data, isFetching, refetch } = useQuery({
    queryKey: ['big-picture', 'friend-profile', account, id],
    queryFn: () => loadProfile(id),
    retry: false, staleTime: 60_000, gcTime: 120_000, refetchOnWindowFocus: false,
  })
  const name = data?.username || friend?.username || request?.fromUsername
  const profile = data ?? friend
  const language = de ? 'de' : 'en'
  const status = friend?.status ?? data?.status
  const playing = status === 'ingame'
  const game = playing ? (friend?.currentGame || data?.currentGame) : undefined
  const lastSeen = status === 'offline' ? formatLastSeen(friend?.lastSeen ?? data?.lastSeen, language) : undefined
  const banner = safeProfileMedia(profile?.bannerUrl)
  const steam = typeof profile?.steamProfileUrl === 'string' ? profileSocialUrl(profile.steamProfileUrl, 'steam') : undefined
  const showPlaytime = friend?.showPlaytime !== false && data?.showPlaytime !== false
  const showSteamStats = friend?.showSteamStats !== false && data?.showSteamStats !== false
  const pinned = Array.isArray(profile?.pinnedGames) ? profile.pinnedGames : []
  const topPlayed = showPlaytime && Array.isArray(profile?.topPlayedGames) ? profile.topPlayedGames : []
  const pinnedGames = pinned.filter(entry => typeof entry?.name === 'string' && entry.name.trim())
  const games = (pinnedGames.length ? pinnedGames : topPlayed.filter(entry => typeof entry?.name === 'string' && entry.name.trim())).slice(0, 3)
  const time = profile?.totalPlaytimeMins
  const libraryCount = profile?.totalLibraryCount
  const steamLevel = profile?.steamLevel
  const stats = [
    { label: de ? 'Spielzeit' : 'Play time', icon: Clock3, value: showPlaytime && typeof time === 'number' && Number.isFinite(time) && time >= 0 ? formatProfileTime(time, language) : undefined },
    { label: de ? 'Bibliothek' : 'Library', icon: Library, value: typeof libraryCount === 'number' && Number.isSafeInteger(libraryCount) && libraryCount >= 0 ? libraryCount.toLocaleString(language) : undefined },
    { label: de ? 'Steam-Level' : 'Steam level', icon: Trophy, value: showSteamStats && typeof steamLevel === 'number' && Number.isSafeInteger(steamLevel) && steamLevel >= 0 ? steamLevel.toLocaleString(language) : undefined },
  ].filter(stat => stat.value !== undefined)
  const bio = typeof profile?.bio === 'string' ? profile.bio.trim() : ''
  const canChat = !!friend && (!!friend.friendCode || !/^\d{17}$/.test(friend.id))

  return <section className="bp-friend-profile" data-bp-friend-profile aria-label={de ? 'Freundesprofil' : 'Friend profile'}>
    <header className="bp-friend-profile-nav">
      <button data-bp-focus data-bp-profile-back type="button" className="bp-soft-button" onClick={back}><ArrowLeft size={18}/>{de ? 'Zurück' : 'Back'}</button>
      <button data-bp-focus type="button" className="bp-soft-button" aria-label={de ? 'Freunde schließen' : 'Close friends'} onClick={close}><X size={19}/></button>
    </header>
    {name ? <>
      <div className="bp-friend-profile-header">
        <div className="bp-friend-profile-banner">{banner && <PictureImage sources={[banner]} eager fallback={<span/>}/>}</div>
        <div className="bp-friend-profile-identity">
          <ProfileAvatar avatar={data?.avatarUrl || friend?.avatarUrl || request?.fromAvatarUrl} name={name}
            steamFrame={data?.steamAvatarFrameUrl} steamFrameStatic={data?.steamAvatarFrameStaticUrl} online={status === 'online'} playing={playing}/>
          <div><h2>{name}</h2>{status && <p data-presence={status}>{playing ? (de ? 'Im Spiel' : 'In game') : status === 'online' ? 'Online' : 'Offline'}</p>}</div>
        </div>
      </div>
      <div className="bp-friend-profile-body">
        {(openProfile || canChat || steam) && <div className="bp-friend-profile-actions">
          {openProfile && <button data-bp-focus data-friend-open-profile type="button" className="bp-play bp-friend-profile-open" onClick={() => openProfile(id)}>
            <User size={17} aria-hidden="true"/>{de ? 'Profil öffnen' : 'Open profile'}<ArrowRight size={18} aria-hidden="true"/>
          </button>}
          {canChat && <button data-bp-focus type="button" className={openProfile ? 'bp-soft-button' : 'bp-play'} onClick={() => chat(id)}><MessageCircle size={17} aria-hidden="true"/>{de ? 'Nachricht' : 'Message'}</button>}
          {steam && <button data-bp-focus type="button" className="bp-soft-button" onClick={() => void window.electronAPI?.openUrl?.(steam).catch(() => {})}>Steam<ArrowUpRight size={16} aria-hidden="true"/></button>}
        </div>}
        {(game || (lastSeen && lastSeen !== 'Offline')) && <div className="bp-friend-profile-activity">
          {game ? <Gamepad2 size={18} aria-hidden="true"/> : <Clock3 size={18} aria-hidden="true"/>}
          <div>{game ? <><span>{de ? 'Spielt gerade' : 'Currently playing'}</span><strong>{game}</strong></> : lastSeen}</div>
        </div>}
        {stats.length > 0 && <dl className="bp-friend-profile-stats">
          {stats.map(({ label, icon: Icon, value }) => <div key={label} className="bp-friend-profile-stat">
            <dt><Icon size={15} aria-hidden="true"/>{label}</dt><dd>{value}</dd>
          </div>)}
        </dl>}
        {bio && <section className="bp-friend-profile-about"><h3>{de ? 'Über mich' : 'About'}</h3><p className="bp-friend-profile-bio">{bio}</p></section>}
        {games.length > 0 && <section className="bp-friend-profile-games">
          <h3>{pinnedGames.length ? (de ? 'Angepinnte Spiele' : 'Pinned games') : (de ? 'Meistgespielt' : 'Most played')}</h3>
          <ul>{games.map((entry, index) => <li key={`${entry.id}-${index}`}>
            <Gamepad2 size={16} aria-hidden="true"/><span>{entry.name}</span>
            {showPlaytime && typeof entry.playTimeMinutes === 'number' && Number.isFinite(entry.playTimeMinutes) && entry.playTimeMinutes > 0 &&
              <strong>{formatProfileTime(entry.playTimeMinutes, language)}</strong>}
          </li>)}</ul>
        </section>}
      </div>
    </> : <div className="bp-friend-profile-empty"><User size={29}/><p role="status">{isFetching ? (de ? 'Profil wird geladen …' : 'Loading profile…') : (de ? 'Profil konnte nicht geladen werden.' : 'Profile could not be loaded.')}</p>
      {!isFetching && <button data-bp-focus type="button" className="bp-soft-button" onClick={() => void refetch()}>{de ? 'Erneut versuchen' : 'Try again'}</button>}
    </div>}
  </section>
}
