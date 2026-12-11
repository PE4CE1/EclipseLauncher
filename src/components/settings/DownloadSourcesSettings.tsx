import { Download, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { Dispatch, SetStateAction } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import { useSourceStore } from '../../store/sourceStore'
import { useUIStore } from '../../store/uiStore'
import { SourceConnection } from './SourceConnection'

export type DownloadSourcesDraft = { input: string; open: boolean; importing: boolean }

export function DownloadSourcesSettings({ draft, setDraft }: {
  draft: DownloadSourcesDraft
  setDraft: Dispatch<SetStateAction<DownloadSourcesDraft>>
}) {
  const { t, language } = useTranslation()
  const de = language === 'de'
  const showNotification = useUIStore(state => state.showNotification)
  const { sources, syncAll, addSource, addRawSource, removeAllSources } = useSourceStore()
  const { input: newSourceUrl, open: showAddSource, importing: importingSources } = draft

  function updateDraft(patch: Partial<DownloadSourcesDraft>) {
    setDraft(current => ({ ...current, ...patch }))
  }

  async function handleAddSource() {
    if (!newSourceUrl || importingSources) return
    const input = newSourceUrl.trim()
    updateDraft({ importing: true })
    try {
      if (input.startsWith('{')) {
        await addRawSource(input)
        showNotification(language === 'de' ? 'Lokale JSON-Quelle hinzugefügt' : 'Local JSON source added', 'success')
      } else {
        await addSource(input)
      }
      updateDraft({ input: '', open: false })
    } catch (e: any) {
      showNotification(language === 'de' ? 'Fehler: ' + e.message : 'Error: ' + e.message, 'error')
    } finally { updateDraft({ importing: false }) }
  }

  async function handleImportFile() {
    if (!window.electronAPI?.selectJSONFile) return
    try {
      const content = await window.electronAPI.selectJSONFile()
      if (content) {
        await addRawSource(content)
        showNotification(language === 'de' ? 'Datei-Quelle importiert' : 'File source imported', 'success')
        updateDraft({ open: false })
      }
    } catch (e: any) {
      showNotification(language === 'de' ? 'Fehler beim Importieren: ' + e.message : 'Import Error: ' + e.message, 'error')
    }
  }

  return (
    <section className="settings-sources">
      <div className="settings-sources-header">
        <div>
          <h2>{de ? 'Download-Quellen' : 'Download sources'}</h2>
          <p>{de ? 'Verwalte die Kataloge für deine verfügbaren Downloads.' : 'Manage the catalogs used to find available downloads.'}</p>
        </div>
        <div className="settings-sources-actions">
          <button type="button" onClick={() => { const url = 'https://eclipselauncher.pages.dev/#/downloads'; if (window.electronAPI?.openUrl) void window.electronAPI.openUrl(url); else window.open(url, '_blank', 'noopener,noreferrer') }}><ExternalLink size={13} />{de ? 'Quellen entdecken' : 'Browse sources'}</button>
          {sources.length > 0 && <>
            <button type="button" disabled={sources.some(source => source.status === 'syncing')} onClick={() => { void syncAll() }}><RefreshCw size={13} className={sources.some(source => source.status === 'syncing') ? 'animate-spin' : ''} />{de ? 'Alle synchronisieren' : 'Sync all'}</button>
            <button type="button" className="settings-source-remove-all" onClick={() => removeAllSources()} aria-label={t('removeAllSources')} title={t('removeAllSources')}><Trash2 size={14} /></button>
          </>}
        </div>
      </div>
      <div className="settings-source-list">
        {sources.length === 0 && !showAddSource && (
          <div className="settings-glass-card bg-white/[0.02] border border-white/10 rounded-2xl p-6 text-center space-y-3">
            <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 mx-auto flex items-center justify-center text-white/60">
              <Download size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">
                {language === 'de' ? 'Keine Download-Quellen hinterlegt' : 'No Download Sources Configured'}
              </h3>
              <p className="text-xs text-hub-muted mt-1 max-w-md mx-auto leading-relaxed">
                {language === 'de'
                  ? 'Hole dir geprüfte Download-Quellen aus dem offiziellen Eclipse Web Store oder füge eigene JSON-Links ein.'
                  : 'Get verified download sources from the official Eclipse Web Store or add your custom JSON links.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                onClick={() => {
                  const url = 'https://eclipselauncher.pages.dev/#/downloads'
                  if (window.electronAPI?.openUrl) {
                    window.electronAPI.openUrl(url)
                  } else {
                    window.open(url, '_blank')
                  }
                }}
                className="px-4 py-2 bg-white text-black hover:bg-white/90 text-xs font-semibold rounded-xl transition-all flex items-center gap-2 shadow-sm cursor-pointer"
              >
                <ExternalLink size={13} className="text-black" />
                {language === 'de' ? 'Quellen im Web Store finden' : 'Browse Sources in Web Store'}
              </button>
              <button
                onClick={() => updateDraft({ open: true })}
                className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/10 text-xs font-semibold rounded-xl transition-all flex items-center gap-2 cursor-pointer"
              >
                <Plus size={14} />
                {language === 'de' ? 'Manuell hinzufügen' : 'Add Manually'}
              </button>
            </div>
          </div>
        )}

        {sources.map(source => (
          <div key={source.url} className="settings-source-row">
            <div className="settings-source-heading">
              <div className="settings-source-name">
                <h3>{source.name}</h3>
                <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border ${
                  source.status === 'up_to_date' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' :
                  source.status === 'syncing' ? 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20' :
                  source.status === 'cached' ? 'bg-amber-500/10 text-amber-300 border-amber-500/20' :
                  source.status === 'error' ? 'bg-red-500/20 text-red-400 border-red-500/30' :
                  'bg-white/5 text-white/50 border-white/10'
                }`}>
                  {source.status === 'up_to_date' ? t('upToDate') :
                   source.status === 'syncing' ? t('syncing') :
                   source.status === 'cached' ? (language === 'de' ? 'Im Cache' : 'Cached') :
                   source.status === 'error' ? t('error') : t('pending')}
                </span>
              </div>
              <span className="settings-source-count">{(source.optionsCount || 0).toLocaleString(de ? 'de-DE' : 'en-US')} <small>{de ? 'Einträge' : 'entries'}</small></span>
            </div>
            <SourceConnection source={source} language={language} />
          </div>
        ))}

        {showAddSource ? (
          <div className="settings-glass-card bg-white/[0.02] border border-white/20 rounded-xl p-4 flex flex-wrap gap-2">
            <textarea
              rows={3}
              disabled={importingSources}
              aria-label={language === 'de' ? 'Quellen-URLs oder JSON' : 'Source URLs or JSON'}
              value={newSourceUrl}
              onChange={e => updateDraft({ input: e.target.value })}
              placeholder={language === 'de' ? 'Eine Quellen-URL pro Zeile oder JSON einfügen…' : 'Paste source URLs, one per line, or JSON…'}
              className="w-full min-w-0 bg-white/[0.025] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-white/30 disabled:opacity-60"
              autoFocus
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void handleAddSource() } }}
            />
            <button disabled={importingSources} onClick={handleAddSource} className="px-4 py-1.5 bg-white text-black hover:bg-white/90 rounded-lg text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-50">{importingSources ? (language === 'de' ? 'Wird importiert…' : 'Importing…') : t('add')}</button>
            <button onClick={handleImportFile} className="px-4 py-1.5 bg-hub-base hover:bg-white/10 text-white rounded-lg text-xs font-semibold border border-white/20 cursor-pointer flex items-center gap-1.5">
              <Download size={14} />
              {language === 'de' ? 'Datei öffnen' : 'Open File'}
            </button>
            <button onClick={() => updateDraft({ open: false })} className="px-4 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold border border-white/10 cursor-pointer">{t('cancel')}</button>
          </div>
        ) : sources.length > 0 ? (
          <button onClick={() => updateDraft({ open: true })} className="w-full py-3 bg-hub-surface hover:bg-white/[0.04] border border-white/10 border-dashed rounded-xl flex items-center justify-center gap-2 text-xs font-medium text-hub-muted hover:text-white transition-colors cursor-pointer">
            <Plus size={15} />
            {t('addSource')}
          </button>
        ) : null}
      </div>
    </section>
  )
}
