import React, { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useQueryClient } from '@tanstack/react-query'
import { warmHomeStartup } from '../../services/homeStartupArtwork'
import { Check, Play } from 'lucide-react'
import { useGameStore } from '../../store/gameStore'
import { useScanner } from '../../hooks/useScanner'
import { useTranslation } from '../../hooks/useTranslation'
import { useLaunchOverlay } from './LaunchOverlay'
import { prepareStartupLibrary, waitForStartupMinimum } from '../../services/startupLibrary'
import { getSidebarGameDetails, SIDEBAR_GAME_LIMIT, sortSidebarGames } from '../../services/sidebarGames'

interface SplashViewProps {
  onComplete: () => void
}

function getInitialAutoScan(): boolean {
  return useGameStore.getState().settings.autoScanSplash !== false
}

function getInitialScanSteam(): boolean {
  return useGameStore.getState().settings.scanUninstalledSteam !== false
}

export function SplashView({ onComplete }: SplashViewProps) {
  const updateSettings = useGameStore(state => state.updateSettings)
  const scanMessage = useGameStore(state => state.scanMessage)
  const { scan } = useScanner()
  const { language } = useTranslation()
  const queryClient = useQueryClient()

  const [autoScanEnabled] = useState(getInitialAutoScan)
  const [userClickedStart, setUserClickedStart] = useState(false)
  const [progress, setProgress] = useState(10)
  const [statusText, setStatusText] = useState(
    language === 'de' ? 'Bereite deine Bibliothek vor …' : 'Preparing your library…'
  )
  const [isDone, setIsDone] = useState(false)
  const isFinishedRef = useRef(false)
  const sequenceRunningRef = useRef(false)
  const preparationRef = useRef<AbortController | null>(null)
  const preparingArtworkRef = useRef(false)

  // Local settings toggles for manual start mode
  const [loadSteam, setLoadSteam] = useState(getInitialScanSteam)
  const [autoScanSplash, setAutoScanSplash] = useState(getInitialAutoScan)

  const finish = () => {
    if (!isFinishedRef.current) {
      isFinishedRef.current = true
      onComplete()
    }
  }

  // Sync external scanner messages if provided
  useEffect(() => {
    if (scanMessage && !isDone && !preparingArtworkRef.current) {
      setStatusText(scanMessage)
    }
  }, [scanMessage, isDone])

  const runProgressSequence = async (forceScan = false) => {
    if (sequenceRunningRef.current || isFinishedRef.current) return
    sequenceRunningRef.current = true
    const startedAt = Date.now()
    const abortController = new AbortController()
    preparationRef.current?.abort()
    preparationRef.current = abortController
    preparingArtworkRef.current = false
    const { launchInLibrary, launchInClips } = useGameStore.getState().settings
    if (!launchInLibrary && !launchInClips) void warmHomeStartup(queryClient, language, abortController.signal).catch(() => {})
    try {
      setProgress(20)
      setStatusText(language === 'de' ? 'Scanne installierte Spiele & erstelle Bibliothek...' : 'Scanning installed games & library...')

      const libraryViewReady = import('../library/LibraryView').catch(error => {
        console.warn('[SplashView] Library view will load when opened:', error)
      })
      const [result] = await Promise.all([prepareStartupLibrary({
        scan: forceScan || useGameStore.getState().settings.autoScan !== false ? scan : undefined,
        signal: abortController.signal,
        getGames: () => {
          const state = useGameStore.getState()
          return [
            ...(Array.isArray(state.installedGames) ? state.installedGames : []),
            ...(Array.isArray(state.library) ? state.library : []),
          ].filter(game => game && typeof game.name === 'string')
            .map(game => ({ ...game, isFavorite: state.favoriteIds.includes(game.id) || ('isFavorite' in game && game.isFavorite === true) }))
        },
        getSidebarGames: () => {
          const state = useGameStore.getState()
          return sortSidebarGames(state.installedGames, state.activeGame).slice(0, SIDEBAR_GAME_LIMIT)
            .map(game => ({ ...game, ...getSidebarGameDetails(game) }))
        },
        onProgress: update => {
          if (update.stage === 'icons' && update.completed < update.total) {
            preparingArtworkRef.current = true
            setStatusText((language === 'de' ? 'Lade Spiel-Icons · ' : 'Loading game icons · ') + update.completed + ' / ' + update.total)
          }
          if (update.stage === 'covers') {
            preparingArtworkRef.current = true
            setProgress(previous => Math.max(previous, update.total ? 35 + Math.round(update.completed / update.total * 62) : 97))
            setStatusText(language === 'de'
              ? `Bereite Cover vor · ${update.completed} / ${update.total}`
              : `Preparing artwork · ${update.completed} / ${update.total}`)
          }
        },
      }), libraryViewReady])
      if (abortController.signal.aborted) return

      setProgress(100)
      setIsDone(true)
      setStatusText(result.timedOut || result.failed > 0
        ? (language === 'de' ? 'Bibliothek bereit · Weitere Cover laden bei Bedarf' : 'Library ready · Remaining artwork loads on demand')
        : (language === 'de' ? `Bibliothek bereit · ${result.loaded} Cover geladen` : `Library ready · ${result.loaded} covers loaded`))
      await waitForStartupMinimum(startedAt, abortController.signal)
      if (!abortController.signal.aborted) finish()
    } catch (error) {
      console.error('[SplashView] Library preparation failed:', error)
      if (!abortController.signal.aborted) {
        setStatusText(language === 'de' ? 'Starte mit deiner gespeicherten Bibliothek…' : 'Starting with your saved library…')
        await waitForStartupMinimum(startedAt, abortController.signal)
        if (!abortController.signal.aborted) finish()
      }
    } finally { sequenceRunningRef.current = false }
  }

  // Scheduling avoids starting an orphaned scan during React StrictMode's probe mount.
  useEffect(() => {
    const timer = autoScanEnabled ? setTimeout(() => { void runProgressSequence() }, 0) : undefined
    return () => {
      clearTimeout(timer)
      preparationRef.current?.abort()
    }
  }, [])

  const handleManualStart = async () => {
    setUserClickedStart(true)
    updateSettings({
      scanUninstalledSteam: loadSteam,
      autoScanSplash: autoScanSplash,
    })
    await runProgressSequence(true)
  }

  const isScanningActive = autoScanEnabled || userClickedStart

  const actions = (
        <AnimatePresence mode="wait">
          {isScanningActive ? (
            /* ─── State 1: Active Progress & Loading Animation ─── */
            <motion.div 
              key="scanning"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="w-full space-y-3.5"
            >
              {/* Progress Track */}
              <div className="w-full h-1 bg-white/[0.08] rounded-full overflow-hidden relative">
                <motion.div 
                  className="launch-screen__progress-fill absolute left-0 top-0 bottom-0 rounded-full shadow-[0_0_12px_rgba(255,255,255,0.7)]"
                  animate={{ width: `${progress}%` }}
                  transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                />
              </div>

              {/* Status Row */}
              <div className="flex items-center justify-between text-xs px-0.5 min-h-[20px]">
                <div className="flex items-center gap-2 max-w-[280px]">
                  {isDone ? (
                    <Check size={13} className="text-white flex-shrink-0" />
                  ) : (
                    <div className="w-1.5 h-1.5 rounded-full bg-white animate-pulse flex-shrink-0" />
                  )}
                  <span className="text-white/60 font-medium tracking-wide truncate">
                    {isDone ? (language === 'de' ? 'Abgeschlossen' : 'Complete') : (language === 'de' ? 'Deine Bibliothek' : 'Your library')}
                  </span>
                </div>
                <span className="text-white/40 font-mono text-[11px] font-semibold flex-shrink-0">
                  {progress}%
                </span>
              </div>
            </motion.div>
          ) : (
            /* ─── State 2: Interactive Configuration Screen ─── */
            <motion.div 
              key="manual-options"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="w-full space-y-3"
            >
              {/* Option 1: Load Steam Library */}
              <label className="launch-screen__option flex items-start p-3 rounded-xl border border-white/10 hover:border-white/20 cursor-pointer transition-all duration-150 group">
                <div className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center mr-3 transition-colors flex-shrink-0 ${
                  loadSteam ? 'bg-white text-black' : 'bg-transparent border border-white/30 group-hover:border-white/50'
                }`}>
                  {loadSteam && <Check size={11} className="stroke-[3]" />}
                </div>
                <input 
                  type="checkbox" 
                  className="hidden" 
                  checked={loadSteam} 
                  onChange={(e) => setLoadSteam(e.target.checked)} 
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-white/90 group-hover:text-white transition-colors">
                    {language === 'de' ? 'Steam-Bibliothek laden' : 'Load Steam Library'}
                  </p>
                  <p className="text-[11px] text-white/40 mt-0.5">
                    {language === 'de' ? 'Nicht installierte Spiele einschließen' : 'Include uninstalled games'}
                  </p>
                </div>
              </label>

              {/* Option 2: Always Scan Automatically */}
              <label className="launch-screen__option flex items-start p-3 rounded-xl border border-white/10 hover:border-white/20 cursor-pointer transition-all duration-150 group">
                <div className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center mr-3 transition-colors flex-shrink-0 ${
                  autoScanSplash ? 'bg-white text-black' : 'bg-transparent border border-white/30 group-hover:border-white/50'
                }`}>
                  {autoScanSplash && <Check size={11} className="stroke-[3]" />}
                </div>
                <input 
                  type="checkbox" 
                  className="hidden" 
                  checked={autoScanSplash} 
                  onChange={(e) => setAutoScanSplash(e.target.checked)} 
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-white/90 group-hover:text-white transition-colors">
                    {language === 'de' ? 'Zukünftig automatisch starten' : 'Always scan automatically'}
                  </p>
                  <p className="text-[11px] text-white/40 mt-0.5">
                    {language === 'de' ? 'Bibliothek beim nächsten Start automatisch vorbereiten' : 'Prepare the library automatically on next launch'}
                  </p>
                </div>
              </label>

              {/* Launch Button */}
              <button
                onClick={handleManualStart}
                className="launch-screen__start w-full mt-2 py-3 active:scale-[0.99] text-black rounded-xl font-bold text-xs tracking-wider uppercase flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Play size={13} className="fill-black text-black" />
                <span>{language === 'de' ? 'Eclipse starten' : 'Launch Eclipse'}</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
  )
  useLaunchOverlay({
    className: 'splash-screen-overlay',
    message: isScanningActive ? statusText : (language === 'de' ? 'Bereit für dein nächstes Spiel.' : 'Ready for your next game.'),
    showLoader: isScanningActive,
    children: actions,
  })
  return null
}
