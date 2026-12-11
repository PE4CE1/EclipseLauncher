import { newRecoveryKey, validRecoveryKey, protectRecovery, authenticateRecovery, resumeSavedRecovery, recoveryError, recoveryErrorCode, RecoveryFailure } from './accountRecovery'
import { translate } from '../i18n/translate'
import { secureToken } from './identityTokens'
import { initializeApp, getApps, getApp } from 'firebase/app'
import { 
  getAuth, 
  signInAnonymously, 
  onAuthStateChanged,
  type User 
} from 'firebase/auth'
import { 
  getFirestore, 
  doc, 
  setDoc, 
  getDoc, 
  getDocFromServer,
  updateDoc, 
  onSnapshot, 
  collection, 
  query, 
  where, 
  getDocs, 
  arrayUnion, 
  arrayRemove, 
  serverTimestamp,
  deleteField,
  documentId,
  runTransaction,
  type DocumentData,
  type DocumentSnapshot,
  type Unsubscribe 
} from 'firebase/firestore'
import { buildProfileGames, publicProfileStats, publicSteamProfileStats, publicProfileData } from './profileModel'
import { profileAvatarFrameValue } from './steamProfileAppearance'
import { createFriendRequests, friendFromProfile } from './friendRequests'
import { createFriendChat, type ChatThread } from './friendChat'
import { createChatNotificationObserver } from './chatNotifications'
import { findPublicSocialProfile } from './publicSocialProfile'
import { useGameStore } from '../store/gameStore'
import { firestoreData } from './firestoreData'
import { runtimeMode } from './runtimeMode'
import { changedProfileFields, coalesceProfileSync } from './profileSync'
import { APP_VERSION } from './appVersion'
import { receiveSocialState, startSocialStatePublisher } from './socialStateSync'
import type { SocialSnapshot } from '../types/socialState'
import { sendAppNotification, sendChatNotification } from './notificationService'
import type { AppSettings, EclipseFriend } from '../types/game'

// Firebase Configuration
const firebaseConfig = {
  apiKey: "AIzaSyAOR-CFcO8odv7tCnAwjgyymAw8Rkq-mw4",
  authDomain: "eclipse-launcher-d4cd3.firebaseapp.com",
  projectId: "eclipse-launcher-d4cd3",
  storageBucket: "eclipse-launcher-d4cd3.firebasestorage.app",
  messagingSenderId: "891659838094",
  appId: "1:891659838094:web:538b30ab03343c77cb5fdf",
  measurementId: "G-WB8W6P9T45"
}

// Initialize Firebase App singleton
const app = getApps().length ? getApp() : initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)
const directFriendChat = createFriendChat({db,requireUid:requireSocialUid})
let sharedInbox: ChatThread[] | undefined
let sharedInboxUid = ''
const sharedInboxListeners = new Set<{ uid: string; receive: (threads: ChatThread[]) => void }>()
export const friendChat = { ...directFriendChat, watchInbox(uid: string, receive: (threads: ChatThread[]) => void, fail: (error: unknown) => void) {
  if (!usesSharedSocialState()) return directFriendChat.watchInbox(uid, receive, fail)
  const listener = { uid, receive }; sharedInboxListeners.add(listener)
  if (sharedInbox && sharedInboxUid === uid && auth.currentUser?.uid === uid) receive(sharedInbox)
  return () => { sharedInboxListeners.delete(listener) }
} }

async function requireSocialUid(): Promise<string> {
  await auth.authStateReady()
  if ((!getCanonicalUid() || auth.currentUser?.uid !== getCanonicalUid()) && !usesSharedSocialState()) await initFirebaseSocial()
  const uid = getCanonicalUid()
  if (!uid || auth.currentUser?.uid !== uid) throw new Error('Social connection is not ready. Please try again.')
  return uid
}
const friendRequests = createFriendRequests({ db, requireUid: requireSocialUid,
  findProfile: async value => await fetchUserProfile(value) as ({uid:string} & Record<string,any>) | null,
  reportError: handleFirestoreError })

// The secondary window reads social state without republishing the main window's profile or presence.
export function initFriendsWindowSocial(): () => void {
  const api = typeof window !== 'undefined' ? window.electronAPI?.socialState : undefined
  if (api) {
    let latest: SocialSnapshot | null = null
    const apply = () => {
      if (!latest || auth.currentUser?.uid !== latest.uid) return
      canonicalUid = latest.uid
      canonicalFriendCode = latest.settings.friendCode || ''
      isFirestorePermissionDenied = latest.permissionDenied
      sharedInbox = latest.chatInbox
      sharedInboxUid = latest.uid
      useGameStore.getState().updateSettings(latest.settings)
      useGameStore.setState({ activeGame: latest.activeGame })
      if (sharedInbox) for (const listener of sharedInboxListeners) if (listener.uid === latest.uid) listener.receive(sharedInbox)
    }
    const receive = (snapshot: SocialSnapshot | null) => { sharedSnapshotRevision++; latest = snapshot; apply() }
    applySharedSnapshot = receive
    const stop = receiveSocialState(api, receive)
    const stopAuth = onAuthStateChanged(auth, () => {
      if (latest && auth.currentUser?.uid !== latest.uid) useGameStore.getState().updateSettings({ eclipseFriends: [], incomingFriendRequests: [], outgoingFriendRequests: [] })
      apply()
    })
    return () => { stop(); stopAuth(); if (applySharedSnapshot === receive) applySharedSnapshot = undefined }
  }
  const stop = () => {
    currentUserUnsub?.(); currentUserUnsub = null; ownListenerGeneration++
    ownProfileLive = false; friendMembership = undefined; friendsSubscriptionKey = ''
    friendsQueryUnsub?.(); friendsQueryUnsub = null; friendRequests.stop()
    if (presenceDecayInterval) clearInterval(presenceDecayInterval)
    presenceDecayInterval = null
  }
  const unsubscribe = onAuthStateChanged(auth, user => {
    stop()
    const uid = getCanonicalUid()
    if (uid && user?.uid === uid) { listenToMyUserDoc(uid); friendRequests.start(uid, false) }
  })
  return () => { unsubscribe(); stop() }
}

