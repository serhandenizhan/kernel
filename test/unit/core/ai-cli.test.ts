import { describe, it, expect } from 'vitest'
import { cliArgs, cliEnv, parseCliLine } from '@core/ai/cli'

describe('Claude Code CLI sağlayıcısı', () => {
  it('araçlar, MCP, hook ve oturum kaydı kapalı çalışır', () => {
    const a = cliArgs('sistem')
    expect(a[a.indexOf('--tools') + 1]).toBe('')
    expect(a[a.indexOf('--model') + 1]).toBe('claude-haiku-5-5')
    for (const f of ['-p', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands']) expect(a).toContain(f)
  })
  it('API anahtarı ortamdan silinir: abonelik kullanılır', () => {
    expect(cliEnv({ PATH: '/bin', ANTHROPIC_API_KEY: 'x', ANTHROPIC_AUTH_TOKEN: 'y', ANTHROPIC_BASE_URL: 'z', CLAUDECODE: '1' })).toEqual({ PATH: '/bin' })
  })
  it('akış satırlarını ayrıştırır', () => {
    expect(parseCliLine('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"a"}}}')).toEqual({ type: 'delta', text: 'a' })
    expect(parseCliLine('{"type":"result","is_error":false}')).toEqual({ type: 'done' })
    expect(parseCliLine('{"type":"result","is_error":true,"result":"Not logged in · Please run /login"}')).toEqual({ type: 'error', error: 'cli-auth' })
    expect(parseCliLine('{"type":"result","is_error":true,"result":"usage limit reached"}')).toEqual({ type: 'error', error: 'rate-limit' })
    expect(parseCliLine('bozuk')).toBeNull()
  })
})
