// Kurulu ve giriş yapılmış Claude Code CLI'ını çalıştırır (yalnızca ana süreç)
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { createInterface } from 'node:readline'
import { cliArgs, cliEnv, parseCliLine, type CliEvent } from '@core/ai/cli'
import { devEnv } from './env'
import { log } from './log'

/** Finder'dan açılan uygulamanın PATH'i dardır: bilinen kurulum yerleri de aranır. Testler gerçek CLI'ı asla çalıştırmaz */
export function findClaude(): string | null {
  if (devEnv('KERNEL_TEST')) return devEnv('KERNEL_TEST_CLAUDE_BIN') ?? null
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude'
  const dirs = [join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env['PATH'] ?? '').split(delimiter)]
  return dirs.filter(Boolean).map((d) => join(d, name)).find((p) => existsSync(p)) ?? null
}

export function runClaude(opts: { bin: string; model: string; system: string; input: string; signal: AbortSignal; emit: (ev: CliEvent) => void }): Promise<void> {
  const { bin, model, system, input, signal, emit } = opts
  return new Promise((resolve) => {
    let finished = false
    const finish = (ev: CliEvent) => {
      if (finished || signal.aborted) return
      finished = true
      emit(ev)
    }
    // cwd geçici klasör: kasa ya da proje dosyaları CLI'ın bağlamına girmez
    const child = spawn(bin, cliArgs(model, system), { cwd: tmpdir(), env: cliEnv(process.env), signal, stdio: ['pipe', 'pipe', 'ignore'] })
    createInterface({ input: child.stdout }).on('line', (line) => {
      const ev = parseCliLine(line)
      if (!ev || signal.aborted) return
      if (ev.type === 'delta') emit(ev)
      else finish(ev)
    })
    child.on('error', (e) => {
      if (!signal.aborted) log.warn(`claude cli failed: ${e.message}`)
      finish({ type: 'error', error: 'network' })
      resolve()
    })
    child.on('close', () => {
      finish({ type: 'error', error: 'network' })
      resolve()
    })
    child.stdin.on('error', () => undefined)
    child.stdin.end(input)
  })
}