let currentUserUnsub: Unsubscribe | null = null
let friendsQueryUnsub: Unsubscribe | null = null
const knownFriendIds = new Set<string>()
let friendMembership: { uid: string; ids: string[]; key: string } | undefined
const friendProfileReads = new Map<string, { membership: NonNullable<typeof friendMembership>; promise: Promise<DocumentSnapshot<DocumentData>> }>()
let isInitialized = false
let initializationPromise: Promise<void> | null = null
let friendsSubscriptionKey = ''
let hasLoggedPermissionDeniedNotice = false
export let isFirestorePermissionDenied = false
let accountOperationTail: Promise<unknown> = Promise.resolve()
let socialPublisher: ReturnType<typeof startSocialStatePublisher> | undefined
let applySharedSnapshot: ((snapshot: SocialSnapshot | null) => void) | undefined
let sharedSnapshotRevision = 0
function usesSharedSocialState() {
  return typeof window !== 'undefined' && window.location?.hash === '#friends' && !!window.electronAPI?.socialState
}
function ensureSocialPublisher() {
  const api = typeof window !== 'undefined' ? window.electronAPI?.socialState : undefined
  if (!api || usesSharedSocialState() || socialPublisher) return
  socialPublisher = startSocialStatePublisher(api, useGameStore, getCanonicalUid, () => isFirestorePermissionDenied,
    async force => { await initFirebaseSocial(); await refreshFriendsPresence(force) }, () => sharedInboxUid === getCanonicalUid() ? sharedInbox : undefined)
  window.electronAPI?.chatNotifications?.onMuted(value => useGameStore.getState().updateSettings({ chatMutedFriends: value }))
}
let chatNotificationUid = '', stopChatNotifications: (() => void) | undefined
function ensureChatNotifications(uid: string) {
  const api = typeof window !== 'undefined' ? window.electronAPI?.chatNotifications : undefined
  if (!api || usesSharedSocialState() || chatNotificationUid === uid) return
  stopChatNotifications?.(); chatNotificationUid = uid; sharedInbox = undefined; sharedInboxUid = uid
  if (window.electronAPI?.chatEncryption) void directFriendChat.prepareEncryption(uid).catch(() => {})
  const observer = createChatNotificationObserver({
    uid, settings: () => useGameStore.getState().settings, friends: () => useGameStore.getState().settings.eclipseFriends || [],
    currentUid: () => auth.currentUser?.uid === getCanonicalUid() ? getCanonicalUid() : '',
    readAt: peer => { try { const value = JSON.parse(localStorage.getItem('eclipse-chat-reads:' + uid) || '{}')[peer]; return typeof value === 'number' ? value : 0 } catch { return 0 } },
    isActive: peer => api.isActive(uid, peer),
    notify: (friend, thread) => { void sendChatNotification(friend, thread) },
  })
  const stop = directFriendChat.watchInbox(uid, threads => {
    sharedInbox = threads; socialPublisher?.publish(); observer.receive(threads)
  }, error => { chatNotificationUid = ''; handleFirestoreError('Chat notifications', error) })
  stopChatNotifications = () => { observer.stop(); stop() }
}
type OwnProfile = { uid: string; exists: boolean; data: Record<string, any> }
let ownProfile: OwnProfile | undefined
let ownListenerUid = '', ownListenerGeneration = 0, ownProfileLive = false, ownListenerFailed = false
let failedFriendsSubscriptionKey = ''
const readyFriendBatches = new Set<string>()
const expectedFriendBatches = new Set<string>()
let lastIdentitySaved = ''

async function readOwnProfile(uid: string): Promise<OwnProfile> {
  if (ownProfile?.uid === uid) return ownProfile
  const snap = await getDoc(doc(db, 'users', uid))
  const profile = { uid, exists: snap.exists(), data: snap.exists() ? snap.data() : {} }
  if (getCanonicalUid() === uid && auth.currentUser?.uid === uid) ownProfile = profile
  return profile
}

function accountOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = accountOperationTail.then(operation)
  accountOperationTail = result.catch(() => {})
  return result
}

async function persistAccountLocally(patch: Partial<AppSettings>, identity: { canonicalUid: string; friendCode: string; accountSecret: string; username?: string }) {
  const api = typeof window !== 'undefined' ? window.electronAPI : undefined
  const previous = useGameStore.getState().settings
  const previousPatch = Object.fromEntries(Object.keys(patch).map(key => [key, previous[key as keyof AppSettings]])) as Partial<AppSettings>
  const previousIdentity = await api?.account?.getIdentity?.() || (getCanonicalUid() ? {
    canonicalUid: getCanonicalUid(), friendCode: getOrCreateFriendCode(), accountSecret: getAccountSecret(), username: previous.username,
  } : null)
  let settingsWritten = false
  try {
    if (api?.setSettings) {
      if ((await api.setSettings(patch))?.success !== true) throw new RecoveryFailure('persistence-failed')
      settingsWritten = true
    }
    await api?.account?.saveIdentity?.(identity)
  } catch (error) {
    const rollback = await Promise.allSettled([
      settingsWritten ? api?.setSettings?.(previousPatch).then(result => { if (!result?.success) throw new Error('Settings rollback failed') }) : undefined,
      previousIdentity ? api?.account?.saveIdentity?.(previousIdentity) : undefined,
    ])
    if (rollback.some(result => result.status === 'rejected')) throw new RecoveryFailure('rollback-failed')
    throw new RecoveryFailure('persistence-failed')
  }
}

export function markFirestoreSuccess() {
  if (isFirestorePermissionDenied) {
    isFirestorePermissionDenied = false
    console.info('[Firebase] Firestore connected and active.')
    socialPublisher?.publish()
  }
}

function handleFirestoreError(context: string, err: any) {
  const errMsg = String(err?.message || err || '')
  const errCode = String(err?.code || '')
  const isPermDenied =
    errCode.includes('permission-denied') ||
    errMsg.includes('permission-denied') ||
    errMsg.includes('Missing or insufficient permissions') ||
    errMsg.includes('PERMISSION_DENIED')

  if (isPermDenied) {
    isFirestorePermissionDenied = true
    socialPublisher?.publish()
    if (!hasLoggedPermissionDeniedNotice) {
      hasLoggedPermissionDeniedNotice = true
      console.warn(
        `[Firebase] Security rules expired or denied for project '${firebaseConfig.projectId}'. ` +
        `Review the deployed Firestore rules and account ownership checks in the Firebase console.`
      )
    }
    return
  }

  console.warn(`[Firebase] ${context} error:`, err)
}

// Persistent Multi-Layer Account Identity State
const syncInitialIdentity = typeof window !== 'undefined' ? (window as any).electronAPI?.account?.initialIdentity : null
let canonicalUid: string = syncInitialIdentity?.canonicalUid || ''
let canonicalFriendCode: string = (syncInitialIdentity?.friendCode && syncInitialIdentity.friendCode.startsWith('ECL-')) ? syncInitialIdentity.friendCode : ''
let canonicalAccountSecret: string = syncInitialIdentity?.accountSecret || ''
let currentDeviceAnchorId: string = syncInitialIdentity?.deviceAnchorId || ''

/**
 * Generates a clean unique Eclipse friend code (e.g. ECL-7X9K2)
 */
export function generateEclipseFriendCode(): string {
  return `ECL-${secureToken(5)}`
}

/**
 * Generates a high-entropy recovery credential; it must never enter a public document.
 */
export function generateSecureAccountSecret(): string {
  return newRecoveryKey()
}

/**
 * Returns canonical user UID that survives full application uninstallation
 */
export function getCanonicalUid(): string {
  if (canonicalUid) return canonicalUid
  const storeUid = useGameStore.getState().settings.userUid
  if (storeUid) {
    canonicalUid = storeUid
    return storeUid
  }
  if (syncInitialIdentity?.canonicalUid) {
    canonicalUid = syncInitialIdentity.canonicalUid
    return canonicalUid
  }
  return auth.currentUser?.uid || ''
}

/**
 * Returns current authenticated Firebase user UID or canonical UID
 */
export function getOrCreateUserUid(): string {
  return getCanonicalUid()
}

/**
 * Returns current account recovery secret key
 */
export function getAccountSecret(): string {
  return canonicalAccountSecret || useGameStore.getState().settings.accountSecret || syncInitialIdentity?.accountSecret || ''
}

/**
 * Returns current friend code from store or persistent identity.
 * Strictly avoids generating random codes if a canonical identity exists in any tier.
 */
