import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Airplay, ChevronDown, Maximize, Minimize, Minus, Pin, Square, Volume2, VolumeX, X } from 'lucide-react'
import {
  AIRPLAY_RESOLUTIONS, AIRPLAY_TOOLBAR_BUTTON, AIRPLAY_TOOLBAR_HEIGHT, AIRPLAY_VOLUME_PANEL, DEFAULT_AIRPLAY_QUALITY, DEFAULT_AIRPLAY_VOLUME, isAirPlayQuality,
  type AirPlayError, type AirPlayPlayerAction, type AirPlayQuality, type AirPlayStatus,
} from '../../types/airPlay'
import { SmoothCollapse } from '../shared/SmoothCollapse'
import './airplay-studio.css'

const storageKey = 'eclipse:airplay-quality'
const getApi = () => window.electronAPI?.stream?.airPlay
const language = (isDe: boolean) => (en: string, de: string) => isDe ? de : en
const toolbarStyle = {
  height: AIRPLAY_TOOLBAR_HEIGHT, paddingRight: AIRPLAY_TOOLBAR_BUTTON.rightPadding,
  '--airplay-button-width': `${AIRPLAY_TOOLBAR_BUTTON.width}px`, '--airplay-button-gap': `${AIRPLAY_TOOLBAR_BUTTON.gap}px`,
} as CSSProperties
const volumePanelStyle = {
  width: AIRPLAY_VOLUME_PANEL.width, height: AIRPLAY_VOLUME_PANEL.height,
  maxHeight: `calc(100% - ${AIRPLAY_TOOLBAR_HEIGHT}px)`,
  right: AIRPLAY_VOLUME_PANEL.inset, top: AIRPLAY_TOOLBAR_HEIGHT,
  borderRadius: `0 0 ${AIRPLAY_VOLUME_PANEL.radius}px ${AIRPLAY_VOLUME_PANEL.radius}px`,
}

function loadQuality(): AirPlayQuality {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (isAirPlayQuality(value)) return { ...DEFAULT_AIRPLAY_QUALITY, ...value }
  } catch { /* Local preferences are optional. */ }
  return DEFAULT_AIRPLAY_QUALITY
}

function useAirPlayStatus() {
  const api = getApi()
  const [status, setStatus] = useState<AirPlayStatus>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!api) return
    let active = true
    let receivedUpdate = false
    const unsubscribe = api.onStatus(next => {
      receivedUpdate = true
      if (active) setStatus(next)
    })
    void api.status().then(next => {
      if (active && !receivedUpdate) setStatus(next)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false; unsubscribe() }
  }, [api])

  return { api, status, failed, setFailed }
}

function receiverError(error: AirPlayError, t: ReturnType<typeof language>) {
  return {
    unsupported: t('AirPlay is available on Windows x64.', 'AirPlay ist unter Windows x64 verfügbar.'),
    missing: t('The AirPlay receiver is missing in this build.', 'Der AirPlay-Empfänger fehlt in diesem Build.'),
    startup: t('The AirPlay receiver could not start. Try again.', 'Der AirPlay-Empfänger konnte nicht starten. Versuche es erneut.'),
    discovery: t('AirPlay could not announce itself on the local network.', 'AirPlay konnte sich im lokalen Netzwerk nicht sichtbar machen.'),
    'network-port': t('The AirPlay port is in use. Close other AirPlay receivers and try again.', 'Der AirPlay-Port ist belegt. Schließe andere AirPlay-Empfänger und versuche es erneut.'),
    media: t('Windows could not open the AirPlay video or audio output.', 'Windows konnte die AirPlay-Bild- oder Tonausgabe nicht öffnen.'),
    exit: t('The receiver closed. Start it again to reconnect.', 'Der Empfänger wurde geschlossen. Starte ihn erneut, um dich zu verbinden.'),
  }[error]
}

