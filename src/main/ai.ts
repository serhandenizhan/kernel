import { net } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { buildPrompt } from '@core/ai/prompt'
import { retrieveRelevantChunks, type NoteInput } from '@core/ai/retrieve'
import { DEFAULT_SETTINGS, type AiError, type AiSource, type AiStreamEvent, type TreeNode } from '@shared/types'
import { findClaude, runClaude } from './ai-cli'
import { devEnv } from './env'
import { log } from './log'
import type { Vault } from './vault/vault'

// Anthropic Messages API istemcisi (yalnızca ana süreçte çalışır; arayüz CSP gereği ağa çıkmaz).
// Testler asla ağa çıkmaz: KERNEL_TEST_AI_FIXTURE (SSE yanıt dosyası) ve KERNEL_TEST_AI_DUMP (istek gövdesi dökümü).

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'

const inflight = new Map<string, AbortController>()

function collectIds(nodes: TreeNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    out.push(n.id)
    if (n.children.length) collectIds(n.children, out)
  }
  return out
}

/** Anthropic SSE akışından text_delta parçalarını ayrıştırır */
export function parseSseEvents(chunk: string, state: { buf: string }): string[] {
  state.buf += chunk.replace(/\r\n/g, '\n')
  const texts: string[] = []
  let idx: number
  while ((idx = state.buf.indexOf('\n\n')) !== -1) {
    const rawEvent = state.buf.slice(0, idx)
    state.buf = state.buf.slice(idx + 2)
    for (const line of rawEvent.split('\n')) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (!data || data === '[DONE]') continue
      try {
        const parsed = JSON.parse(data) as {
          type?: string
          delta?: { type?: string; text?: string }
        }
        if (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta' && typeof parsed.delta.text === 'string') {
          texts.push(parsed.delta.text)
        }
      } catch {
        // Tamamlanmamış veya ilgisiz JSON satırı yoksayılır
      }
    }
  }
  return texts
}

export function cancelAiRequest(requestId: string): void {
  const ac = inflight.get(requestId)
  if (ac) {
    ac.abort()
    inflight.delete(requestId)
  }
}

export async function askVault(
  vault: Vault,
  apiKey: string,
  model: string,
  provider: 'subscription' | 'api',
  question: string,
  emit: (ev: AiStreamEvent) => void
): Promise<{ ok: true; requestId: string; sources: AiSource[] } | { ok: false; error: AiError }> {
  const key = apiKey.trim()
  const bin = provider === 'subscription' ? findClaude() : null
  if (provider === 'subscription' && !bin) return { ok: false, error: 'no-cli' }
  if (provider === 'api' && !key) return { ok: false, error: 'no-key' }
  const q = question.trim()
  if (!q) return { ok: false, error: 'empty' }

  const ids = collectIds(await vault.tree())
  const notes: NoteInput[] = []
  for (const id of ids) {
    try {
      const page = await vault.read(id)
      notes.push({ id: page.id, title: page.title, path: page.path, markdown: page.markdown })
    } catch {
      // Okunamayan not atlanır
    }
  }

  const chunks = retrieveRelevantChunks(notes, q)
  const prompt = buildPrompt(q, chunks)

  const seen = new Set<string>()
  const sources: AiSource[] = []
  for (const c of chunks) {
    const k = `${c.pageId}:${c.heading ?? ''}`
    if (seen.has(k)) continue
    seen.add(k)
    sources.push({ id: c.pageId, title: c.title, heading: c.heading })
  }

  const payload = {
    model: model.trim() || DEFAULT_SETTINGS.aiModel,
    max_tokens: 1024,
    stream: true,
    system: prompt.system,
    messages: prompt.messages
  }

  // Testlerde gönderilen yükün yalnızca getirilen parçaları içerdiğini doğrulamak için döküm yazılır
  const dumpPath = devEnv('KERNEL_TEST_AI_DUMP')
  if (dumpPath) {
    await mkdir(dirname(dumpPath), { recursive: true })
    await writeFile(dumpPath, JSON.stringify(payload, null, 2), 'utf8')
  }

  const fixture = devEnv('KERNEL_TEST_AI_FIXTURE')
  if (!bin && !fixture && devEnv('KERNEL_TEST')) {
    return { ok: false, error: 'network' }
  }

  const requestId = randomUUID()
  const ac = new AbortController()
  inflight.set(requestId, ac)

  // İstemci requestId'yi aldıktan sonra akış olayları başlasın
  setTimeout(() => {
    const run = bin
      ? runClaude({ bin, model: payload.model, system: prompt.system, input: prompt.messages.map((m) => m.content).join('\n\n'), signal: ac.signal, emit: (ev) => emit({ requestId, ...ev }) })
      : streamResponse({ requestId, key, payload, fixture, signal: ac.signal, emit })
    void run.finally(() => {
      inflight.delete(requestId)
    })
  }, 10)

  return { ok: true, requestId, sources }
}

async function streamResponse(opts: {
  requestId: string
  key: string
  payload: Record<string, unknown>
  fixture?: string
  signal: AbortSignal
  emit: (ev: AiStreamEvent) => void
}): Promise<void> {
  const { requestId, key, payload, fixture, signal, emit } = opts
  const sseState = { buf: '' }

  if (fixture) {
    try {
      const raw = await readFile(fixture, 'utf8')
      if (signal.aborted) return
      const texts = parseSseEvents(`${raw}\n\n`, sseState)
      for (const text of texts) {
        if (signal.aborted) return
        emit({ requestId, type: 'delta', text })
      }
      emit({ requestId, type: 'done' })
    } catch {
      emit({ requestId, type: 'error', error: 'network' })
    }
    return
  }

  try {
    const res = await net.fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': ANTHROPIC_VERSION
      },
      body: JSON.stringify(payload),
      signal
    })

    if (res.status === 401 || res.status === 403) {
      emit({ requestId, type: 'error', error: 'invalid-key' })
      return
    }
    if (res.status === 429) {
      emit({ requestId, type: 'error', error: 'rate-limit' })
      return
    }
    if (!res.ok || !res.body) {
      emit({ requestId, type: 'error', error: 'network' })
      return
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    while (true) {
      const { value, done } = await reader.read()
      if (signal.aborted) return
      if (done) break
      const chunk = decoder.decode(value, { stream: true })
      for (const text of parseSseEvents(chunk, sseState)) {
        emit({ requestId, type: 'delta', text })
      }
    }
    const tail = decoder.decode()
    if (tail) {
      for (const text of parseSseEvents(`${tail}\n\n`, sseState)) {
        emit({ requestId, type: 'delta', text })
      }
    }
    emit({ requestId, type: 'done' })
  } catch (e) {
    if (signal.aborted) return
    log.warn(`ai request failed: ${e instanceof Error ? e.message : 'unknown'}`)
    emit({ requestId, type: 'error', error: 'network' })
  }
}