export function getOrCreateFriendCode(): string {
  if (canonicalFriendCode && canonicalFriendCode.startsWith('ECL-')) return canonicalFriendCode

  const current = useGameStore.getState().settings.friendCode
  if (current && current.startsWith('ECL-')) {
    canonicalFriendCode = current
    return current
  }

  // Check syncInitialIdentity from preload
  const syncId = typeof window !== 'undefined' ? (window as any).electronAPI?.account?.initialIdentity : null
  if (syncId?.friendCode && syncId.friendCode.startsWith('ECL-')) {
    canonicalFriendCode = syncId.friendCode
    useGameStore.getState().updateSettings({ friendCode: syncId.friendCode })
    return syncId.friendCode
  }

  // Check synchronous live identity if available
  if (typeof window !== 'undefined' && (window as any).electronAPI?.account?.getIdentitySync) {
    try {
      const live = (window as any).electronAPI.account.getIdentitySync()
      if (live?.friendCode && live.friendCode.startsWith('ECL-')) {
        canonicalFriendCode = live.friendCode
        useGameStore.getState().updateSettings({ friendCode: live.friendCode })
        return live.friendCode
      }
    } catch {}
  }

  // Fallback: ONLY generate a new code if all persistent tiers are genuinely empty
  const newCode = generateEclipseFriendCode()
  canonicalFriendCode = newCode
  useGameStore.getState().updateSettings({ friendCode: newCode })
  return newCode
}

/**
 * Resolves the locally backed-up identity:
 * Tier 1: %USERPROFILE%\.eclipse_launcher_identity.json (survives app wipe)
 * Tier 2: Windows Registry HKCU\Software\EclipseLauncher\Identity (survives uninstalls)
 * Cross-device recovery is authenticated by Firebase Auth; hardware IDs are not credentials.
 */
async function resolveAndRestoreAccountIdentity(user: User): Promise<string> {
  // Step 1: Get Hardware Device Anchor (Windows MachineGuid hash)
  let deviceAnchor = currentDeviceAnchorId
  if (!deviceAnchor && typeof window !== 'undefined' && window.electronAPI?.account?.getDeviceAnchor) {
    try {
      deviceAnchor = await window.electronAPI.account.getDeviceAnchor()
      currentDeviceAnchorId = deviceAnchor
    } catch (_) {}
  }

  // Step 2: Try Tier 1 & Tier 2 from local OS
  let savedLocal: any = null
  if (typeof window !== 'undefined' && window.electronAPI?.account?.getIdentity) {
    try {
      savedLocal = await window.electronAPI.account.getIdentity()
    } catch (_) {}
  }

  let resolvedUid = ''
  let resolvedFriendCode = ''
  let resolvedSecret = ''

  if (savedLocal?.canonicalUid && savedLocal?.friendCode) {
    // Found in local Tier 1 (UserProfile) or Tier 2 (Registry)
    resolvedUid = savedLocal.canonicalUid
    resolvedFriendCode = savedLocal.friendCode
    resolvedSecret = savedLocal.accountSecret || ''
  }

  // If still not resolved, check local store
  const storeSettings = useGameStore.getState().settings
  if (!resolvedUid && storeSettings.userUid) {
    resolvedUid = storeSettings.userUid
  }
  if (!resolvedFriendCode && storeSettings.friendCode && storeSettings.friendCode.startsWith('ECL-')) {
    resolvedFriendCode = storeSettings.friendCode
  }
  if (!resolvedSecret && storeSettings.accountSecret) {
    resolvedSecret = storeSettings.accountSecret
  }

  // If brand new account on this PC
  if (!resolvedUid) {
    resolvedUid = user.uid
  }
  if (!resolvedFriendCode || !resolvedFriendCode.startsWith('ECL-')) {
    resolvedFriendCode = generateEclipseFriendCode()
  }
  if (!resolvedSecret) {
    resolvedSecret = generateSecureAccountSecret()
  }

  canonicalUid = resolvedUid
  canonicalFriendCode = resolvedFriendCode
  canonicalAccountSecret = resolvedSecret

  const username = (storeSettings.username && storeSettings.username !== 'User' && storeSettings.username !== 'Eclipse Player')
    ? storeSettings.username
    : (savedLocal?.username && savedLocal.username !== 'User' && savedLocal.username !== 'Eclipse Player' ? savedLocal.username : (storeSettings.username || 'User'))

  // Update Zustand Store
  const settingsPatch: any = {
    userUid: resolvedUid,
    friendCode: resolvedFriendCode,
    accountSecret: resolvedSecret,
  }
  if (username && username !== 'User' && storeSettings.username !== username) {
    settingsPatch.username = username
  }
  useGameStore.getState().updateSettings(settingsPatch)

  // Persist locally in Electron Settings (userData/settings.json)
  if (typeof window !== 'undefined' && window.electronAPI?.setSettings) {
    window.electronAPI.setSettings({
      userUid: resolvedUid,
      friendCode: resolvedFriendCode,
      accountSecret: resolvedSecret,
      ...(username && username !== 'User' ? { username } : {}),
    })
  }

  // Persist redundantly across Tier 1 (UserProfile file) and Tier 2 (Windows Registry)
  if (typeof window !== 'undefined' && window.electronAPI?.account?.saveIdentity) {
    try {
      await window.electronAPI.account.saveIdentity({
        canonicalUid: resolvedUid,
        friendCode: resolvedFriendCode,
        accountSecret: resolvedSecret,
        deviceAnchorId: deviceAnchor,
        username,
      })
    } catch (_) {}
  }

  await enableSecureRecovery()
  if (auth.currentUser?.uid !== resolvedUid) return resolvedUid

  await setupUserInFirestore(resolvedUid)
  return resolvedUid
}

/**
 * Initialize Firebase Social Network:
 * 1. Signs in anonymously (session token persists automatically)
 * 2. Resolves locally backed-up identity and checks authenticated ownership
 * 3. Syncs user profile to Firestore using canonicalUid
 * 4. Sets up real-time listener for incoming friend additions
 */
// Maximum duration (in ms) without a heartbeat after which a friend is considered offline (2.5 minutes buffer)
const PRESENCE_TTL_MS = 150000 // 150 seconds (2.5 minutes)

export function initFirebaseSocial(): Promise<void> {
  if (usesSharedSocialState()) return auth.authStateReady()
  ensureSocialPublisher()
  if (initializationPromise) return initializationPromise
  if (isInitialized) return Promise.resolve()

  initializationPromise = (async () => {
    const currentFriends = useGameStore.getState().settings.eclipseFriends || []
    const cleanedFriends = currentFriends.filter(friend =>
      friend && typeof friend.id === 'string' && typeof friend.username === 'string' && friend.username &&
      !friend.username.toLowerCase().includes('error') &&
      !friend.username.toLowerCase().includes('steam community') && !friend.id.startsWith('ecl_')
    ).map(friend => friend.status === 'offline' && friend.currentGame ? { ...friend, currentGame: undefined } : friend)
    useGameStore.getState().updateSettings({ eclipseFriends: cleanedFriends })

    await auth.authStateReady()
    const user = auth.currentUser || (await signInAnonymously(auth)).user
    const activeUid = await resolveAndRestoreAccountIdentity(user)
    if (auth.currentUser?.uid !== activeUid) throw new RecoveryFailure('session-mismatch')
    listenToMyUserDoc(activeUid)
    friendRequests.start(activeUid)
    isInitialized = true
  })().catch(error => {
    handleFirestoreError('Social initialization', error)
    isInitialized = false
  }).finally(() => { initializationPromise = null })

  return initializationPromise
}

// Aliases for compatibility
export const initSocialNetwork = initFirebaseSocial

/**
 * Sets up or syncs the current user document in Firestore on login
 */
