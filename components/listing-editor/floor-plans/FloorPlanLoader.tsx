'use client'

// Floor plan process: read lib/floor-plans/AGENTS.md before changing this.

import { useEffect, useState } from 'react'

const MESSAGES = [
  'Unrolling the blueprints…',
  'Measuring twice, typing once…',
  'Squinting at very small numbers…',
  'Counting bedrooms (and closets with ambitions)…',
  'Working out which terrace is the rear one…',
  'Asking the architect what that squiggle is…',
  'Converting inches into something tidier…',
  'Checking the powder room counts as half…',
  'Pacing out the roof deck…',
  'Lining everything up in a neat little table…',
]
const MESSAGE_MS = 2600

/** Waiting state for "Read floor plan": a floor plan that sketches itself, gets measured and inspected, on a loop. */
export function FloorPlanLoader() {
  const [message, setMessage] = useState(0)
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const started = Date.now()
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000)
    const rotate = setInterval(() => setMessage((m) => (m + 1) % MESSAGES.length), MESSAGE_MS)
    return () => {
      clearInterval(tick)
      clearInterval(rotate)
    }
  }, [])

  return (
    <div className="pg-le-fpr-loader" role="status" aria-live="polite" data-testid="floor-plan-loader">
      <svg className="pg-le-fpr-loader-art" viewBox="0 0 240 150" aria-hidden="true">
        <g className="pg-le-fpr-grid">
          {[30, 60, 90, 120].map((y) => (
            <line key={`h${y}`} x1="0" y1={y} x2="240" y2={y} />
          ))}
          {[30, 60, 90, 120, 150, 180, 210].map((x) => (
            <line key={`v${x}`} x1={x} y1="0" x2={x} y2="150" />
          ))}
        </g>

        <g className="pg-le-fpr-walls">
          <path pathLength={1} style={{ animationDelay: '0s' }} d="M20 20 H220 V130 H20 Z" />
          <path pathLength={1} style={{ animationDelay: '0.35s' }} d="M120 20 V62 M120 84 V130" />
          <path pathLength={1} style={{ animationDelay: '0.6s' }} d="M20 78 H58 M80 78 H120" />
          <path pathLength={1} style={{ animationDelay: '0.8s' }} d="M120 92 H178 M200 92 H220" />
          <path pathLength={1} className="pg-le-fpr-door" style={{ animationDelay: '1s' }} d="M58 78 A22 22 0 0 0 80 100" />
          <path pathLength={1} className="pg-le-fpr-door" style={{ animationDelay: '1.1s' }} d="M120 62 A22 22 0 0 1 142 84" />
        </g>

        <g className="pg-le-fpr-labels">
          <text x="70" y="50">Kitchen</text>
          <text x="70" y="112">Bedroom 2</text>
          <text x="170" y="58">Living / dining</text>
          <text x="170" y="116">Terrace</text>
        </g>

        <g className="pg-le-fpr-measure">
          <path pathLength={1} d="M28 34 H112 M28 30 V38 M112 30 V38" />
          <text x="70" y="30">10′ × 16′</text>
        </g>

        <g className="pg-le-fpr-loupe">
          <circle cx="0" cy="0" r="13" />
          <line x1="9" y1="9" x2="19" y2="19" />
        </g>
      </svg>

      <p className="pg-le-fpr-loader-msg" key={message}>
        {MESSAGES[message]}
      </p>
      <p className="pg-le-fpr-loader-time">
        {seconds}s · usually 10–20 seconds
      </p>
    </div>
  )
}
