'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import {
  CLIENT_TOOLS_COOKIE,
  CLIENT_TOOLS_LOGIN_PATH,
  CLIENT_TOOLS_SESSION_MAX_AGE_SECONDS,
  createSessionToken,
  getClientToolsPassword,
  passwordMatches,
  safeNextPath,
} from '@/lib/auth/client-tools'

export type LoginState = { error: string | null }

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const password = formData.get('password')
  const next = formData.get('next')
  if (typeof password !== 'string' || password.length === 0) {
    return { error: 'Enter the password.' }
  }

  const ok = await passwordMatches(password, getClientToolsPassword())
  if (!ok) {
    return { error: 'Incorrect password.' }
  }

  const store = await cookies()
  store.set(CLIENT_TOOLS_COOKIE, await createSessionToken(), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: CLIENT_TOOLS_SESSION_MAX_AGE_SECONDS,
  })

  redirect(safeNextPath(typeof next === 'string' ? next : null))
}

export async function logout(): Promise<void> {
  const store = await cookies()
  store.delete(CLIENT_TOOLS_COOKIE)
  redirect(CLIENT_TOOLS_LOGIN_PATH)
}