async function setupUserInFirestore(uid: string) {
  try {
    const profile = await readOwnProfile(uid)
    const snap = { exists: () => profile.exists, data: () => profile.data }
    markFirestoreSuccess()
    const currentSettings = useGameStore.getState().settings

    let friendCode: string = canonicalFriendCode || currentSettings.friendCode || ''
    if (snap.exists() && snap.data()?.friendCode) {
      friendCode = snap.data().friendCode || ''
      canonicalFriendCode = friendCode
    } else if (!friendCode || !friendCode.startsWith('ECL-')) {
      friendCode = generateEclipseFriendCode()
      canonicalFriendCode = friendCode
    }

    // Restore profile details from cloud if local was wiped by uninstall
    if (snap.exists()) {
      const remote = snap.data()
      const patch: Record<string, any> = { friendCode, userUid: uid }
      if (remote.username && (!currentSettings.username || currentSettings.username === 'User' || currentSettings.username === 'Eclipse Player')) {
        patch.username = remote.username
      }
      if (remote.avatarUrl && !currentSettings.avatarUrl) {
        patch.avatarUrl = remote.avatarUrl
      }
      if (remote.bio && !currentSettings.bio) {
        patch.bio = remote.bio
      }
      useGameStore.getState().updateSettings(patch)
      if (typeof window !== 'undefined' && window.electronAPI?.setSettings) {
        window.electronAPI.setSettings(patch)
      }
    } else {
      useGameStore.getState().updateSettings({ friendCode, userUid: uid })
      if (typeof window !== 'undefined' && window.electronAPI?.setSettings) {
        window.electronAPI.setSettings({ friendCode, userUid: uid })
      }
    }

    // Auto-detect Hardware Specs from Windows in background
    if (currentSettings.showHardwareSpecs && !currentSettings.hardwareSpecs && typeof window !== 'undefined' && window.electronAPI?.getHardwareSpecs) {
      window.electronAPI.getHardwareSpecs().then((specs: any) => {
        if (specs && (specs.cpu || specs.gpu)) {
          useGameStore.getState().updateSettings({ hardwareSpecs: specs })
          syncMyProfile().catch(() => {})
        }
      }).catch(() => {})
    }

    await syncMyProfile()
  } catch (err) {
    handleFirestoreError('setupUserInFirestore', err)
  }
}

let friendCodeVisibilityRetry: { uid: string; visible: boolean; at: number } | undefined
let appVersionRetry: { uid: string; at: number } | undefined

/**
 * Syncs the local user's full profile to Firestore
 */
export const syncMyProfile = coalesceProfileSync(syncMyProfileNow)
async function syncMyProfileNow() {
  if (usesSharedSocialState()) return
  const myUid = getCanonicalUid()
  if (!myUid || auth.currentUser?.uid !== myUid) return

  try {
    const userRef = doc(db, 'users', myUid)
    const profile = await readOwnProfile(myUid)
    const snap = { exists: () => profile.exists, data: () => profile.data }
    if (getCanonicalUid() !== myUid || auth.currentUser?.uid !== myUid) return
    const { settings, library, installedGames, activeGame } = useGameStore.getState()

    let friendCode: string = canonicalFriendCode || settings.friendCode || ''
    if (snap.exists() && snap.data()?.friendCode) {
      friendCode = snap.data().friendCode || ''
      canonicalFriendCode = friendCode
    } else if (!friendCode || !friendCode.startsWith('ECL-')) {
      friendCode = generateEclipseFriendCode()
      canonicalFriendCode = friendCode
      useGameStore.getState().updateSettings({ friendCode })
    }

    const isIngame = !!activeGame
    const activeGameName = activeGame?.name || null

    // The clips-only store deliberately does not hydrate the library. It must
    // not overwrite existing cloud statistics with an artificial empty library.
    const profileStats = runtimeMode === 'clips' ? {
      showPlaytime: settings.profileShowPlaytime !== false,
      showSteamStats: settings.profileShowSteamStats !== false,
      ...(settings.profileShowPlaytime === false ? { totalPlaytimeMins: null, totalPlaytimeHours: null, topPlayedGames: [], pinnedGames: [] } : {}),
    } : publicProfileStats(settings, buildProfileGames(library || [], installedGames || []))

    const baseData = firestoreData({
      uid: myUid,
      friendCode: (friendCode || getOrCreateFriendCode()).toUpperCase().trim(),
      schemaVersion: 2,
      username: settings.username || 'Eclipse Player',
      avatarUrl: settings.avatarUrl || '',
      bannerUrl: settings.bannerUrl || null,
      avatarFrame: profileAvatarFrameValue(settings),
      steamAvatarFrameUrl: settings.steamAvatarFrameUrl || null,
      steamAvatarFrameStaticUrl: settings.steamAvatarFrameStaticUrl || null,
      bannerPosition: settings.profileBannerPosition ?? 44,
      bio: settings.bio || '',
      profileAccentColor: settings.profileAccentColor || '#a855f7',
      socialDiscord: settings.socialDiscord || '',
      socialTwitch: settings.socialTwitch || '',
      socialYoutube: settings.socialYoutube || '',
      showHardwareSpecs: Boolean(settings.showHardwareSpecs),
      hardwareSpecs: settings.showHardwareSpecs ? settings.hardwareSpecs || null : null,
      status: isIngame ? 'ingame' : 'online',
      currentGame: isIngame ? activeGameName : null,
      steamProfileUrl: '',
      ...publicSteamProfileStats(settings),
      steamBackgroundUrl: settings.steamBackgroundUrl || null,
      steamBackgroundMovie: settings.steamBackgroundMovie || null,
      showSteamBackground: settings.profileShowSteamBackground !== false,
      ...profileStats,
    })

    const saveProfile = async (appVersion?: string) => {
      const payload = appVersion ? { ...baseData, appVersion } : baseData
      if (!snap.exists()) {
        // Two devices can initialize the same profile concurrently. Only the
        // transaction that creates it may initialize the friends array.
        const data = await runTransaction(db, async tx => {
          const current = await tx.get(userRef)
          if (current.exists()) return current.data()
          const initial = { ...payload, friends: [], createdAt: serverTimestamp(), lastSeen: serverTimestamp() }
          tx.set(userRef, initial)
          return initial
        })
        if (ownProfile === profile && auth.currentUser?.uid === myUid) ownProfile = { uid: myUid, exists: true, data }
      } else {
        const changes = changedProfileFields(profile.data, payload)
        for (const key of ['accountSecret', 'deviceAnchorId', 'activeDeviceAnchorId']) {
          if (Object.prototype.hasOwnProperty.call(profile.data, key)) changes[key] = deleteField()
        }
        if (Object.keys(changes).length) {
          await updateDoc(userRef, changes)
          if (getCanonicalUid() === myUid && auth.currentUser?.uid === myUid) {
            const data: Record<string, any> = { ...(ownProfile?.uid === myUid ? ownProfile.data : profile.data), ...changes }
            for (const key of ['accountSecret', 'deviceAnchorId', 'activeDeviceAnchorId']) delete data[key]
            ownProfile = { uid: myUid, exists: true, data }
          }
        }
      }
    }
    const versionChanged = profile.data.appVersion !== APP_VERSION
    const versionDeferred = appVersionRetry?.uid === myUid && appVersionRetry.at > Date.now()
    const version = versionChanged && !versionDeferred ? APP_VERSION : undefined
    try {
      await saveProfile(version)
      if (version) appVersionRetry = undefined
    } catch (error) {
      // During a rules rollout, preserve ordinary profile writes on older deployments.
      if (!version || (error as { code?: string })?.code !== 'permission-denied' ||
        getCanonicalUid() !== myUid || auth.currentUser?.uid !== myUid) throw error
      appVersionRetry = { uid: myUid, at: Date.now() + 15 * 60_000 }
      await saveProfile()
    }
    markFirestoreSuccess()

    // Save separately so older deployed rules cannot block normal profile updates.
    const visible = settings.profileShowFriendCode
    const blocked = friendCodeVisibilityRetry?.uid === myUid && friendCodeVisibilityRetry.visible === visible && friendCodeVisibilityRetry.at > Date.now()
    if (typeof visible === 'boolean' && profile.data.showFriendCode !== visible && !blocked &&
        getCanonicalUid() === myUid && auth.currentUser?.uid === myUid) {
      try {
        await updateDoc(userRef, { showFriendCode: visible })
        friendCodeVisibilityRetry = undefined
        if (ownProfile?.uid === myUid) ownProfile = { ...ownProfile, data: { ...ownProfile.data, showFriendCode: visible } }
      } catch (error) {
        friendCodeVisibilityRetry = { uid: myUid, visible, at: Date.now() + 60_000 }
        if ((error as { code?: string })?.code !== 'permission-denied') handleFirestoreError('syncFriendCodeVisibility', error)
      }
    }

    // Keep local persistent identity (Registry & UserProfile) in lockstep
    if (typeof window !== 'undefined' && (window as any).electronAPI?.account?.saveIdentity) {
      const activeName = (settings.username && settings.username !== 'User' && settings.username !== 'Eclipse Player') ? settings.username : undefined
      const identity = {
        canonicalUid: myUid,
        friendCode: (friendCode || canonicalFriendCode || undefined),
        accountSecret: getAccountSecret() || undefined,
        username: activeName,
      }
      const identityKey = JSON.stringify(identity)
      if (lastIdentitySaved !== identityKey) {
        await (window as any).electronAPI.account.saveIdentity(identity)
        lastIdentitySaved = identityKey
      }
    }

  } catch (err) {
    handleFirestoreError('syncMyProfile', err)
  }
}

