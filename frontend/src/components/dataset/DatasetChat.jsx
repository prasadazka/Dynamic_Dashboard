import { useEffect, useId, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { FiX, FiSend, FiZap, FiTrash2, FiMaximize2, FiMinimize2, FiCode, FiRefreshCw, FiArrowUpRight, FiCornerDownRight } from 'react-icons/fi'
import Tooltip from '../ui/Tooltip'
import { askQuestion } from '../../api/datasets'
import { ChartBody, DataTable, TruncatedNote } from './ChartCard'

const STARTERS = ['Give me an overview of this data', 'What are the biggest categories?', 'How has it changed over time?']
const HISTORY_TURNS = 6
// The backend rejects a history answer over 8000 chars (422); keep requests well inside its limits.
const MAX_ANSWER_CHARS = 4000
const MAX_SQL_ITEMS = 3
const MAX_SQL_CHARS = 2000

const clip = (s, n) => {
  const text = String(s ?? '')
  return text.length > n ? `${text.slice(0, n - 1)}…` : text
}

const isHttps = (href) => {
  try {
    return new URL(href).protocol === 'https:'
  } catch {
    return false
  }
}

const markdown = {
  p: ({ node, ...props }) => <p className="mb-2 text-[14px] leading-relaxed last:mb-0" {...props} />,
  ul: ({ node, ...props }) => <ul className="my-2 list-disc space-y-1 pl-5 text-[14px] marker:text-brand" {...props} />,
  ol: ({ node, ...props }) => <ol className="my-2 list-decimal space-y-1 pl-5 text-[14px] marker:font-semibold marker:text-brand" {...props} />,
  strong: ({ node, ...props }) => <strong className="font-semibold text-text" {...props} />,
  code: ({ node, ...props }) => <code className="rounded bg-sunken px-1 py-0.5 font-mono text-[12px] text-brand-ink" {...props} />,
  // Answers are model output: only https links are clickable; anything else is plain text.
  a: ({ node, href, children }) =>
    isHttps(href) ? (
      <a href={href} className="font-medium text-brand underline underline-offset-2" target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  table: ({ node, ...props }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-line">
      <table className="w-full border-collapse text-xs" {...props} />
    </div>
  ),
  th: ({ node, ...props }) => <th className="border-b border-line-2 bg-canvas px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500" {...props} />,
  td: ({ node, ...props }) => <td className="border-b border-line px-3 py-2 last:border-b-0" {...props} />,
}

// The small round mark beside each answer.
const Avatar = () => (
  <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand" aria-hidden="true">
    <FiZap className="h-3.5 w-3.5" strokeWidth={2} />
  </span>
)

const Answer = ({ turn, accent, onAsk }) => {
  const [showSql, setShowSql] = useState(false)
  const sqlId = useId()
  const { result } = turn
  return (
    <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-line bg-white p-4 text-gray-800 shadow-card">
      {/* No images: an external image URL in an answer would be fetched on render (a data-leak beacon). */}
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdown} disallowedElements={['img']}>
        {result.answer}
      </ReactMarkdown>
      {result.chart && (
        <div className="mt-3 rounded-xl border border-line bg-canvas/60 p-3">
          <p className="mb-1 text-xs font-semibold text-gray-600">{result.chart.title}</p>
          <ChartBody chart={{ ...result.chart, pivoted: false }} accent={accent} height={200} />
          {result.chart.truncated && result.chart.rows?.length > 0 && <TruncatedNote count={result.chart.rows.length} />}
        </div>
      )}
      {result.table && (
        <div className="mt-2">
          <DataTable columns={result.table.columns} rows={result.table.rows} />
          {result.table.truncated && result.table.rows?.length > 0 && <TruncatedNote count={result.table.rows.length} />}
        </div>
      )}
      {result.sql?.length > 0 && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowSql((v) => !v)}
            aria-expanded={showSql}
            aria-controls={sqlId}
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] font-semibold text-gray-500 transition-colors hover:bg-sunken hover:text-gray-800"
          >
            <FiCode className="w-3 h-3" aria-hidden="true" /> {showSql ? 'Hide SQL' : 'Show SQL'}
          </button>
          {showSql && (
            <pre id={sqlId} className="mt-1.5 overflow-x-auto whitespace-pre-wrap rounded-lg bg-[#1f1a3d] p-3 font-mono text-[11px] leading-relaxed text-[#e9e4fa]">
              {result.sql.join('\n\n')}
            </pre>
          )}
        </div>
      )}
      {result.followups?.length > 0 && (
        <div className="mt-3 flex flex-col gap-1.5 border-t border-line pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Ask next</p>
          {result.followups.map((q, i) => (
            <button key={`${i}-${q}`} type="button" onClick={() => onAsk(q)} className="group inline-flex w-fit max-w-full items-center gap-2 rounded-xl bg-brand-soft px-3 py-1.5 text-left text-[12.5px] font-medium text-brand-ink transition-colors hover:bg-primary-100">
              <FiCornerDownRight className="h-3.5 w-3.5 flex-shrink-0 opacity-60" aria-hidden="true" />
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const DatasetChat = ({ datasetId, filters, theme, onClose }) => {
  const [turns, setTurns] = useState([]) // {id, question, status: loading|done|error, result?, error?}
  const [input, setInput] = useState('')
  const [expanded, setExpanded] = useState(false)
  const endRef = useRef(null)
  const panelRef = useRef(null)
  const inputRef = useRef(null)
  const busy = turns.some((t) => t.status === 'loading')

  // Focus the question box on open; give focus back to the "Ask Data" button (or whatever opened us) on close.
  useEffect(() => {
    const opener = document.activeElement
    inputRef.current?.focus()
    return () => {
      const trigger = document.getElementById('ask-data-button') || opener
      if (trigger?.isConnected) trigger.focus()
    }
  }, [])

  // The input is disabled while an answer loads; put focus back when it's done, unless the user moved on.
  useEffect(() => {
    const active = document.activeElement
    if (!busy && (active === document.body || panelRef.current?.contains(active))) inputRef.current?.focus()
  }, [busy])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [turns])

  useEffect(() => setTurns([]), [datasetId])

  const ask = async (question, retryId = null) => {
    const q = question.trim()
    if (!q || busy) return
    const id = retryId ?? Date.now()
    const history = turns
      .filter((t) => t.status === 'done' && t.id !== id)
      .slice(-HISTORY_TURNS)
      .map((t) => ({
        question: clip(t.question, 2000),
        answer: clip(t.result.answer, MAX_ANSWER_CHARS),
        sql: (t.result.sql || []).slice(-MAX_SQL_ITEMS).map((q) => clip(q, MAX_SQL_CHARS)),
      }))
    setTurns((current) =>
      retryId ? current.map((t) => (t.id === id ? { ...t, status: 'loading', error: null } : t)) : [...current, { id, question: q, status: 'loading' }],
    )
    setInput('')
    try {
      const result = await askQuestion(datasetId, { question: q, history, filters })
      setTurns((current) => current.map((t) => (t.id === id ? { ...t, status: 'done', result } : t)))
    } catch (err) {
      setTurns((current) => current.map((t) => (t.id === id ? { ...t, status: 'error', error: err.message } : t)))
    }
  }

  // Phones: a sheet from the bottom, under the app header. From md up: a floating panel.
  const size = expanded
    ? 'md:w-[min(680px,calc(100vw-2rem))] md:h-[min(840px,88vh)]'
    : 'md:w-[min(440px,calc(100vw-2rem))] md:h-[min(640px,82vh)]'
  const iconBtn = 'flex h-8 w-8 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-40 disabled:hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70'

  return (
    <div
      ref={panelRef}
      id="ask-data-panel"
      role="dialog"
      aria-label="Ask your data"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
      className={`fixed inset-x-0 bottom-0 z-50 h-[calc(100dvh-4rem)] w-full md:inset-x-auto md:bottom-6 md:right-6 ${size} flex animate-[panel-in_220ms_cubic-bezier(0.22,0.8,0.24,1)] flex-col overflow-hidden rounded-t-3xl md:rounded-3xl border border-line-2 bg-white shadow-[0_32px_80px_-20px_rgba(31,26,61,0.45)] transition-[width,height] duration-300`}
    >
      {/* header */}
      <div className="relative flex items-center justify-between overflow-hidden bg-gradient-to-br from-[#7a5de6] to-[#4d2fb8] px-5 py-4 text-white">
        <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-white/10" aria-hidden="true" />
        <div className="pointer-events-none absolute right-16 top-6 h-12 w-12 rounded-full bg-white/10" aria-hidden="true" />
        <div className="relative flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-inset ring-white/25">
            <FiZap className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold leading-tight tracking-tight">Ask your data</h3>
            <p className="mt-0.5 truncate text-[12px] leading-tight text-white/75">
              {filters.length ? 'Using the dashboard filters' : 'Answers are calculated from your tables'}
            </p>
          </div>
        </div>
        <div className="relative flex items-center gap-0.5">
          <Tooltip label={expanded ? 'Shrink' : 'Expand'} side="bottom" className="hidden md:block">
            <button type="button" aria-label={expanded ? 'Shrink' : 'Expand'} onClick={() => setExpanded((v) => !v)} className={iconBtn}>
              {expanded ? <FiMinimize2 className="h-4 w-4" aria-hidden="true" /> : <FiMaximize2 className="h-4 w-4" aria-hidden="true" />}
            </button>
          </Tooltip>
          <Tooltip label="Clear conversation" side="bottom">
            <button type="button" aria-label="Clear conversation" onClick={() => setTurns([])} disabled={busy} className={iconBtn}>
              <FiTrash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Close" side="bottom">
            <button type="button" aria-label="Close" onClick={onClose} className={iconBtn}>
              <FiX className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* conversation */}
      <div className="flex-1 space-y-5 overflow-y-auto bg-canvas px-4 py-5" aria-live="polite" aria-busy={busy}>
        {turns.length === 0 && (
          <div className="px-1 py-2">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
              <FiZap className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <h4 className="mt-4 text-lg font-bold tracking-tight text-text">What would you like to know?</h4>
            <p className="mt-1 text-sm leading-relaxed text-gray-600">Ask about totals, rankings, trends or comparisons across sheets. Every answer is calculated from your data.</p>
            <p className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-400">Try asking</p>
            <div className="flex flex-col gap-2">
              {STARTERS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => ask(q)}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 text-left text-[13.5px] font-medium text-gray-700 shadow-card transition-all hover:border-brand hover:text-brand-ink hover:shadow-float"
                >
                  {q}
                  <FiArrowUpRight className="h-4 w-4 flex-shrink-0 text-gray-300 transition-colors group-hover:text-brand" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((turn) => (
          <div key={turn.id} className="space-y-3">
            <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-[14px] leading-relaxed text-white shadow-card">{turn.question}</div>
            {turn.status === 'loading' && (
              <div className="flex items-center gap-2.5">
                <Avatar />
                <div className="flex items-center gap-2.5 rounded-2xl rounded-tl-md border border-line bg-white px-4 py-3 text-sm text-gray-500 shadow-card">
                  <span className="flex gap-1" aria-hidden="true">
                    <span className="h-2 w-2 animate-bounce rounded-full bg-brand/70 [animation-delay:-0.3s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-brand/70 [animation-delay:-0.15s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-brand/70" />
                  </span>
                  Analyzing…
                </div>
              </div>
            )}
            {turn.status === 'error' && (
              <div className="flex items-start gap-2.5">
                <Avatar />
                <div className="flex flex-1 items-start justify-between gap-3 rounded-2xl rounded-tl-md border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
                  <span>{turn.error}</span>
                  <button type="button" onClick={() => ask(turn.question, turn.id)} disabled={busy} className="inline-flex flex-shrink-0 items-center gap-1 text-xs font-semibold hover:underline">
                    <FiRefreshCw className="h-3 w-3" aria-hidden="true" /> Retry
                  </button>
                </div>
              </div>
            )}
            {turn.status === 'done' && (
              <div className="flex items-start gap-2.5">
                <Avatar />
                <Answer turn={turn} accent={theme.accentFrom} onAsk={ask} />
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {/* composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          ask(input)
        }}
        className="flex items-center gap-2 border-t border-line-2 bg-white p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]"
      >
        <input
          ref={inputRef}
          type="text"
          value={input}
          maxLength={1000}
          onChange={(e) => setInput(e.target.value)}
          disabled={busy}
          placeholder={busy ? 'Analyzing…' : 'Ask about your data…'}
          aria-label="Your question"
          className="h-11 flex-1 rounded-xl border border-line-2 bg-canvas px-4 text-[16px] text-text placeholder:text-gray-400 md:text-sm placeholder:text-gray-400 transition-colors focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          aria-label="Send"
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-white shadow-card transition-colors hover:bg-brand-600 disabled:bg-sunken disabled:text-gray-300 disabled:shadow-none"
        >
          <FiSend className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </form>
    </div>
  )
}

export default DatasetChat
