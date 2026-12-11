'use client'

import { useState } from 'react'
import { EMAIL_INFO } from '@/lib/constants'

type Props = {
  token: string
  email: string
}

type Status = 'idle' | 'submitting' | 'done' | 'error'

export function UnsubscribeConfirm({ token, email }: Props) {
  const [status, setStatus] = useState<Status>('idle')
  const [errorMessage, setErrorMessage] = useState('')

  const confirm = async () => {
    setStatus('submitting')
    setErrorMessage('')
    try {
      const res = await fetch(`/api/unsubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' })
      const data: { message?: string } = await res.json()
      if (!res.ok) {
        throw new Error(data.message || 'Failed to unsubscribe.')
      }
      setStatus('done')
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to unsubscribe.')
      setStatus('error')
    }
  }

  if (status === 'done') {
    return (
      <p>
        <strong>{email}</strong> has been unsubscribed from our newsletter.
      </p>
    )
  }

  return (
    <div>
      <p>
        Unsubscribe <strong>{email}</strong> from the PorterGoldberg Residential newsletter?
      </p>
      <button
        type="button"
        onClick={confirm}
        disabled={status === 'submitting'}
        className="pg-contact-submit"
      >
        {status === 'submitting' ? 'Unsubscribing...' : 'Unsubscribe'}
      </button>
      {status === 'error' && (
        <p role="alert">
          {errorMessage} Please try again, or email <a href={`mailto:${EMAIL_INFO}`}>{EMAIL_INFO}</a>.
        </p>
      )}
    </div>
  )
}
