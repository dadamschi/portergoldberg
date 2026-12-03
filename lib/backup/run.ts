import { deleteFile, findOrCreateFolder, listFolderFiles, uploadFile } from './drive'
import { assetFileName, downloadOriginalAsset, exportDocuments, listAssets } from './sanity'

const ROOT_FOLDER_NAME = 'PorterGoldberg Sanity Backups'
const DOCUMENTS_FOLDER_NAME = 'documents'
const ASSETS_FOLDER_NAME = 'assets'

// Daily document snapshots are kept this long; snapshots from the 1st of a month are kept forever.
const DAILY_RETENTION_DAYS = 30
const ASSET_CONCURRENCY = 4

const SNAPSHOT_NAME = /^documents-(\d{4})-(\d{2})-(\d{2})\.ndjson$/

export type BackupResult = {
  snapshot: string
  documentCount: number
  assetsTotal: number
  assetsAlreadyBackedUp: number
  assetsUploaded: number
  assetsRemaining: number
  snapshotsDeleted: string[]
  failures: string[]
}

async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      await worker(item)
    }
  })
  await Promise.all(lanes)
}

function isExpired(snapshotDate: string, today: string): boolean {
  const ageMs = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${snapshotDate}T00:00:00Z`)
  return ageMs > DAILY_RETENTION_DAYS * 24 * 60 * 60 * 1000
}

/**
 * Backs up the Sanity dataset to Google Drive.
 *
 * - Documents: a full NDJSON snapshot every run (about 1.4 MB, so incremental isn't worth it).
 * - Assets: content-addressed and immutable, so only assets missing from Drive are copied.
 *   If the time budget runs out, the remainder is picked up by the next run.
 */
export async function runBackup(deadlineMs: number): Promise<BackupResult> {
  const today = new Date().toISOString().slice(0, 10)
  const snapshot = `documents-${today}.ndjson`

  const rootId = await findOrCreateFolder(ROOT_FOLDER_NAME, null)
  const documentsFolderId = await findOrCreateFolder(DOCUMENTS_FOLDER_NAME, rootId)
  const assetsFolderId = await findOrCreateFolder(ASSETS_FOLDER_NAME, rootId)

  // 1. Document snapshot. Replace today's snapshot if the job already ran today.
  const { ndjson, documentCount } = await exportDocuments()
  const existingSnapshots = await listFolderFiles(documentsFolderId)
  const replaced = existingSnapshots.filter((file) => file.name === snapshot)
  await uploadFile(documentsFolderId, snapshot, 'application/x-ndjson', ndjson)
  for (const file of replaced) {
    await deleteFile(file.id)
  }

  // 2. Retention for daily snapshots.
  const snapshotsDeleted: string[] = []
  for (const file of existingSnapshots) {
    const match = SNAPSHOT_NAME.exec(file.name)
    if (!match || file.name === snapshot) continue
    const [, year, month, day] = match
    if (day !== '01' && isExpired(`${year}-${month}-${day}`, today)) {
      await deleteFile(file.id)
      snapshotsDeleted.push(file.name)
    }
  }

  // 3. Assets missing from Drive.
  const assets = await listAssets()
  const backedUp = new Set((await listFolderFiles(assetsFolderId)).map((file) => file.name))
  const missing = assets.filter((asset) => !backedUp.has(assetFileName(asset)))

  let assetsUploaded = 0
  const failures: string[] = []

  await runWithConcurrency(missing, ASSET_CONCURRENCY, async (asset) => {
    if (Date.now() > deadlineMs) return
    try {
      const bytes = await downloadOriginalAsset(asset)
      await uploadFile(assetsFolderId, assetFileName(asset), asset.mimeType, bytes)
      assetsUploaded++
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error))
    }
  })

  return {
    snapshot,
    documentCount,
    assetsTotal: assets.length,
    assetsAlreadyBackedUp: assets.length - missing.length,
    assetsUploaded,
    assetsRemaining: missing.length - assetsUploaded - failures.length,
    snapshotsDeleted,
    failures,
  }
}