export function AirPlaySettings({ isDe }: { isDe: boolean }) {
  const t = language(isDe)
  const { api, status, failed, setFailed } = useAirPlayStatus()
  const [open, setOpen] = useState(false)
  const [quality, setQuality] = useState(loadQuality)
  const [busy, setBusy] = useState(false)
  const detailsId = useId()
  const phase = status?.phase ?? 'idle'
  const active = phase !== 'idle' && phase !== 'error'
  const streaming = phase === 'streaming'
  const resolutionLabel = t('Target resolution', 'Zielauflösung')
  const labels = {
    idle: t('Mirror an iPhone or iPad to this PC', 'iPhone oder iPad auf diesen PC spiegeln'),
    starting: t('Starting receiver', 'Empfänger startet'),
    waiting: t('Waiting for a device', 'Wartet auf ein Gerät'),
    pairing: t('Pairing device', 'Gerät wird gekoppelt'),
    streaming: t('Screen mirroring active', 'Bildschirmsynchronisierung aktiv'),
    stopping: t('Stopping receiver', 'Empfänger wird beendet'),
    error: t('Receiver unavailable', 'Empfänger nicht verfügbar'),
  }
  const error = status?.error ?? (status?.availability !== 'available' ? status?.availability : undefined)

  const saveQuality = (next: AirPlayQuality) => {
    setQuality(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* Local preferences are optional. */ }
  }
  const toggleReceiver = async () => {
    if (!api || busy) return
    setBusy(true)
    setFailed(false)
    try {
      if (active) await api.stop()
      else await api.start(quality)
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }

  return <section className="airplay-settings-card settings-glass-card">
    <button type="button" className="airplay-settings-heading" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(value => !value)}>
      <span className="airplay-settings-icon" data-active={active}><Airplay size={16} /></span>
      <span className="airplay-settings-label">
        <strong>AirPlay</strong>
        <small role="status">{labels[phase]}</small>
      </span>
      <ChevronDown size={15} className="airplay-chevron" />
    </button>
    <div id={detailsId}>
      <SmoothCollapse open={open}>
        <div className="airplay-settings-body">
          <div className="airplay-settings-connection">
            <div>
              <strong>{status?.receiverName || 'AirPlay'}</strong>
              <p>{streaming ? t('The player opens in its own Eclipse window.', 'Der Player öffnet sich in einem eigenen Eclipse-Fenster.')
                : active ? t('Open Screen Mirroring on an iPhone or iPad on the same network.', 'Öffne die Bildschirmsynchronisierung auf einem iPhone oder iPad im selben Netzwerk.')
                  : t('Start the receiver to make it visible on your iPhone or iPad. Eclipse remembers this setting.', 'Starte den Empfänger, damit er auf deinem iPhone oder iPad erscheint. Eclipse merkt sich die Einstellung.')}</p>
            </div>
            {status?.pairingCode && <div className="airplay-settings-code" role="group" aria-label={t('AirPlay code', 'AirPlay-Code')}>
              <small>{t('AirPlay code', 'AirPlay-Code')}</small>
              <strong>{status.pairingCode}</strong>
            </div>}
            {streaming && <button type="button" className="airplay-secondary" onClick={() => void api?.player('show').catch(() => setFailed(true))}>
              {t('Show player', 'Player anzeigen')}
            </button>}
          </div>
          <fieldset disabled={active || busy || status?.availability !== 'available'} className="airplay-preferences">
            <div role="group" aria-label={resolutionLabel}>
              <span>{resolutionLabel}</span>
              <div className="airplay-options">
                {(Object.keys(AIRPLAY_RESOLUTIONS) as AirPlayQuality['resolution'][]).map(resolution =>
                  <button type="button" key={resolution} aria-pressed={quality.resolution === resolution}
                    onClick={() => saveQuality({ ...quality, resolution })}>{resolution}</button>)}
              </div>
            </div>
            <div role="group" aria-label={t('Frame rate', 'Bildrate')}>
              <span>{t('Frame rate', 'Bildrate')}</span>
              <div className="airplay-options">
                {([30, 60] as const).map(maxFps => <button type="button" key={maxFps} aria-pressed={quality.maxFps === maxFps}
                  onClick={() => saveQuality({ ...quality, maxFps })}>{maxFps} FPS</button>)}
              </div>
            </div>
            <div role="group" aria-label={t('Latency', 'Latenz')}>
              <span>{t('Latency', 'Latenz')}</span>
              <div className="airplay-options">
                <button type="button" aria-pressed={quality.latency !== 'synchronized'}
                  onClick={() => saveQuality({ ...quality, latency: 'low' })}>{t('Low latency', 'Geringe Latenz')}</button>
                <button type="button" aria-pressed={quality.latency === 'synchronized'}
                  onClick={() => saveQuality({ ...quality, latency: 'synchronized' })}>{t('A/V sync', 'Bild und Ton synchron')}</button>
              </div>
            </div>
          </fieldset>
          <footer className="airplay-settings-footer">
            <p>{quality.latency === 'synchronized'
              ? t('Keeps audio and video in sync. This can add delay.', 'Hält Bild und Ton synchron. Das kann die Verzögerung erhöhen.')
              : t('Displays frames sooner. Audio and video may drift slightly.', 'Zeigt das Bild früher. Bild und Ton können leicht auseinanderlaufen.')}</p>
            <button type="button" className="airplay-primary" onClick={() => void toggleReceiver()}
              disabled={busy || phase === 'stopping' || status?.availability !== 'available'}>
              {active ? <Square size={13} /> : <Airplay size={15} />}
              {active ? t('Stop receiver', 'Empfänger stoppen') : t('Start receiver', 'Empfänger starten')}
            </button>
          </footer>
          {(error || failed) && <p className="airplay-settings-error" role="alert">
            {error ? receiverError(error, t) : t('AirPlay controls are currently unavailable.', 'Die AirPlay-Steuerung ist gerade nicht erreichbar.')}
          </p>}
        </div>
      </SmoothCollapse>
    </div>
  </section>
}