/**
 * Listens to the current user's document in Firestore.
 * When friends array changes, dynamically listens to friends' real-time presence.
 */
function listenToMyUserDoc(uid: string) {
  ensureChatNotifications(uid)
  if (currentUserUnsub && ownListenerUid === uid && !ownListenerFailed) return
  if (currentUserUnsub) currentUserUnsub()
  const generation = ++ownListenerGeneration
  ownListenerUid = uid; ownProfileLive = false; ownListenerFailed = false
  if (ownProfile?.uid !== uid) ownProfile = undefined

  const userRef = doc(db, 'users', uid)
  currentUserUnsub = onSnapshot(userRef, { includeMetadataChanges: true }, (docSnap) => {
    if (generation !== ownListenerGeneration || !isCurrentSocialUser(uid)) return
    ownProfileLive = docSnap.metadata?.fromCache !== true && !docSnap.metadata?.hasPendingWrites
    if (!ownProfileLive) return
    ownProfile = { uid, exists: docSnap.exists(), data: docSnap.exists() ? docSnap.data() : {} }
    applyFriendMembership(uid, ownProfile.data.friends)
    if (!docSnap.exists()) return
    markFirestoreSuccess()

    const data = docSnap.data()
    if (typeof data.showFriendCode === 'boolean' && useGameStore.getState().settings.profileShowFriendCode === undefined) {
      useGameStore.getState().updateSettings({ profileShowFriendCode: data.showFriendCode })
    }

    // Ensure our local friendCode is synced
    if (data?.friendCode && data.friendCode !== useGameStore.getState().settings.friendCode) {
      useGameStore.getState().updateSettings({ friendCode: data.friendCode })
    }

  }, (err) => {
    if (generation !== ownListenerGeneration) return
    ownProfileLive = false; ownListenerFailed = true
    handleFirestoreError('listenToMyUserDoc', err)
  })
}

const isSteamFriend = (id: string) => id.startsWith('steam_') || /^\d{17}$/.test(id)
const isCurrentSocialUser = (uid: string) => auth.currentUser?.uid === uid && getCanonicalUid() === uid

function applyFriendMembership(uid: string, friends: unknown) {
  const ids = [...new Set<string>(Array.isArray(friends) ? friends.filter(id => typeof id === 'string' && id !== uid && !!id && !id.includes('/')) : [])].sort()
  const key = `${uid}:${JSON.stringify(ids)}`
  if (friendMembership?.key !== key) {
    const accountChanged = friendMembership && friendMembership.uid !== uid
    friendMembership = { uid, ids, key }
    const state = useGameStore.getState()
    const local = state.settings.eclipseFriends || []
    const allowed = new Set(ids)
    const remaining = new Map(local.filter(friend => isSteamFriend(friend.id) || (!accountChanged && allowed.has(friend.id))).map(friend => [friend.id, friend]))
    for (const id of knownFriendIds) if (accountChanged || !allowed.has(id)) knownFriendIds.delete(id)
    if (remaining.size !== local.length || ids.some(id => !remaining.has(id))) {
      const requestProfiles = new Map((accountChanged ? [] : [
        ...(state.settings.incomingFriendRequests || []).map(request => [request.fromUid, { username: request.fromUsername, avatarUrl: request.fromAvatarUrl }] as const),
        ...(state.settings.outgoingFriendRequests || []).map(request => [request.toUid, { username: request.toUsername, avatarUrl: request.toAvatarUrl }] as const),
      ]))
      for (const id of ids) {
        if (remaining.has(id)) continue
        const request = requestProfiles.get(id)
        remaining.set(id, { id, username: request?.username || 'Eclipse Player', avatarUrl: request?.avatarUrl || '', status: 'offline', profilePending: true })
      }
      state.updateSettings({ eclipseFriends: [...remaining.values()] })
    }
  }
  listenToFriendsPresence(friendMembership)
}

function mergeFriendProfiles(profiles: ReadonlyMap<string, EclipseFriend>) {
  if (!profiles.size) return
  const state = useGameStore.getState()
  const updated = new Map((state.settings.eclipseFriends || []).map(friend => [friend.id, friend]))
  for (const [id, friend] of profiles) { updated.set(id, friend); knownFriendIds.add(id) }
  state.updateSettings({ eclipseFriends: [...updated.values()] })
}

async function readMissingFriendProfiles(membership: NonNullable<typeof friendMembership>, ids: readonly string[]) {
  const missing = new Map((useGameStore.getState().settings.eclipseFriends || []).filter(friend => friend.profilePending).map(friend => [friend.id, friend]))
  const pending = ids.flatMap(id => {
    const placeholder = missing.get(id)
    if (!placeholder) return []
    const existing = friendProfileReads.get(id)
    if (existing?.membership === membership) return [existing.promise]
    const promise = getDocFromServer(doc(db, 'users', id)).finally(() => {
      if (friendProfileReads.get(id)?.promise === promise) friendProfileReads.delete(id)
    })
    friendProfileReads.set(id, { membership, promise })
    return [promise]
  })
  const results = await Promise.allSettled(pending)
  if (friendMembership !== membership || !isCurrentSocialUser(membership.uid)) return results
  const current = new Map((useGameStore.getState().settings.eclipseFriends || []).map(friend => [friend.id, friend]))
  const profiles = new Map<string, EclipseFriend>()
  const now = Date.now()
  for (const result of results) {
    if (result.status !== 'fulfilled' || result.value.metadata?.hasPendingWrites) continue
    const snapshot = result.value
    const placeholder = current.get(snapshot.id)
    if (!placeholder || placeholder !== missing.get(snapshot.id)) continue
    const data = snapshot.data()
    if (data?.schemaVersion === 2) profiles.set(snapshot.id, buildFriendProfile(snapshot.id, data, placeholder, now))
  }
  mergeFriendProfiles(profiles)
  return results
}

