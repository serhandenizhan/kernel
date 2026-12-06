import { useEffect, useRef, useState } from 'react'
import { extractCitations } from '@core/ai/prompt'
import type { AiError, AiSource } from '@shared/types'
import { openWikiTarget } from '../editor/nodes/WikiLink'
import { useT } from '../lib/i18n'
import { kernel } from '../lib/kernel'
import { modKey } from '../lib/platform'
import { useStore } from '../state/store'

const ERROR_KEYS: Record<AiError, Parameters<ReturnType<typeof useT>>[0]> = {
  'no-key': 'ai.err.noKey',
  'invalid-key': 'ai.err.invalidKey',
  'rate-limit': 'ai.err.rateLimit',
  network: 'ai.err.network',
  empty: 'ai.placeholder',
  'no-cli': 'ai.noCli',
  'cli-auth': 'ai.err.cliAuth'
}

// Kasaya sor paneli (Cmd+Shift+A): yerel parçalarla Anthropic üzerinden yanıt + tıklanabilir [[Not]] atıfları
export function AskVaultPanel() {
  const t = useT()
  const provider = useStore((s) => s.settings.aiProvider)
  const [status, setStatus] = useState<{ hasKey: boolean; hasCli: boolean } | null>(null)
  const ready = status ? (provider === 'api' ? status.hasKey : status.hasCli) : null
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [sources, setSources] = useState<AiSource[]>([])
  const [error, setError] = useState<AiError | null>(null)
  const [busy, setBusy] = useState(false)
  const activeReq = useRef<string | null>(null)

  const close = () => {
    if (activeReq.current) {
      void kernel.ai.cancel(activeReq.current)
      activeReq.current = null
    }
    useStore.getState().setOverlay(null)
  }

  useEffect(() => {
    void kernel.ai.status().then(setStatus)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    return kernel.ai.onStream((ev) => {
      if (ev.requestId !== activeReq.current) return
      if (ev.type === 'delta') {
        setAnswer((prev) => prev + ev.text)
      } else if (ev.type === 'done') {
        setBusy(false)
        activeReq.current = null
      } else if (ev.type === 'error') {
        setBusy(false)
        setError(ev.error)
        activeReq.current = null
      }
    })
  }, [])

  const submit = async () => {
    const q = question.trim()
    if (!q || busy) return
    if (activeReq.current) void kernel.ai.cancel(activeReq.current)
    setBusy(true)
    setError(null)
    setAnswer('')
    setSources([])

    const res = await kernel.ai.ask(q).catch(() => ({ ok: false as const, error: 'network' as const }))
    if (!res.ok) {
      setBusy(false)
      setError(res.error)
      return
    }
    activeReq.current = res.requestId
    setSources(res.sources)
  }

  const segments = extractCitations(answer)

  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <div className="modal ai-modal glass" role="dialog" aria-label={t('ai.title')} data-testid="ai-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{t('ai.title')}</h3>
          <button className="icon-btn modal-close" data-testid="ai-close" title={t('ai.close')} aria-label={t('ai.close')} onClick={close}>
            ×
          </button>
        </div>

        <p className="setting-hint ai-privacy" data-testid="ai-privacy">
          {t('ai.privacy')} {t(provider === 'api' ? 'ai.billing.api' : 'ai.billing.subscription')}
        </p>

        {ready === false ? (
          <div className="ai-no-key" data-testid="ai-no-key">
            <p>{t(provider === 'api' ? 'ai.noKey' : 'ai.noCli')}</p>
            <button className="btn small" data-testid="ai-recheck" onClick={() => void kernel.ai.status().then(setStatus)}>
              {t('ai.recheck')}
            </button>
            <button className="btn small primary" data-testid="ai-open-settings" onClick={() => useStore.getState().setOverlay('settings')}>
              {t('ai.openSettings')}
            </button>
          </div>
        ) : (
          <>
            <form
              className="ai-form"
              onSubmit={(e) => {
                e.preventDefault()
                void submit()
              }}
            >
              <input
                type="text"
                className="palette-input ai-input"
                data-testid="ai-question-input"
                autoFocus
                placeholder={t('ai.placeholder')}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
              {busy ? (
                <button
                  type="button"
                  className="btn small"
                  data-testid="ai-cancel-btn"
                  onClick={() => {
                    if (activeReq.current) void kernel.ai.cancel(activeReq.current)
                    activeReq.current = null
                    setBusy(false)
                  }}
                >
                  {t('ai.cancel')}
                </button>
              ) : (
                <button type="submit" className="btn small primary" data-testid="ai-ask-btn" disabled={!question.trim()}>
                  {t('ai.ask')}
                </button>
              )}
            </form>

            {error && (
              <div className="unsplash-error" data-testid="ai-error" role="alert">
                {t(ERROR_KEYS[error])}
              </div>
            )}

            {(answer || busy) && (
              <div className="ai-answer" data-testid="ai-answer" aria-live="polite">
                {!answer && busy ? (
                  <span className="setting-hint">{t('ai.asking')}</span>
                ) : (
                  segments.map((seg, i) =>
                    seg.type === 'text' ? (
                      <span key={i}>{seg.value}</span>
                    ) : (
                      <button
                        key={i}
                        type="button"
                        className="ai-citation"
                        data-testid="ai-citation"
                        onClick={(e) => {
                          void openWikiTarget(seg.target, modKey(e))
                          close()
                        }}
                      >
                        [[{seg.label}]]
                      </button>
                    )
                  )
                )}
              </div>
            )}

            {sources.length > 0 && (
              <div className="ai-sources" data-testid="ai-sources">
                <span className="ai-sources-label">{t('ai.sources')}:</span>
                {sources.map((s) => (
                  <button
                    key={`${s.id}:${s.heading ?? ''}`}
                    type="button"
                    className="ai-source-chip"
                    onClick={(e) => {
                      const target = s.heading ? `${s.title}#${s.heading}` : s.title
                      void openWikiTarget(target, modKey(e))
                      close()
                    }}
                  >
                    {s.heading ? `${s.title} › ${s.heading}` : s.title}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
