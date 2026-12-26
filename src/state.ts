import { t } from './i18n'
import type { Json, Verdict } from './api'

export type Decision = Verdict | 'once' | 'rejected'

export interface ToolState {
  running: boolean
  result?: Json
  isError?: boolean
  ms?: number
}

export interface Chat {
  messages: Json[]
  /** Pesan asisten yang sedang mengalir. */
  draft: Json | null
  tools: Record<string, ToolState>
  running: boolean
  queue: string[]
  approvals: Json[]
  /** Keputusan izin per panggilan tool. */
  decisions: Record<string, Decision>
  dialogs: Json[]
  statuses: Record<string, string>
  widgets: Record<string, string[]>
  /** Keterangan singkat: memadatkan konteks, mencoba ulang. */
  notice: string | null
  exit: string | null
}

export const emptyChat: Chat = {
  messages: [],
  draft: null,
  tools: {},
  running: false,
  queue: [],
  approvals: [],
  decisions: {},
  dialogs: [],
  statuses: {},
  widgets: {},
  notice: null,
  exit: null
}

const VISIBLE = new Set(['user', 'assistant', 'bashExecution', 'compactionSummary', 'branchSummary', 'custom'])

/** Pisahkan hasil tool dari pesan supaya bisa ditampilkan di kartu tool-nya. */
export function fromHistory(all: Json[], running: boolean): Chat {
  const tools: Chat['tools'] = {}
  for (const m of all)
    if (m.role === 'toolResult') tools[m.toolCallId] = { running: false, result: m, isError: m.isError }
  return { ...emptyChat, messages: all.filter((m) => VISIBLE.has(m.role) && !m.excludeFromContext), tools, running }
}

/** Teks dari isi pesan pi, yang bisa berupa string atau daftar blok. */
export const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .filter((b) => b?.type === 'text')
          .map((b) => b.text)
          .join('\n')
      : ''

/** Lampiran selain gambar dikirim sebagai daftar jalur di akhir pesan (dibaca juga oleh sessions.rs). */
export interface Snippet {
  path: string
  lines: string
  text: string
}
export const attach = (text: string, paths: string[], code: Snippet[] = []) =>
  [
    text,
    ...code.map((x) => `<selected_code file="${x.path}" lines="${x.lines}">\n${x.text}\n</selected_code>`),
    ...(paths.length ? [`<attached_files>\n${paths.join('\n')}\n</attached_files>`] : [])
  ].join('\n\n').trimStart()
export function detach(text: string): { text: string; paths: string[]; code: Snippet[] } {
  // pi mengganti `/skill:nama` dengan seluruh isi skill; tampilkan lagi seperti yang diketik.
  text = text.replace(/^<skill name="([^"]+)" location="[^"]*">\n[\s\S]*?\n<\/skill>\s*/, '/skill:$1 ').trimEnd()
  const found = /\n*<attached_files>\n([\s\S]*?)\n<\/attached_files>$/.exec(text)
  if (found) text = text.slice(0, found.index)
  const code: Snippet[] = []
  text = text.replace(/\n*<selected_code file="([^"\n]*)" lines="([\d-]+)">\n([\s\S]*?)\n<\/selected_code>/g, (_, path, lines, text) => (code.push({ path, lines, text }), ''))
  return { text, paths: found ? found[1].split('\n') : [], code }
}

function applyDelta(draft: Json, e: Json): Json {
  const content = [...draft.content]
  const i = e.contentIndex
  const block = content[i]
  switch (e.type) {
    case 'text_start':
      content[i] = { type: 'text', text: '' }
      break
    case 'text_delta':
      content[i] = { type: 'text', text: (block?.text ?? '') + e.delta }
      break
    case 'text_end':
      content[i] = { type: 'text', text: e.content }
      break
    case 'thinking_start':
      content[i] = { type: 'thinking', thinking: '' }
      break
    case 'thinking_delta':
      content[i] = { type: 'thinking', thinking: (block?.thinking ?? '') + e.delta }
      break
    case 'thinking_end':
      content[i] = { type: 'thinking', thinking: e.content }
      break
    case 'toolcall_start': {
      // pi sebelum 0.84.3 tidak menyertakan id dan nama; keduanya menyusul di `toolcall_end`.
      const early = e.partial?.content?.[i]
      content[i] = { type: 'toolCall', id: e.id ?? early?.id, name: e.toolName ?? early?.name ?? '', arguments: {} }
      break
    }
    case 'toolcall_end':
      content[i] = e.toolCall
      break
    default:
      return draft
  }
  return { ...draft, content }
}