let presenceDecayInterval: NodeJS.Timeout | null = null

function ensurePresenceDecayTimer() {
  if (presenceDecayInterval) return
  presenceDecayInterval = setInterval(() => {
    const currentFriends = useGameStore.getState().settings.eclipseFriends || []
    const now = Date.now()
    let changed = false

    const updated = currentFriends.map((friend) => {
      // If a friend has no lastSeen or lastSeen is older than PRESENCE_TTL_MS, mark offline
      const diff = friend.lastSeen ? Math.abs(now - friend.lastSeen) : Infinity
      const isStale = !friend.lastSeen || (diff >= PRESENCE_TTL_MS)
      if (isStale && friend.status !== 'offline') {
        changed = true
        return {
          ...friend,
          status: 'offline' as const,
          currentGame: undefined,
        }
      }
      // Invariant: An offline friend must NEVER show a currentGame
      if (friend.status === 'offline' && friend.currentGame) {
        changed = true
        return {
          ...friend,
          currentGame: undefined,
        }
      }
      return friend
    })

    if (changed) {
      useGameStore.getState().updateSettings({ eclipseFriends: updated })
    }
  }, 10000)
}

function buildFriendProfile(docUid: string, u: Record<string, any>, existing: EclipseFriend | undefined, now: number): EclipseFriend {
  let lastSeenMs: number | undefined = undefined
  if (u.lastSeen) {
    if (typeof u.lastSeen === 'number') lastSeenMs = u.lastSeen
    else if (typeof u.lastSeen?.toMillis === 'function') lastSeenMs = u.lastSeen.toMillis()
    else if (typeof u.lastSeen?.toDate === 'function') lastSeenMs = u.lastSeen.toDate().getTime()
    else if (typeof u.lastSeen?.seconds === 'number') lastSeenMs = u.lastSeen.seconds * 1000
  }

  // Active IF AND ONLY IF lastSeen timestamp exists and diff is younger than PRESENCE_TTL_MS
  const diff = Math.abs(now - (lastSeenMs || 0))
  const isRecentlyActive = Boolean(lastSeenMs && diff < PRESENCE_TTL_MS)
  let status: 'online' | 'offline' | 'ingame' = 'offline'
  let currentGame: string | undefined = undefined

  if (isRecentlyActive && u.status && u.status !== 'offline') {
    if (u.status === 'ingame' && u.currentGame && typeof u.currentGame === 'string' && u.currentGame.trim().length > 0) {
      status = 'ingame'
      currentGame = u.currentGame.trim()
    } else {
      status = 'online'
      currentGame = undefined
    }
  } else {
    // Guaranteed offline: explicitly purge any game string
    status = 'offline'
    currentGame = undefined
  }

  return {
    id: docUid,
    username: u.username || existing?.username || 'Eclipse Player',
    avatarUrl: u.avatarUrl || existing?.avatarUrl || '',
    bannerUrl: u.bannerUrl || existing?.bannerUrl || undefined,
    avatarFrame: u.avatarFrame || existing?.avatarFrame || 'none',
    steamAvatarFrameUrl: u.steamAvatarFrameUrl ?? null,
    steamAvatarFrameStaticUrl: u.steamAvatarFrameStaticUrl ?? null,
    bannerPosition: u.bannerPosition ?? 44,
    bio: u.bio !== undefined ? u.bio : (existing?.bio || ''),
    profileAccentColor: u.profileAccentColor || existing?.profileAccentColor || undefined,
    socialDiscord: u.socialDiscord || existing?.socialDiscord || undefined,
    socialTwitch: u.socialTwitch || existing?.socialTwitch || undefined,
    socialYoutube: u.socialYoutube || existing?.socialYoutube || undefined,
    showHardwareSpecs: u.showHardwareSpecs !== undefined ? Boolean(u.showHardwareSpecs) : Boolean(existing?.showHardwareSpecs),
    hardwareSpecs: u.hardwareSpecs || existing?.hardwareSpecs || undefined,
    status: status,
    currentGame: currentGame,
    lastSeen: lastSeenMs || existing?.lastSeen,
    level: u.level || existing?.level || 1,
    steamLevel: u.steamLevel || existing?.steamLevel || 1,
    friendCode: u.friendCode || existing?.friendCode || undefined,
    steamRecentGames: u.steamRecentGames || existing?.steamRecentGames || [],
    steamFavoriteBadge: u.steamFavoriteBadge || existing?.steamFavoriteBadge || null,
    steamBadges: u.steamBadges || existing?.steamBadges || [],
    steamGames: u.steamGames || existing?.steamGames || [],
    steamBackgroundUrl: u.steamBackgroundUrl || existing?.steamBackgroundUrl || undefined,
    steamBackgroundMovie: u.steamBackgroundMovie || existing?.steamBackgroundMovie || undefined,
    showSteamBackground: u.showSteamBackground !== false,
    showFriendCode: u.showFriendCode !== false,
    showPlaytime: u.showPlaytime !== false,
    showSteamStats: u.showSteamStats !== false,
    pinnedGames: Array.isArray(u.pinnedGames) ? u.pinnedGames.slice(0, 3) : [],
    totalPlaytimeMins: u.totalPlaytimeMins, totalPlaytimeHours: u.totalPlaytimeHours,
    totalLibraryCount: u.totalLibraryCount, totalInstalledCount: u.totalInstalledCount,
    topPlayedGames: Array.isArray(u.topPlayedGames) ? u.topPlayedGames : [],
  }
}

/**
 * Sets up a real-time Firestore query for all friend user documents.
 * Updates Zustand store whenever any friend comes online, goes offline, or starts playing a game!
 */
