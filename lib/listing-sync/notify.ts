/**
 * Slack for the listing sync: a sink that prints (local runs) or sends fail-loud through
 * `sendSlackMessageStrict`, and the cards the state machine posts.
 */

import { sendSlackMessageStrict, type SlackBlock, type SlackMessage } from '../slack'

export type SlackMode = 'print' | 'send'

export interface SlackSink {
  readonly mode: SlackMode
  send(message: SlackMessage): Promise<void>
  readonly sent: readonly SlackMessage[]
}

export function createSlackSink(mode: SlackMode, log: (line: string) => void): SlackSink {
  const sent: SlackMessage[] = []
  return {
    mode,
    sent,
    async send(message) {
      if (mode === 'print') {
        log(`Slack PRINT: ${message.text}\n${JSON.stringify(message.blocks ?? [], null, 2)}`)
      } else {
        await sendSlackMessageStrict(message)
        log(`Slack SENT: ${message.text}`)
      }
      sent.push(message)
    },
  }
}

function section(text: string): SlackBlock {
  return { type: 'section', text: { type: 'mrkdwn', text } }
}

function fields(pairs: [string, string][]): SlackBlock {
  return { type: 'section', fields: pairs.map(([label, value]) => ({ type: 'mrkdwn', text: `*${label}:*\n${value}` })) }
}

function context(text: string): SlackBlock {
  return { type: 'context', elements: [{ type: 'mrkdwn', text }] }
}

function header(text: string): SlackBlock {
  return { type: 'header', text: { type: 'plain_text', text: text.slice(0, 150) } }
}

function link(url: string, label: string): string {
  return `<${url}|${label}>`
}

export type CardBase = { name: string; hubspotUrl: string; runId: string; dataset: string }

export function draftReadyMessage(input: CardBase & {
  previewUrl: string
  unitsDrafted: number
  unitsSkipped: string[]
  warnings: number
  aiCalls: number
}): SlackMessage {
  const blocks: SlackBlock[] = [
    header(`Draft ready: ${input.name}`),
    section(`${link(input.previewUrl, 'Open the preview')} · ${link(input.hubspotUrl, 'HubSpot record')}`),
    fields([
      ['Unit drafts', String(input.unitsDrafted)],
      ['Warnings to check', String(input.warnings)],
    ]),
  ]
  if (input.unitsSkipped.length > 0) blocks.push(section(`Skipped: ${input.unitsSkipped.join('; ')}`))
  blocks.push(context(`Review it, then set Website Status to Publish to Website. Run ${input.runId} · ${input.aiCalls} AI calls · dataset ${input.dataset}`))
  return { text: `Draft ready: ${input.name} ${input.previewUrl}`, blocks }
}

export function publishedMessage(input: CardBase & { liveUrl: string; unitsLive: number; removed: string[] }): SlackMessage {
  const blocks: SlackBlock[] = [
    header(`Live: ${input.name}`),
    section(`${link(input.liveUrl, input.liveUrl)} · ${link(input.hubspotUrl, 'HubSpot record')}`),
  ]
  if (input.unitsLive > 0) blocks.push(fields([['Units live', String(input.unitsLive)]]))
  if (input.removed.length > 0) blocks.push(section(`Taken off the site: ${input.removed.join('; ')}`))
  blocks.push(context(`Run ${input.runId} · dataset ${input.dataset}`))
  return { text: `Live: ${input.name} ${input.liveUrl}`, blocks }
}

export function unpublishedMessage(input: CardBase & { pagesRemoved: number }): SlackMessage {
  return {
    text: `Taken off the website: ${input.name}`,
    blocks: [
      header(`Unpublished: ${input.name}`),
      section(`${input.pagesRemoved} page${input.pagesRemoved === 1 ? '' : 's'} removed · ${link(input.hubspotUrl, 'HubSpot record')}`),
      context(`Drafts are kept. Run ${input.runId} · dataset ${input.dataset}`),
    ],
  }
}

export function unitsRemovedMessage(input: CardBase & { removed: string[] }): SlackMessage {
  return {
    text: `Taken off the website at ${input.name}: ${input.removed.join('; ')}`,
    blocks: [
      header(`Units taken off the site: ${input.name}`),
      section(input.removed.map((line) => `• ${line}`).join('\n')),
      context(`${link(input.hubspotUrl, 'HubSpot record')} · run ${input.runId} · dataset ${input.dataset}`),
    ],
  }
}

export function syncErrorMessage(input: CardBase & { transition: string; step: string; message: string }): SlackMessage {
  return {
    text: `Sync Error: ${input.name} (${input.transition} / ${input.step})`,
    blocks: [
      header(`Sync Error: ${input.name}`),
      fields([
        ['Step', `${input.transition} / ${input.step}`],
        ['HubSpot', link(input.hubspotUrl, 'Open the record')],
      ]),
      section(`\`\`\`${input.message.slice(0, 1500)}\`\`\``),
      context(`Run ${input.runId} · dataset ${input.dataset}`),
    ],
  }
}

export function runFailedMessage(input: { runId: string; dataset: string; message: string }): SlackMessage {
  return {
    text: `Listing sync run ${input.runId} failed`,
    blocks: [header('Listing sync run failed'), section(`\`\`\`${input.message.slice(0, 1500)}\`\`\``), context(`Run ${input.runId} · dataset ${input.dataset}`)],
  }
}
