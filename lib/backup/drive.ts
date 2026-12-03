/**
 * Minimal Google Drive client for the nightly Sanity backup.
 *
 * Uses an OAuth refresh token for a personal Google account with the
 * `drive.file` scope, so it can only see files and folders this app created.
 * (Service accounts can't be used: they have no storage quota on personal Drive.)
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API_URL = 'https://www.googleapis.com/drive/v3'
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

export type DriveFile = {
  id: string
  name: string
  createdTime: string
}

type TokenResponse = {
  access_token: string
  expires_in: number
}

type FileListResponse = {
  nextPageToken?: string
  files: DriveFile[]
}

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`Missing ${name} environment variable`)
  }
  return value
}

let cachedToken: { value: string; expiresAt: number } | null = null

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.value
  }

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: requireEnv('GOOGLE_DRIVE_CLIENT_ID'),
      client_secret: requireEnv('GOOGLE_DRIVE_CLIENT_SECRET'),
      refresh_token: requireEnv('GOOGLE_DRIVE_REFRESH_TOKEN'),
      grant_type: 'refresh_token',
    }),
  })

  if (!response.ok) {
    throw new Error(`Google token refresh failed (${response.status}): ${await response.text()}`)
  }

  const data = (await response.json()) as TokenResponse
  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  }
  return cachedToken.value
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken()
  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
  })
  if (!response.ok) {
    throw new Error(`Drive request failed (${response.status}) ${init.method ?? 'GET'} ${url}: ${await response.text()}`)
  }
  return response
}

function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

async function listFiles(query: string): Promise<DriveFile[]> {
  const files: DriveFile[] = []
  let pageToken: string | undefined

  do {
    const params = new URLSearchParams({
      q: query,
      fields: 'nextPageToken,files(id,name,createdTime)',
      pageSize: '1000',
      orderBy: 'createdTime',
    })
    if (pageToken) params.set('pageToken', pageToken)

    const response = await driveFetch(`${API_URL}/files?${params}`)
    const data = (await response.json()) as FileListResponse
    files.push(...data.files)
    pageToken = data.nextPageToken
  } while (pageToken)

  return files
}

/** Finds a folder this app created (oldest wins if duplicates exist), or creates it. */
export async function findOrCreateFolder(name: string, parentId: string | null): Promise<string> {
  const parentClause = parentId ? `'${escapeQueryValue(parentId)}' in parents` : "'root' in parents"
  const existing = await listFiles(
    `name = '${escapeQueryValue(name)}' and mimeType = '${FOLDER_MIME}' and ${parentClause} and trashed = false`,
  )
  if (existing.length > 0) {
    return existing[0].id
  }

  const response = await driveFetch(`${API_URL}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  })
  const created = (await response.json()) as { id: string }
  return created.id
}

export async function listFolderFiles(folderId: string): Promise<DriveFile[]> {
  return listFiles(`'${escapeQueryValue(folderId)}' in parents and trashed = false and mimeType != '${FOLDER_MIME}'`)
}

/** Resumable upload; returns the new file's ID. */
export async function uploadFile(
  folderId: string,
  name: string,
  mimeType: string,
  content: Uint8Array | string,
): Promise<string> {
  // Copying into a fresh Uint8Array gives an ArrayBuffer-backed view, which is what BlobPart requires.
  const body = new Blob([typeof content === 'string' ? content : new Uint8Array(content)], { type: mimeType })

  const session = await driveFetch(`${UPLOAD_URL}/files?uploadType=resumable&fields=id`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(body.size),
    },
    body: JSON.stringify({ name, parents: [folderId] }),
  })

  const uploadUrl = session.headers.get('Location')
  if (!uploadUrl) {
    throw new Error(`Drive did not return an upload URL for ${name}`)
  }

  const response = await driveFetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body,
  })
  const created = (await response.json()) as { id: string }
  return created.id
}

export async function deleteFile(fileId: string): Promise<void> {
  await driveFetch(`${API_URL}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' })
}