const without = <T,>(map: Record<string, T>, key: string) => {
  const { [key]: _, ...rest } = map
  return rest
}

export type Action =
  | { type: 'load'; chat: Chat }
  | { type: 'records'; records: Json[] }
  | { type: 'answered'; id: string; decision?: Decision }

export function reducer(chat: Chat, action: Action): Chat {
  if (action.type === 'load') return action.chat
  if (action.type === 'records') return action.records.reduce(applyRecord, chat)
  const call = chat.approvals.find((a) => a.id === action.id)?.toolCallId
  return {
    ...chat,
    decisions: call && action.decision ? { ...chat.decisions, [call]: action.decision } : chat.decisions,
    approvals: chat.approvals.filter((a) => a.id !== action.id),
    dialogs: chat.dialogs.filter((d) => d.id !== action.id)
  }
}

export function applyRecord(chat: Chat, r: Json): Chat {
  switch (r.type) {
    case 'agent_start':
      return { ...chat, running: true, notice: null }
    case 'agent_settled':
      return { ...chat, running: false, draft: null, queue: [], approvals: [], notice: null }
    case 'message_start':
      return r.message.role === 'assistant' ? { ...chat, draft: { ...r.message, content: [...r.message.content] } } : chat
    case 'message_update':
      return chat.draft ? { ...chat, draft: applyDelta(chat.draft, r.assistantMessageEvent) } : chat
    case 'message_end': {
      const m = r.message
      if (m.role === 'toolResult')
        return {
          ...chat,
          tools: { ...chat.tools, [m.toolCallId]: { ...chat.tools[m.toolCallId], running: false, result: m, isError: m.isError } }
        }
      if (!VISIBLE.has(m.role)) return chat
      return { ...chat, draft: m.role === 'assistant' ? null : chat.draft, messages: [...chat.messages, m] }
    }
    case 'tool_execution_start':
      return { ...chat, tools: { ...chat.tools, [r.toolCallId]: { running: true } } }
    case 'tool_execution_update':
      return { ...chat, tools: { ...chat.tools, [r.toolCallId]: { running: true, result: r.partialResult } } }
    case 'tool_execution_end':
      return {
        ...chat,
        tools: { ...chat.tools, [r.toolCallId]: { running: false, result: r.result, isError: r.isError, ms: r.durationMs } }
      }
    case 'queue_update':
      return { ...chat, queue: [...r.steering, ...r.followUp] }
    case 'compaction_start':
      return { ...chat, notice: t('Memadatkan percakapan agar muat di konteks…') }
    case 'compaction_end':
      return { ...chat, notice: null }
    case 'auto_retry_start':
      return { ...chat, notice: `${t('Mencoba lagi')} ${r.attempt}/${r.maxAttempts}: ${r.errorMessage}` }
    case 'auto_retry_end':
      return { ...chat, notice: null }
    case 'gui_approval':
      return { ...chat, approvals: [...chat.approvals, r] }
    case 'gui_decision':
      return { ...chat, decisions: { ...chat.decisions, [r.toolCallId]: r.verdict } }
    case 'gui_exit':
      return { ...chat, running: false, draft: null, approvals: [], dialogs: [], notice: null, exit: r.message }
    case 'extension_ui_request':
      if (['select', 'confirm', 'input', 'editor'].includes(r.method)) return { ...chat, dialogs: [...chat.dialogs, r] }
      if (r.method === 'setStatus')
        return {
          ...chat,
          statuses: r.statusText ? { ...chat.statuses, [r.statusKey]: r.statusText } : without(chat.statuses, r.statusKey)
        }
      if (r.method === 'setWidget')
        return {
          ...chat,
          widgets: r.widgetLines ? { ...chat.widgets, [r.widgetKey]: r.widgetLines } : without(chat.widgets, r.widgetKey)
        }
      return chat
    default:
      return chat
  }
}
