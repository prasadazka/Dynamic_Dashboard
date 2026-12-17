import { useEffect, useId, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { FiX, FiSend, FiZap, FiTrash2, FiMaximize2, FiMinimize2, FiCode, FiRefreshCw } from 'react-icons/fi'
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
  p: ({ node, ...props }) => <p className="text-sm leading-relaxed mb-2 last:mb-0" {...props} />,
  ul: ({ node, ...props }) => <ul className="list-disc pl-5 my-1.5 space-y-0.5 text-sm" {...props} />,
  ol: ({ node, ...props }) => <ol className="list-decimal pl-5 my-1.5 space-y-0.5 text-sm" {...props} />,
  strong: ({ node, ...props }) => <strong className="font-semibold text-gray-900" {...props} />,
  // Answers are model output: only https links are clickable; anything else is plain text.
  a: ({ node, href, children }) =>
    isHttps(href) ? (
      <a href={href} className="underline" target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  table: ({ node, ...props }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full text-xs border-collapse" {...props} />
    </div>
  ),
  th: ({ node, ...props }) => <th className="border border-gray-200 px-2 py-1 text-left font-semibold" {...props} />,
  td: ({ node, ...props }) => <td className="border border-gray-200 px-2 py-1" {...props} />,
}

const Answer = ({ turn, accent, onAsk }) => {
  const [showSql, setShowSql] = useState(false)
  const sqlId = useId()
  const { result } = turn
  return (
    <div className="bg-white text-gray-800 border border-gray-200 p-3 rounded-xl shadow-sm">
      {/* No images: an external image URL in an answer would be fetched on render (a data-leak beacon). */}
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdown} disallowedElements={['img']}>
        {result.answer}
      </ReactMarkdown>
      {result.chart && (
        <div className="mt-2">
          <p className="text-xs font-medium text-gray-600 mb-1">{result.chart.title}</p>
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
            className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-800"
          >
            <FiCode className="w-3 h-3" aria-hidden="true" /> {showSql ? 'Hide SQL' : 'Show SQL'}
          </button>
          {showSql && (
            <pre id={sqlId} className="mt-1 bg-gray-900 text-gray-100 rounded-md p-2 text-[11px] overflow-x-auto whitespace-pre-wrap">
              {result.sql.join('\n\n')}
            </pre>
          )}
        </div>
      )}
      {result.followups?.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {result.followups.map((q, i) => (
            <button key={`${i}-${q}`} type="button" onClick={() => onAsk(q)} className="text-[11px] bg-gray-100 text-gray-700 hover:bg-gray-200 px-2.5 py-1 rounded-full text-left">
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

  const size = expanded ? 'w-[min(640px,calc(100vw-2rem))] h-[min(820px,85vh)]' : 'w-[min(420px,calc(100vw-2rem))] h-[min(600px,80vh)]'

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
      className={`fixed bottom-6 right-6 z-50 ${size} bg-white rounded-2xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden`}>
      <div className="flex items-center justify-between px-4 py-3 text-white" style={{ background: theme.accentFrom }}>
        <div className="flex items-center gap-2 min-w-0">
          <FiZap className="w-5 h-5 flex-shrink-0" />
          <div className="min-w-0">
            <h3 className="font-semibold text-sm leading-tight">Ask your data</h3>
            <p className="text-[11px] opacity-90 leading-tight">{filters.length ? 'Using the dashboard filters' : 'Answers are calculated from your tables'}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={expanded ? 'Shrink' : 'Expand'} onClick={() => setExpanded((v) => !v)} className="p-1.5 rounded hover:bg-white/15">
            {expanded ? <FiMinimize2 className="w-4 h-4" /> : <FiMaximize2 className="w-4 h-4" />}
          </button>
          <button type="button" aria-label="Clear conversation" onClick={() => setTurns([])} disabled={busy} className="p-1.5 rounded hover:bg-white/15">
            <FiTrash2 className="w-4 h-4" />
          </button>
          <button type="button" aria-label="Close" onClick={onClose} className="p-1.5 rounded hover:bg-white/15">
            <FiX className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-gray-50" aria-live="polite" aria-busy={busy}>
        {turns.length === 0 && (
          <div className="text-sm text-gray-600 p-2">
            <p className="mb-2">Ask anything about this dataset: totals, rankings, trends, comparisons across sheets.</p>
            <div className="flex flex-wrap gap-1.5">
              {STARTERS.map((q) => (
                <button key={q} type="button" onClick={() => ask(q)} className="text-xs bg-white border border-gray-200 hover:border-gray-400 px-2.5 py-1 rounded-full">
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((turn) => (
          <div key={turn.id} className="space-y-2">
            <div className="ml-auto max-w-[85%] w-fit text-white text-sm px-3 py-2 rounded-xl" style={{ background: theme.accentFrom }}>
              {turn.question}
            </div>
            {turn.status === 'loading' && (
              <div className="flex items-center gap-2 text-sm text-gray-500 px-2">
                <span className="flex gap-1">
                  <span className="h-2 w-2 bg-gray-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
                  <span className="h-2 w-2 bg-gray-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
                  <span className="h-2 w-2 bg-gray-400 rounded-full animate-bounce" />
                </span>
                Analyzing…
              </div>
            )}
            {turn.status === 'error' && (
              <div className="bg-red-50 text-red-800 border border-red-200 p-3 rounded-xl text-sm flex items-start justify-between gap-2">
                <span>{turn.error}</span>
                <button type="button" onClick={() => ask(turn.question, turn.id)} disabled={busy} className="inline-flex items-center gap-1 text-xs font-medium hover:underline flex-shrink-0">
                  <FiRefreshCw className="w-3 h-3" /> Retry
                </button>
              </div>
            )}
            {turn.status === 'done' && <Answer turn={turn} accent={theme.accentFrom} onAsk={ask} />}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          ask(input)
        }}
        className="border-t border-gray-200 bg-white p-3 flex items-center gap-2"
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
          className="flex-1 border border-gray-300 rounded-full py-2 px-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-gray-50"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          aria-label="Send"
          className="h-9 w-9 rounded-full flex items-center justify-center text-white disabled:bg-gray-200 disabled:text-gray-400"
          style={busy || !input.trim() ? undefined : { background: theme.accentFrom }}
        >
          <FiSend className="w-4 h-4" />
        </button>
      </form>
    </div>
  )
}

export default DatasetChat