export function AirPlayPlayer() {
  const { api, status } = useAirPlayStatus()
  const [isDe, setIsDe] = useState(false)
  const [localVolume, setLocalVolume] = useState<number>()
  const [volumeOpen, setVolumeOpen] = useState(false)
  const volumePanelVisible = useRef(false)
  const volumeCloseTimer = useRef<ReturnType<typeof setTimeout>>()
  const volumeButton = useRef<HTMLButtonElement>(null)
  const volumeSlider = useRef<HTMLInputElement>(null)
  const focusVolumeSlider = useRef(false)
  const volumePanelId = useId()
  const t = language(isDe)
  const run = (action: AirPlayPlayerAction) => { void api?.player(action).catch(() => {}) }
  const video = status?.incoming
  const player = status?.player
  const volume = localVolume ?? (player?.muted ? 0 : player?.volume) ?? DEFAULT_AIRPLAY_VOLUME
  const volumeLabel = t('AirPlay volume', 'AirPlay-Lautstärke')
  const muteLabel = volume === 0 ? t('Unmute', 'Ton einschalten') : t('Mute', 'Stummschalten')
  const videoLabel = t('Incoming stream', 'Empfangener Stream')
  const full = player?.fullScreen ? t('Exit fullscreen', 'Vollbild verlassen') : t('Fullscreen', 'Vollbild')
  const pin = t('Keep on top', 'Immer im Vordergrund')
  const minimize = t('Minimize', 'Minimieren')
  const close = t('Disconnect and close', 'Trennen und schließen')

  const openVolumePanel = () => {
    clearTimeout(volumeCloseTimer.current)
    if (player) setVolumeOpen(true)
  }
  const scheduleVolumeClose = () => {
    clearTimeout(volumeCloseTimer.current)
    // Allow the pointer to cross from the toolbar into the cutout in the native video window.
    volumeCloseTimer.current = setTimeout(() => {
      if (document.activeElement === volumeSlider.current) volumeButton.current?.focus()
      setVolumeOpen(false)
    }, 240)
  }

  useEffect(() => {
    let active = true
    void window.electronAPI?.getSettings().then(settings => {
      if (active) setIsDe(settings.language?.startsWith('de') ?? false)
    }).catch(() => {})
    return () => { active = false; clearTimeout(volumeCloseTimer.current) }
  }, [])

  useLayoutEffect(() => {
    if (volumeOpen && focusVolumeSlider.current) {
      focusVolumeSlider.current = false
      volumeSlider.current?.focus()
    }
    if (volumePanelVisible.current === volumeOpen) return
    volumePanelVisible.current = volumeOpen
    void api?.showVolumePanel(volumeOpen).catch(() => {})
  }, [api, volumeOpen])

  return <main className="airplay-player">
    <header className="airplay-player-toolbar drag-region" style={toolbarStyle}>
      <div className="airplay-player-heading"><Airplay size={17} /><div>
        <strong>AirPlay</strong>
        {video && <small title={`${videoLabel} · ${t('Target', 'Ziel')} ${status.quality.resolution}`}>{video.width} × {video.height}{video.fps !== undefined ? ' · ' + video.fps + ' FPS' : ''}</small>}
      </div></div>
      <div className="airplay-player-actions no-drag">
        <div className="airplay-player-volume"
          onPointerEnter={event => { if (event.pointerType === 'mouse') openVolumePanel() }}
          onPointerLeave={event => {
            if (event.pointerType === 'mouse' && !event.buttons) scheduleVolumeClose()
          }}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) scheduleVolumeClose() }}
          onKeyDown={event => {
            if (event.key !== 'Escape' || !volumeOpen) return
            event.stopPropagation()
            clearTimeout(volumeCloseTimer.current)
            volumeButton.current?.focus()
            setVolumeOpen(false)
          }}>
          <button type="button" ref={volumeButton} aria-label={muteLabel} aria-expanded={volumeOpen}
            aria-controls={volumeOpen ? volumePanelId : undefined} disabled={!player}
            onClick={() => { void api?.player('toggle-mute').then(() => setLocalVolume(undefined)).catch(() => {}) }}
            onKeyDown={event => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
              event.preventDefault()
              openVolumePanel()
              if (volumeOpen) volumeSlider.current?.focus()
              else focusVolumeSlider.current = true
            }}>
            {volume === 0 ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
          </button>
          {volumeOpen && <div className="airplay-volume-panel no-drag" style={volumePanelStyle} id={volumePanelId}
            onPointerEnter={openVolumePanel} onPointerDown={() => clearTimeout(volumeCloseTimer.current)}
            onFocus={() => clearTimeout(volumeCloseTimer.current)}>
            <div className="airplay-volume-controls">
              <input type="range" ref={volumeSlider} aria-label={volumeLabel} aria-orientation="vertical" aria-valuetext={volume + '%'} min={0} max={100} step={1}
                value={volume} style={{ '--airplay-volume': `${volume}%` } as CSSProperties} onChange={event => {
                  const value = event.currentTarget.valueAsNumber
                  setLocalVolume(value)
                  void api?.setVolume(value).catch(() => setLocalVolume(undefined))
                }} />
              <span aria-hidden="true">{volume}%</span>
            </div>
          </div>}
        </div>
        <button type="button" aria-label={pin} title={pin} aria-pressed={!!player?.alwaysOnTop} onClick={() => run('pin')}><Pin size={15} /></button>
        <button type="button" aria-label={full} title={full} aria-pressed={!!player?.fullScreen} onClick={() => run('fullscreen')}>
          {player?.fullScreen ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
        <button type="button" aria-label={minimize} title={minimize} onClick={() => run('minimize')}><Minus size={16} /></button>
        <button type="button" aria-label={close} title={close} onClick={() => run('close')}><X size={17} /></button>
      </div>
    </header>
    <div className="airplay-player-surface">
      {status?.phase !== 'streaming' && <p role="status">{t('Waiting for a device', 'Wartet auf ein Gerät')}</p>}
    </div>
  </main>
}
