// Shared notes for the two of you, kept in a free Firestore database.
// The passphrase never leaves the device: it is stretched (PBKDF2) into a long
// random-looking id, and that id is the only address of your shared document.
// The database rules refuse to list documents, so it can't be found without the phrase.
import type { UserEntry } from '../types'
import { FIREBASE_CONFIG } from './firebase-config'

export const syncConfigured = () => !!FIREBASE_CONFIG.projectId

export async function deriveVaultId(passphrase: string): Promise<string> {
  const norm = passphrase.trim().toLowerCase().replace(/\s+/g, ' ')
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('austin-brew-atlas/v1'), iterations: 250_000 },
    key,
    256,
  )
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Firebase is loaded only once someone turns sharing on, to keep the first page load light.
async function fs() {
  const [{ initializeApp, getApps }, firestore] = await Promise.all([import('firebase/app'), import('firebase/firestore')])
  const app = getApps()[0] ?? initializeApp(FIREBASE_CONFIG)
  return { db: firestore.getFirestore(app), ...firestore }
}

/** Firestore refuses undefined values; drop them. */
const clean = (e: UserEntry) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)) as UserEntry

export async function subscribeVault(vault: string, onEntries: (e: Record<string, UserEntry>) => void, onError: (msg: string) => void) {
  const { db, doc, onSnapshot } = await fs()
  return onSnapshot(
    doc(db, 'vaults', vault),
    (snap) => onEntries((snap.data()?.entries as Record<string, UserEntry>) ?? {}),
    (err) => onError(err.message),
  )
}

/** Replace one shop's shared entry (whole entry, so cleared fields really clear). */
export async function pushEntry(vault: string, id: string, entry: UserEntry) {
  const { db, doc, setDoc, updateDoc, FieldPath, serverTimestamp } = await fs()
  const ref = doc(db, 'vaults', vault)
  try {
    await updateDoc(ref, new FieldPath('entries', id), clean(entry), 'updated', serverTimestamp())
  } catch {
    // First write to a brand-new shared document
    await setDoc(ref, { entries: { [id]: clean(entry) }, updated: serverTimestamp() }, { merge: true })
  }
}

/** Upload several entries at once (used when a device first joins). */
export async function pushMany(vault: string, entries: Record<string, UserEntry>) {
  const ids = Object.keys(entries)
  if (!ids.length) return
  const { db, doc, setDoc, serverTimestamp } = await fs()
  const payload = Object.fromEntries(ids.map((id) => [id, clean(entries[id])]))
  await setDoc(doc(db, 'vaults', vault), { entries: payload, updated: serverTimestamp() }, { merge: true })
}

/** Per shop, the most recently changed version wins. */
export function mergeEntries(local: Record<string, UserEntry>, remote: Record<string, UserEntry>) {
  const merged = { ...local }
  const toUpload: Record<string, UserEntry> = {}
  for (const [id, r] of Object.entries(remote)) if ((r.updatedAt ?? 0) >= (local[id]?.updatedAt ?? 0)) merged[id] = r
  for (const [id, l] of Object.entries(local)) if ((l.updatedAt ?? 0) > (remote[id]?.updatedAt ?? 0)) toUpload[id] = l
  return { merged, toUpload }
}
