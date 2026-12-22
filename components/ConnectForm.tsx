'use client'

import { useState, useEffect } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { submitBrochureDownload, submitConnectForm } from '@/app/actions'
import { useCaptcha } from '@/lib/useCaptcha'
import { OPEN_BROCHURE_DOWNLOAD_EVENT, type BrochureDownloadRequest } from '@/lib/utils/contact'
import { rememberVisitor, startBrochureDownload } from '@/lib/utils/brochure-download'
import type { Agent } from '@/types'

type ConnectFormProps = {
  agents: Agent[]
}

// Custom event type for opening the form with a message and optional property address
type OpenConnectFormEvent = CustomEvent<{ message?: string; address?: string }>

/** The internal /client tools (behind the shared password) never show the contact fly-out. */
function isClientToolsPath(pathname: string): boolean {
  return pathname === '/client' || pathname.startsWith('/client/')
}

export function ConnectForm({ agents }: ConnectFormProps) {
  const pathname = usePathname()
  if (isClientToolsPath(pathname)) return null
  return <ConnectFormPanel agents={agents} />
}

function ConnectFormPanel({ agents }: ConnectFormProps) {
  const searchParams = useSearchParams()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [propertyAddress, setPropertyAddress] = useState('')
  const [subscribeNewsletter, setSubscribeNewsletter] = useState(true)
  const [addToVendorList, setAddToVendorList] = useState(false)
  // Set when a property page's Download Brochure opened the panel: ask for an email, then download.
  const [brochure, setBrochure] = useState<BrochureDownloadRequest | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [feedback, setFeedback] = useState('')
  const captcha = useCaptcha()

  // Check URL params for ?contact=message on mount
  useEffect(() => {
    const contactMessage = searchParams.get('contact')
    if (contactMessage) {
      setMessage(contactMessage)
      setOpen(true)
      // Clean up URL without reload
      const url = new URL(window.location.href)
      url.searchParams.delete('contact')
      window.history.replaceState({}, '', url.toString())
    }
  }, [searchParams])

  // Check URL hash for #contact:message on mount and hash changes
  useEffect(() => {
    function handleContactHash() {
      const hash = window.location.hash
      if (hash.startsWith('#contact:')) {
        const contactMessage = decodeURIComponent(hash.replace('#contact:', ''))
        setMessage(contactMessage)
        setOpen(true)
        // Clean up hash without reload
        window.history.replaceState({}, '', window.location.pathname + window.location.search)
      }
    }
    // Check on mount
    handleContactHash()
    // Listen for hash changes
    window.addEventListener('hashchange', handleContactHash)
    return () => window.removeEventListener('hashchange', handleContactHash)
  }, [])

  // Lock body scroll when open
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [open])

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Listen for custom event from nav CTA (supports optional message and address in detail)
  useEffect(() => {
    function handleOpen(e: Event) {
      const customEvent = e as OpenConnectFormEvent
      setBrochure(null)
      setMessage(customEvent.detail?.message || '')
      setPropertyAddress(customEvent.detail?.address || '')
      setOpen(true)
    }
    window.addEventListener('open-connect-form', handleOpen)
    return () => window.removeEventListener('open-connect-form', handleOpen)
  }, [])

  // Brochure mode, from Download Brochure on a property page
  useEffect(() => {
    function handleOpenBrochure(e: Event) {
      const { detail } = e as CustomEvent<BrochureDownloadRequest>
      setBrochure(detail)
      setStatus('idle')
      setFeedback('')
      setSubscribeNewsletter(true)
      setOpen(true)
    }
    window.addEventListener(OPEN_BROCHURE_DOWNLOAD_EVENT, handleOpenBrochure)
    return () => window.removeEventListener(OPEN_BROCHURE_DOWNLOAD_EVENT, handleOpenBrochure)
  }, [])

  async function handleBrochureSubmit(e: { preventDefault: () => void }) {
    e.preventDefault()
    if (!brochure) throw new Error('Brochure form submitted without a brochure')

    if (!captcha.isValid) {
      setStatus('error')
      setFeedback('Please answer the math question correctly.')
      return
    }

    setStatus('loading')
    try {
      const result = await submitBrochureDownload({
        email,
        propertyAddress: brochure.address,
        subscribeNewsletter,
      })
      if (result.success) {
        rememberVisitor(email, brochure.address)
        startBrochureDownload(brochure.href)
        setStatus('success')
        setFeedback(result.message)
        setEmail('')
        captcha.reset()
      } else {
        setStatus('error')
        setFeedback(result.message)
      }
    } catch {
      setStatus('error')
      setFeedback('Something went wrong. Please try again.')
    }
  }

  async function handleSubmit(e: { preventDefault: () => void }) {
    e.preventDefault()

    if (!captcha.isValid) {
      setStatus('error')
      setFeedback('Please answer the math question correctly.')
      return
    }

    setStatus('loading')

    try {
      const result = await submitConnectForm({
        name,
        email,
        message,
        subscribeNewsletter,
        addToVendorList,
        pageUrl: window.location.href,
        propertyAddress: propertyAddress || undefined,
      })

      if (result.success) {
        setStatus('success')
        setFeedback(result.message)
        setName('')
        setEmail('')
        setMessage('')
        setSubscribeNewsletter(false)
        setAddToVendorList(false)
        captcha.reset()
      } else {
        setStatus('error')
        setFeedback(result.message)
      }
    } catch {
      setStatus('error')
      setFeedback('Something went wrong. Please try again.')
    }
  }

  function handleClose() {
    setOpen(false)
    // Reset after animation
    setTimeout(() => {
      setStatus('idle')
      setFeedback('')
      setMessage('')
      setPropertyAddress('')
      setBrochure(null)
      setSubscribeNewsletter(true)
      setAddToVendorList(false)
      captcha.reset()
    }, 300)
  }

  return (
    <>
      {/* Floating trigger button */}
      <button
        className="pg-connect-trigger"
        onClick={() => {
          setBrochure(null)
          setOpen(true)
        }}
        aria-label="Open contact form"
      >
        Let&apos;s Connect
      </button>

      {/* Backdrop */}
      <div
        className={`pg-connect-backdrop${open ? ' pg-connect-backdrop--open' : ''}`}
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Fly-out panel */}
      <div
        className={`pg-connect-panel${open ? ' pg-connect-panel--open' : ''}`}
        role="dialog"
        aria-modal={open}
        aria-label={brochure ? 'Brochure download form' : 'Contact form'}
      >
        <button className="pg-connect-close" onClick={handleClose} aria-label="Close">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>

        <div className="pg-connect-header">
          <h2 className="pg-connect-title">{brochure ? 'Download the Brochure' : "Let's Connect"}</h2>
          {brochure && (
            <p className="pg-connect-intro">
              Enter your email address and the {brochure.title} brochure will download.
            </p>
          )}
        </div>

        <div className="pg-connect-agents">
          {agents.map((agent) => (
            <div key={agent._id} className="pg-connect-agent">
              <span className="pg-connect-agent-name">{agent.name}</span>
              <a href={`tel:${agent.phone.replace(/\D/g, '')}`} className="pg-connect-agent-detail">
                {agent.phone}
              </a>
              <a href={`mailto:${agent.email}`} className="pg-connect-agent-detail">
                {agent.email}
              </a>
            </div>
          ))}
        </div>

        {status === 'success' ? (
          <div className="pg-connect-success">
            <p>{feedback}</p>
            {brochure && (
              <p>
                If it didn&apos;t start,{' '}
                <a href={brochure.href} download className="pg-connect-link">
                  download the brochure here
                </a>
                .
              </p>
            )}
            <button className="pg-connect-submit" onClick={handleClose}>
              Close
            </button>
          </div>
        ) : brochure ? (
          <form className="pg-connect-form" onSubmit={handleBrochureSubmit}>
            <div className="pg-connect-field">
              <label htmlFor="brochure-email" className="pg-connect-label">Email Address</label>
              <input
                id="brochure-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pg-connect-input"
                disabled={status === 'loading'}
              />
            </div>

            <div className="pg-connect-checkboxes">
              <div className="pg-connect-checkbox">
                <input
                  id="brochure-newsletter"
                  type="checkbox"
                  checked={subscribeNewsletter}
                  onChange={(e) => setSubscribeNewsletter(e.target.checked)}
                  disabled={status === 'loading'}
                />
                <label htmlFor="brochure-newsletter">
                  Subscribe to our newsletter
                </label>
              </div>
            </div>

            <div className="pg-connect-field">
              <label htmlFor="brochure-captcha" className="pg-connect-label">
                {captcha.question}
              </label>
              <input
                id="brochure-captcha"
                type="text"
                inputMode="numeric"
                required
                value={captcha.answer}
                onChange={(e) => captcha.setAnswer(e.target.value)}
                className="pg-connect-input"
                disabled={status === 'loading'}
                placeholder="Your answer"
                autoComplete="off"
              />
            </div>

            {status === 'error' && (
              <p className="pg-connect-error">{feedback}</p>
            )}

            <button
              type="submit"
              className="pg-connect-submit"
              disabled={status === 'loading'}
            >
              {status === 'loading' ? 'Starting download...' : 'Download Brochure'}
            </button>
          </form>
        ) : (
          <form className="pg-connect-form" onSubmit={handleSubmit}>
            <div className="pg-connect-field">
              <label htmlFor="connect-name" className="pg-connect-label">Name</label>
              <input
                id="connect-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="pg-connect-input"
                disabled={status === 'loading'}
              />
            </div>

            <div className="pg-connect-field">
              <label htmlFor="connect-email" className="pg-connect-label">Email Address</label>
              <input
                id="connect-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pg-connect-input"
                disabled={status === 'loading'}
              />
            </div>

            <div className="pg-connect-field">
              <label htmlFor="connect-message" className="pg-connect-label">Message</label>
              <textarea
                id="connect-message"
                rows={5}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="pg-connect-input pg-connect-textarea"
                disabled={status === 'loading'}
                placeholder="We&apos;d love to hear from you. Send us a message and we&apos;ll get back to you shortly."
              />
            </div>

            <div className="pg-connect-checkboxes">
              <div className="pg-connect-checkbox">
                <input
                  id="connect-newsletter"
                  type="checkbox"
                  checked={subscribeNewsletter}
                  onChange={(e) => setSubscribeNewsletter(e.target.checked)}
                  disabled={status === 'loading'}
                />
                <label htmlFor="connect-newsletter">
                  Subscribe to our newsletter
                </label>
              </div>
              <div className="pg-connect-checkbox">
                <input
                  id="connect-vendor"
                  type="checkbox"
                  checked={addToVendorList}
                  onChange={(e) => setAddToVendorList(e.target.checked)}
                  disabled={status === 'loading'}
                />
                <label htmlFor="connect-vendor">
                  Add me to your vendor list
                </label>
              </div>
            </div>

            <div className="pg-connect-field">
              <label htmlFor="connect-captcha" className="pg-connect-label">
                {captcha.question}
              </label>
              <input
                id="connect-captcha"
                type="text"
                inputMode="numeric"
                required
                value={captcha.answer}
                onChange={(e) => captcha.setAnswer(e.target.value)}
                className="pg-connect-input"
                disabled={status === 'loading'}
                placeholder="Your answer"
                autoComplete="off"
              />
            </div>

            {status === 'error' && (
              <p className="pg-connect-error">{feedback}</p>
            )}

            <button
              type="submit"
              className="pg-connect-submit"
              disabled={status === 'loading'}
            >
              {status === 'loading' ? 'Sending...' : 'Submit'}
            </button>
          </form>
        )}

        <p className="pg-connect-office">
          425 W. North Avenue &middot; Chicago, IL 60610<br />
          Jameson Sotheby&apos;s International Realty
        </p>
      </div>
    </>
  )
}
