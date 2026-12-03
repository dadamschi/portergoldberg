/**
 * One-time helper: gets a Google OAuth refresh token for the Sanity backup job.
 *
 * Prerequisites (Google Cloud Console, any project):
 *   1. Enable the Google Drive API.
 *   2. OAuth consent screen: User type External, add the scope .../auth/drive.file,
 *      then set Publishing status to "In production". In "Testing" status Google
 *      expires refresh tokens after 7 days and the backup would silently stop.
 *   3. Credentials: create an OAuth client ID of type "Desktop app".
 *
 * Usage:
 *   GOOGLE_DRIVE_CLIENT_ID=... GOOGLE_DRIVE_CLIENT_SECRET=... npx tsx lib/backup/google-drive-refresh-token.ts
 *
 * Open the printed URL, approve access, and copy the printed refresh token into
 * the GOOGLE_DRIVE_REFRESH_TOKEN environment variable in Vercel.
 */
import { createServer } from 'node:http'

const PORT = 53682
const REDIRECT_URI = `http://127.0.0.1:${PORT}`
const SCOPE = 'https://www.googleapis.com/auth/drive.file'

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`Missing ${name} environment variable`)
  }
  return value
}

type TokenResponse = {
  refresh_token?: string
}

async function main(): Promise<void> {
  const clientId = requireEnv('GOOGLE_DRIVE_CLIENT_ID')
  const clientSecret = requireEnv('GOOGLE_DRIVE_CLIENT_SECRET')

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
  }).toString()

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', REDIRECT_URI)
      const authCode = url.searchParams.get('code')
      const error = url.searchParams.get('error')
      response.end(authCode ? 'Done. You can close this tab.' : `Failed: ${error ?? 'no code returned'}`)
      server.close()
      if (authCode) resolve(authCode)
      else reject(new Error(`Authorization failed: ${error ?? 'no code returned'}`))
    })
    server.listen(PORT, '127.0.0.1', () => {
      console.log(`Open this URL in your browser:\n\n${authUrl.toString()}\n`)
    })
  })

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT_URI,
      grant_type: 'authorization_code',
    }),
  })
  if (!response.ok) {
    throw new Error(`Token exchange failed (${response.status}): ${await response.text()}`)
  }

  const tokens = (await response.json()) as TokenResponse
  if (!tokens.refresh_token) {
    throw new Error('Google did not return a refresh token. Revoke the app at myaccount.google.com/permissions and retry.')
  }
  console.log(`GOOGLE_DRIVE_REFRESH_TOKEN=${tokens.refresh_token}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
