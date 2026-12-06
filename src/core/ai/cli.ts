// Claude Code CLI ile yanıt alma (abonelik): saf argüman / ortam / çıktı yardımcıları

/** Abonelik yolu her zaman bu modeli kullanır (kullanım limitini az harcar) */
export const CLI_MODEL = 'claude-haiku-5-5'

/** Yalnızca metin üretimi: araç, MCP, hook, CLAUDE.md, eklenti ve oturum kaydı kapalı */
export function cliArgs(system: string): string[] {
  return ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--safe-mode', '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--model', CLI_MODEL, '--system-prompt', system]
}

/** API anahtarı / yönlendirme değişkenleri kalırsa abonelik yerine API kullanılır */
export function cliEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  const { ANTHROPIC_API_KEY: _k, ANTHROPIC_AUTH_TOKEN: _t, ANTHROPIC_BASE_URL: _u, CLAUDECODE: _c, ...rest } = env
  return rest
}

export type CliEvent = { type: 'delta'; text: string } | { type: 'done' } | { type: 'error'; error: 'cli-auth' | 'rate-limit' | 'network' }

export function parseCliLine(line: string): CliEvent | null {
  let o: { type?: string; is_error?: boolean; result?: unknown; event?: { type?: string; delta?: { type?: string; text?: unknown } } }
  try {
    o = JSON.parse(line) as typeof o
  } catch {
    return null
  }
  const d = o?.event?.delta
  if (o?.type === 'stream_event' && d?.type === 'text_delta' && typeof d.text === 'string') return { type: 'delta', text: d.text }
  if (o?.type !== 'result') return null
  if (!o.is_error) return { type: 'done' }
  const msg = String(o.result ?? '')
  return { type: 'error', error: /log ?in|logged|auth|credential/i.test(msg) ? 'cli-auth' : /limit|429/i.test(msg) ? 'rate-limit' : 'network' }
}