function listenToFriendsPresence(membership: NonNullable<typeof friendMembership>) {
  const { uid, ids: allTargetUids, key: subscriptionKey } = membership
  if (friendsSubscriptionKey === subscriptionKey && failedFriendsSubscriptionKey !== subscriptionKey) return
  friendsQueryUnsub?.()
  friendsQueryUnsub = null
  friendsSubscriptionKey = subscriptionKey
  failedFriendsSubscriptionKey = ''
  readyFriendBatches.clear(); expectedFriendBatches.clear()
  if (allTargetUids.length === 0) {
    return
  }

  // Firestore allows up to 30 items in 'in' queries
  const subscriptions: Unsubscribe[] = []
  for (let offset = 0; offset < allTargetUids.length; offset += 30) {
    const targetUids = allTargetUids.slice(offset, offset + 30)
    const batchKey = JSON.stringify(targetUids)
    expectedFriendBatches.add(batchKey)
    let triedDirectReads = false
    const fillMissingProfiles = () => {
      if (triedDirectReads) return
      triedDirectReads = true
      void readMissingFriendProfiles(membership, targetUids)
    }
    const q = query(collection(db, 'users'), where('schemaVersion', '==', 2), where(documentId(), 'in', targetUids))
    subscriptions.push(onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      if (friendMembership !== membership || friendsSubscriptionKey !== subscriptionKey || !isCurrentSocialUser(uid)) return
      if (snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites) return
      readyFriendBatches.add(batchKey)
      markFirestoreSuccess()
      const liveFriendsMap = new Map<string, EclipseFriend>()
      const currentFriends = new Map((useGameStore.getState().settings.eclipseFriends || []).map(friend => [friend.id, friend]))
      const now = Date.now()

      snapshot.docs.forEach((docItem) => {
        const u = docItem.data({ serverTimestamps: 'estimate' })
        const docUid = docItem.id || u.uid
        const friendObj = buildFriendProfile(docUid, u, currentFriends.get(docUid), now)
        liveFriendsMap.set(docUid, friendObj)

        // Notify if a brand new friend was added by someone else
        if (!knownFriendIds.has(docUid) && knownFriendIds.size > 0) {
          const lang = useGameStore.getState().settings.language === 'de' ? 'de' : 'en'
          sendAppNotification({
            title: lang === 'de' ? 'Neuer Freund hinzugefügt! 👥' : 'New Friend Added! 👥',
            body: lang === 'de'
              ? `${friendObj.username} ist jetzt in deiner Eclipse-Freundesliste!`
              : `${friendObj.username} is now in your Eclipse friends list!`,
            type: 'info'
          })
        }
      })

      mergeFriendProfiles(liveFriendsMap)
      if (liveFriendsMap.size !== targetUids.length) fillMissingProfiles()
      ensurePresenceDecayTimer()
    }, (err) => {
      if (friendMembership !== membership || friendsSubscriptionKey !== subscriptionKey || !isCurrentSocialUser(uid)) return
      failedFriendsSubscriptionKey = subscriptionKey
      readyFriendBatches.delete(batchKey)
      handleFirestoreError('listenToFriendsPresence', err)
      fillMissingProfiles()
    }))
  }
  friendsQueryUnsub = () => subscriptions.forEach(unsubscribe => unsubscribe())
}

/** Sends an invitation; a friendship exists only after the recipient accepts. */
export const addFriendByCode = async (code: string) => {
  const result = await friendRequests.send(code)
  if (result.state === 'friends' && !useGameStore.getState().settings.eclipseFriends?.some(friend => friend.id === result.friend?.id && !friend.profilePending)) {
    void refreshFriendsPresence(true).catch(() => {})
  }
  return result
}
export const sendFriendRequest = addFriendByCode
export const acceptFriendRequest = async (uid: string) => {
  const result = await friendRequests.accept(uid)
  if (result.success && !useGameStore.getState().settings.eclipseFriends?.some(friend => friend.id === uid && !friend.profilePending)) {
    void refreshFriendsPresence(true).catch(() => {})
  }
  return result
}
export const declineFriendRequest = (uid: string) => friendRequests.decline(uid)
export const cancelFriendRequest = (uid: string) => friendRequests.cancel(uid)

/**
 * Removes a friend from Firestore and local store
 */
export async function removeFirebaseFriend(friendId: string) {
  if (!friendId || friendId.includes('/')) throw Error('Invalid friend')
  if (!isSteamFriend(friendId)) {
    const currentUid = await requireSocialUid()
    await runTransaction(db, async tx => {
      const mine = doc(db,'users',currentUid), theirs = doc(db,'users',friendId)
      const [me,other] = await Promise.all([tx.get(mine),tx.get(theirs)])
      if (me.exists()) tx.update(mine,{friends:arrayRemove(friendId)})
      if (other.exists() && other.data().schemaVersion === 2) tx.update(theirs,{friends:arrayRemove(currentUid)})
    })
    return
  }
  knownFriendIds.delete(friendId)

  // Update local store
  const currentFriends = useGameStore.getState().settings.eclipseFriends || []
  useGameStore.getState().updateSettings({
    eclipseFriends: currentFriends.filter(f => f.id !== friendId)
  })
}

/**
 * Updates current user's live presence (online, ingame, or offline)
 */
export async function updateFirebasePresence(status: 'online' | 'ingame' | 'offline', gameName?: string | null) {
  const currentUid = getCanonicalUid()
  if (!currentUid || auth.currentUser?.uid !== currentUid) return

  try {
    const userRef = doc(db, 'users', currentUid)
    await setDoc(userRef, {
      status,
      currentGame: status === 'ingame' ? (gameName || null) : null,
      lastSeen: serverTimestamp()
    }, { merge: true })
    markFirestoreSuccess()
  } catch (err) {
    handleFirestoreError('updateFirebasePresence', err)
  }
}

// Presence alias for compatibility
export const updateSocialPresence = updateFirebasePresence

/**
 * Forces a manual or proactive refresh of all friends' cloud presence
 */
let friendsRefresh: Promise<void> | undefined
let friendsRefreshUid = '', friendsRefreshedAt = 0
export function refreshFriendsPresence(force = false): Promise<void> {
  if (friendsRefresh) return friendsRefresh
  friendsRefresh = (async () => {
    if (usesSharedSocialState()) {
      const observed = sharedSnapshotRevision
      const snapshot = await window.electronAPI!.socialState!.refresh(force)
      await auth.authStateReady()
      if (observed === sharedSnapshotRevision) applySharedSnapshot?.(snapshot)
      return
    }
    const uid = await requireSocialUid()
    const subscribedMembership = friendMembership
    const watchingOwnProfile = ownProfileLive && ownListenerUid === uid
    const hasMissingProfiles = useGameStore.getState().settings.eclipseFriends?.some(friend => friend.profilePending)
    if (!force && watchingOwnProfile && !hasMissingProfiles && readyFriendBatches.size === expectedFriendBatches.size) return
    if (!force && friendsRefreshUid === uid && Date.now() - friendsRefreshedAt < 1500) return
    try {
      // A delayed refresh cannot replace a newer membership from the listener.
      const own = await getDocFromServer(doc(db,'users',uid))
      if (!isCurrentSocialUser(uid)) return
      if (friendMembership === subscribedMembership && !own.metadata?.hasPendingWrites) {
        if (!own.exists()) throw Error('Profile unavailable')
        ownProfile = { uid, exists: true, data: own.data() }
        applyFriendMembership(uid, ownProfile.data.friends)
      }
      const membership = friendMembership
      if (membership?.uid !== uid) throw Error('Profile unavailable')
      const { ids } = membership
      const beforeRead = new Map((useGameStore.getState().settings.eclipseFriends || []).map(friend => [friend.id, friend]))
      const batches = []
      for (let offset = 0; offset < ids.length; offset += 30) batches.push(getDocs(query(collection(db,'users'),where('schemaVersion','==',2),where(documentId(),'in',ids.slice(offset,offset+30)))))
      const results = await Promise.allSettled(batches)
      if (!isCurrentSocialUser(uid) || friendMembership !== membership) return
      const fresh = useGameStore.getState().settings.eclipseFriends || []
      const byId = new Map(fresh.map(friend => [friend.id,friend]))
      const profiles = new Map<string, EclipseFriend>()
      for (const result of results) {
        if (result.status !== 'fulfilled' || result.value.metadata?.fromCache || result.value.metadata?.hasPendingWrites) continue
        for (const item of result.value.docs) {
          const known = byId.get(item.id), data = item.data(), seen = data.lastSeen?.toMillis?.() || 0
          // Keep a profile that the live listener updated while this read ran.
          if (known !== beforeRead.get(item.id) || (known?.lastSeen || 0) > seen) continue
          profiles.set(item.id, { ...known, ...friendFromProfile(data, item.id), profilePending: undefined,
            ...(Math.abs(Date.now() - seen) >= PRESENCE_TTL_MS ? { status: 'offline', currentGame: undefined } : {}) })
        }
      }
      mergeFriendProfiles(profiles)
      const directReads = await readMissingFriendProfiles(membership, ids)
      if (!isCurrentSocialUser(uid) || friendMembership !== membership) return
      const failedRead = directReads.find(result => result.status === 'rejected') ?? results.find(result => result.status === 'rejected')
      if (failedRead) throw failedRead.reason
      friendRequests.start(uid, typeof location === 'undefined' || location.hash !== '#friends')
      listenToMyUserDoc(uid)
      listenToFriendsPresence(membership)
      markFirestoreSuccess(); friendsRefreshUid = uid; friendsRefreshedAt = Date.now()
    } catch (error) { handleFirestoreError('refreshFriendsPresence',error); throw error }
  })().finally(() => {friendsRefresh = undefined})
  return friendsRefresh
}

