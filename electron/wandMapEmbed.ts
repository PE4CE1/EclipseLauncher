import { webFrameMain, type Session, type WebContents } from 'electron'
import { isWandMapFrameUrl, WAND_MAP_LANGUAGE, WAND_MAPS_ORIGIN } from '../src/services/wandMapPolicy'

const registeredSessions = new WeakMap<Session, WeakSet<WebContents>>()

function rejectOptionalWandCookies(expectedUrl: string) {
  if (location.href !== expectedUrl || window === window.top) return

  let observedButton: HTMLButtonElement | null = null
  const stop = () => {
    observer.disconnect()
    layoutObserver.disconnect()
    window.clearTimeout(timeout)
  }
  const rejectVisibleBanner = () => {
    const button = document.querySelector<HTMLButtonElement>('#onetrust-banner-sdk button#onetrust-reject-all-handler')
    if (observedButton !== button) {
      if (observedButton) layoutObserver.unobserve(observedButton)
      if (button) layoutObserver.observe(button)
      observedButton = button
    }
    if (!button || button.disabled || !button.getClientRects().length || getComputedStyle(button).visibility !== 'visible') return
    stop()
    // Let OneTrust store the rejection and unblock the map through its normal handler.
    button.click()
  }
  const observer = new MutationObserver(rejectVisibleBanner)
  // A newly inserted banner can exist before its iframe has a layout box.
  const layoutObserver = new ResizeObserver(rejectVisibleBanner)
  const timeout = window.setTimeout(stop, 15_000)
  observer.observe(document, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['id', 'hidden', 'style', 'class', 'disabled', 'aria-hidden'],
  })
  rejectVisibleBanner()
}

export function installWandMapEmbed(contents: WebContents) {
  const session = contents.session
  let windows = registeredSessions.get(session)
  if (!windows) {
    const embeds = new WeakSet<WebContents>()
    registeredSessions.set(session, embeds)
    windows = embeds
    session.webRequest.onBeforeSendHeaders({ urls: [`${WAND_MAPS_ORIGIN}/*`] }, (details, callback) => {
      const { webContents, requestHeaders } = details
      if (!webContents || !embeds.has(webContents) || details.resourceType !== 'subFrame' || !isWandMapFrameUrl(details.url)) {
        callback({})
        return
      }
      for (const name of Object.keys(requestHeaders)) {
        if (name.toLowerCase() === 'accept-language') delete requestHeaders[name]
        // A previously saved Wand locale takes precedence over Accept-Language.
        if (name.toLowerCase() === 'cookie') requestHeaders[name] = requestHeaders[name].replace(/(^|;\s*)locale=[^;]*/g, '$1locale=en')
      }
      requestHeaders['Accept-Language'] = WAND_MAP_LANGUAGE
      callback({ requestHeaders })
    })
  }
  if (windows.has(contents)) return
  windows.add(contents)

  contents.on('did-frame-finish-load', (_event, isMainFrame, processId, routingId) => {
    if (isMainFrame) return
    const frame = webFrameMain.fromId(processId, routingId)
    const url = frame?.url
    if (!url || frame.parent !== contents.mainFrame || !isWandMapFrameUrl(url)) return
    void frame.executeJavaScript(`(${rejectOptionalWandCookies.toString()})(${JSON.stringify(url)})`).catch(() => {})
  })
}
