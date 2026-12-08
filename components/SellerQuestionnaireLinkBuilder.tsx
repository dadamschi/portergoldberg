'use client'

import { useState } from 'react'
import { SITE_URL } from '@/lib/constants'
import {
  QUESTIONNAIRE_AGENTS,
  QUESTIONNAIRE_SHORT_PATH,
  isAgentKey,
  type AgentKey,
} from '@/lib/seller-questionnaire'

export function SellerQuestionnaireLinkBuilder() {
  const [agent, setAgent] = useState<AgentKey | ''>('')
  const [address, setAddress] = useState('')
  const [unit, setUnit] = useState('')
  const [copied, setCopied] = useState(false)

  const params = new URLSearchParams()
  if (agent) params.set('agent', agent)
  if (address.trim()) params.set('address', address.trim())
  if (unit.trim()) params.set('unit', unit.trim())
  const query = params.toString()
  const link = `${SITE_URL.replace('https://www.', 'https://')}${QUESTIONNAIRE_SHORT_PATH}${query ? `?${query}` : ''}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="pg-sq-grid">
      <fieldset className="pg-sq-field pg-sq-field--wide pg-sq-field--choice">
        <legend className="pg-sq-label">From</legend>
        <div className="pg-sq-toggle">
          {Object.entries(QUESTIONNAIRE_AGENTS).map(([key, a]) => (
            <label key={key} className={`pg-sq-toggle-option${agent === key ? ' is-checked' : ''}`}>
              <input
                type="radio"
                name="agent"
                value={key}
                checked={agent === key}
                onChange={() => setAgent(isAgentKey(key) ? key : '')}
              />
              <span>{a.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="pg-sq-field">
        <label className="pg-sq-label" htmlFor="sql-address">Property address</label>
        <input id="sql-address" className="pg-sq-input" value={address} onChange={(e) => setAddress(e.target.value)} />
      </div>
      <div className="pg-sq-field">
        <label className="pg-sq-label" htmlFor="sql-unit">Unit</label>
        <input id="sql-unit" className="pg-sq-input" value={unit} onChange={(e) => setUnit(e.target.value)} />
      </div>
      <div className="pg-sq-field pg-sq-field--wide">
        <label className="pg-sq-label" htmlFor="sql-link">Link</label>
        <input id="sql-link" className="pg-sq-input" readOnly value={link} onFocus={(e) => e.target.select()} />
        <div>
          <button type="button" className="pg-sq-btn pg-sq-btn--primary" onClick={copy}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </div>
    </div>
  )
}
