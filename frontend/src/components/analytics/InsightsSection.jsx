import { memo } from 'react'
import { FiActivity, FiAlertTriangle, FiCpu, FiInfo, FiLink2, FiPieChart, FiTrendingUp, FiZap, FiBarChart2, FiLayers } from 'react-icons/fi'
import Tooltip from '../ui/Tooltip'
import { Section, EmptyNote } from './common'

const KIND_ICONS = {
  trend: FiTrendingUp,
  driver: FiLayers,
  concentration: FiPieChart,
  breakdown: FiPieChart,
  gap: FiBarChart2,
  correlation: FiLink2,
  outlier: FiAlertTriangle,
}

// Sentiment shown with colour and a word, never colour alone.
const SENTIMENT = {
  positive: { label: 'Positive', tile: 'bg-emerald-50 text-emerald-700', pill: 'bg-emerald-50 text-emerald-800', dot: 'bg-emerald-500', bar: 'bg-emerald-500' },
  negative: { label: 'Negative', tile: 'bg-red-50 text-red-700', pill: 'bg-red-50 text-red-800', dot: 'bg-red-500', bar: 'bg-red-500' },
  neutral: { label: 'Neutral', tile: 'bg-brand-soft text-brand', pill: 'bg-sunken text-gray-700', dot: 'bg-gray-400', bar: 'bg-brand/40' },
}

export const NarrativeBadge = ({ narrative }) => {
  const ai = narrative === 'ai'
  const Icon = ai ? FiZap : FiCpu
  return (
    <Tooltip label={ai ? 'Written by AI, numbers checked against your data' : 'Wording filled in from computed numbers'} side="bottom">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
          ai ? 'bg-brand-soft text-brand-ink' : 'bg-sunken text-gray-700'
        }`}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {ai ? 'AI summary of computed facts' : 'Automatic insights'}
      </span>
    </Tooltip>
  )
}

const InsightCard = ({ insight }) => {
  const s = SENTIMENT[insight.sentiment] || SENTIMENT.neutral
  const Icon = KIND_ICONS[insight.kind] || FiActivity
  return (
    <li className="relative flex flex-col overflow-hidden rounded-2xl border border-line bg-white p-5 pl-6 shadow-card transition-shadow hover:shadow-float">
      <span className={`absolute inset-y-0 left-0 w-1 ${s.bar}`} aria-hidden="true" />
      <div className="flex items-center justify-between gap-2">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${s.tile}`}>
          <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${s.pill}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
          {s.label}
        </span>
      </div>
      {insight.kind && <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-400">{insight.kind}</p>}
      <h3 className={`${insight.kind ? 'mt-1' : 'mt-4'} text-[15px] font-semibold leading-snug text-text`}>{insight.headline}</h3>
      {insight.detail && <p className="mt-2 text-sm leading-relaxed text-gray-600">{insight.detail}</p>}
    </li>
  )
}

const InsightsSection = ({ analytics, filterNote }) => {
  const insights = analytics.insights || []
  const filtered = analytics.filtered || (analytics.applied_filters || []).length > 0
  const count = (kind) => insights.filter((i) => (i.sentiment || 'neutral') === kind).length
  return (
    <Section
      id="insights"
      title="Key insights"
      subtitle={insights.length ? `${insights.length} finding${insights.length > 1 ? 's' : ''} from your data` : null}
      extra={<NarrativeBadge narrative={analytics.narrative} />}
    >
      {insights.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Summary of findings">
          {['positive', 'negative', 'neutral'].map((k) => (
            <li key={k} className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium text-gray-700">
              <span className={`h-2 w-2 rounded-full ${SENTIMENT[k].dot}`} aria-hidden="true" />
              <span className="tabular-nums font-semibold text-text">{count(k)}</span> {SENTIMENT[k].label.toLowerCase()}
            </li>
          ))}
        </ul>
      )}
      {(filtered || filterNote) && (
        <p className="flex items-start gap-2 rounded-xl bg-brand-soft px-4 py-2.5 text-xs text-brand-ink">
          <FiInfo className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          <span>
            {filtered && 'Insights for filtered data use automatic wording. '}
            {filterNote && `${filterNote}.`}
          </span>
        </p>
      )}
      {insights.length ? (
        <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {insights.map((insight, i) => (
            <InsightCard key={insight.id || i} insight={insight} />
          ))}
        </ul>
      ) : (
        <EmptyNote>No standout findings for this data{filtered ? ' with these filters' : ''}.</EmptyNote>
      )}
    </Section>
  )
}

export default memo(InsightsSection)
