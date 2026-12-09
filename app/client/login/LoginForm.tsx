'use client'

import { useActionState } from 'react'
import { login, type LoginState } from './actions'

const INITIAL: LoginState = { error: null }

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(login, INITIAL)

  return (
    <form action={action} className="pg-le-login-form">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="pg-le-password" className="pg-le-label">
        Password
      </label>
      <input
        id="pg-le-password"
        name="password"
        type="password"
        required
        autoComplete="current-password"
        autoFocus
        className="pg-contact-input"
      />
      <button type="submit" className="pg-contact-submit" disabled={pending}>
        {pending ? 'Checking...' : 'Log in'}
      </button>
      {state.error && (
        <p className="pg-contact-error" role="alert">
          {state.error}
        </p>
      )}
    </form>
  )
}