/**
 * Fetches a user's full public profile from Firestore by UID or Friend Code
 */
export async function fetchUserProfile(uidOrCode: string): Promise<any | null> {
  try {
    await requireSocialUid()
    const profile = await findPublicSocialProfile(db, uidOrCode)
    markFirestoreSuccess()
    return profile
  } catch (err) {
    handleFirestoreError('fetchUserProfile', err)
    return null
  }
}

/** Steam follows are local. Eclipse contacts must consent again after removal. */
export async function restoreFirebaseFriend(friend: EclipseFriend) {
  if (!isSteamFriend(friend.id)) {
    const result = await friendRequests.send(friend.id)
    if (!result.success) throw Error(result.error || 'Friend request failed')
    return
  }
  const friends = useGameStore.getState().settings.eclipseFriends || []
  if (!friends.some(item => item.id === friend.id)) useGameStore.getState().updateSettings({ eclipseFriends: [...friends, friend] })
}
export const restoreSocialFriend = restoreFirebaseFriend
export const removeSocialFriend = removeFirebaseFriend

/**
 * Restores an account on any machine strictly using its secret Recovery Key.
 * Friend codes are strictly rejected to prevent unauthorized account takeover.
 */
export function enableSecureRecovery(): Promise<{ success: boolean; error?: string; errorCode?: string }> {
  return accountOperation(enableSecureRecoveryNow)
}

async function enableSecureRecoveryNow(): Promise<{ success: boolean; error?: string; errorCode?: string }> {
  const uid = getCanonicalUid()
  try {
    await auth.authStateReady?.()
    const identity = await window.electronAPI?.account?.getIdentity?.()
    if (identity?.canonicalUid === uid && validRecoveryKey(identity.accountSecret || '')) {
      canonicalAccountSecret = identity.accountSecret
      useGameStore.getState().updateSettings({ accountSecret: identity.accountSecret })
    }
    await resumeSavedRecovery(auth, uid, getAccountSecret())
    if (!auth.currentUser || auth.currentUser.uid !== uid) throw new RecoveryFailure('session-mismatch')
    if (auth.currentUser.providerData.some(provider => provider.providerId === 'password') && !validRecoveryKey(getAccountSecret())) throw new RecoveryFailure('different-key')
    const key = validRecoveryKey(getAccountSecret()) ? getAccountSecret() : newRecoveryKey()
    // Keep the new key in local OS storage before binding its authentication credential.
    const patch = { accountSecret: key, accountRecoveryReady: false, accountRecoveryError: '', accountRecoveryErrorCode: '' }
    await persistAccountLocally(patch, { canonicalUid: uid, friendCode: getOrCreateFriendCode(), accountSecret: key })
    canonicalAccountSecret = key
    useGameStore.getState().updateSettings(patch)
    await protectRecovery(auth, uid, key)
    const ready = { accountRecoveryReady: true, accountRecoveryError: '', accountRecoveryErrorCode: '' }
    if (window.electronAPI?.setSettings && (await window.electronAPI.setSettings(ready))?.success !== true) throw new RecoveryFailure('persistence-failed')
    useGameStore.getState().updateSettings(ready)
    return { success: true }
  } catch (error) {
    const code = recoveryErrorCode(error), message = recoveryError(error, useGameStore.getState().settings.language)
    const patch = { accountRecoveryReady: false, accountRecoveryError: message, accountRecoveryErrorCode: code }
    useGameStore.getState().updateSettings(patch)
    void window.electronAPI?.setSettings?.(patch).catch(() => {})
    return { success: false, error: message, errorCode: code }
  }
}

export function restoreAccountBySecret(recoveryKey: string): Promise<{ success: boolean; message?: string; error?: string; errorCode?: string }> {
  return accountOperation(() => restoreAccountBySecretNow(recoveryKey))
}

async function restoreAccountBySecretNow(recoveryKey: string): Promise<{ success: boolean; message?: string; error?: string; errorCode?: string }> {
  let rollback: (() => Promise<void>) | undefined
  try {
    const key = recoveryKey.trim().toUpperCase()
    if (!validRecoveryKey(key)) throw new RecoveryFailure('invalid-key')
    const recovered = await authenticateRecovery(auth, key)
    rollback = recovered.rollback
    const profile = await getDoc(doc(db, 'users', recovered.uid))
    if (!profile.exists()) throw new RecoveryFailure('profile-missing')
    const data = publicProfileData(profile.data())
    if (typeof data.friendCode !== 'string' || !data.friendCode.startsWith('ECL-')) throw new RecoveryFailure('profile-incomplete')
    const patch = { userUid: recovered.uid, friendCode: data.friendCode, accountSecret: key, accountRecoveryReady: true, accountRecoveryError: '', accountRecoveryErrorCode: '',
      profileShowFriendCode: data.showFriendCode === false ? false : true,
      username: typeof data.username === 'string' ? data.username : 'Eclipse Player', avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : '', bio: typeof data.bio === 'string' ? data.bio : '' }
    await persistAccountLocally(patch, { canonicalUid: recovered.uid, friendCode: patch.friendCode, accountSecret: key, username: patch.username })
    canonicalUid = recovered.uid; canonicalFriendCode = patch.friendCode; canonicalAccountSecret = key
    useGameStore.getState().updateSettings(patch)
    rollback = undefined
    listenToMyUserDoc(recovered.uid)
    friendRequests.start(recovered.uid)
    await syncMyProfile()
    return { success: true, message: translate(useGameStore.getState().settings.language, 'uiRecoveryRestored') }
  } catch (error) {
    await rollback?.().catch(() => {})
    return { success: false, error: recoveryError(error, useGameStore.getState().settings.language), errorCode: recoveryErrorCode(error) }
  }
}

/**
 * Returns account recovery and backup metadata
 */
export async function getAccountBackupInfo(): Promise<{
  canonicalUid: string
  friendCode: string
  accountSecret: string
  deviceAnchorId: string
  isProtected: boolean
}> {
  const uid = getCanonicalUid()
  const code = canonicalFriendCode || useGameStore.getState().settings.friendCode || ''
  const secret = getAccountSecret()
  let anchor = currentDeviceAnchorId
  if (!anchor && typeof window !== 'undefined' && window.electronAPI?.account?.getDeviceAnchor) {
    try {
      anchor = await window.electronAPI.account.getDeviceAnchor()
      currentDeviceAnchorId = anchor
    } catch (_) {}
  }

  return {
    canonicalUid: uid,
    friendCode: code,
    accountSecret: secret,
    deviceAnchorId: anchor,
    isProtected: Boolean(useGameStore.getState().settings.accountRecoveryReady && auth.currentUser?.uid === uid && auth.currentUser.providerData.some(provider => provider.providerId === 'password')),
  }
}


