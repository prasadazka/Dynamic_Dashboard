import { FiActivity, FiAlertTriangle, FiCpu, FiInfo, FiLink2, FiPieChart, FiTrendingUp, FiZap, FiBarChart2, FiLayers } from 'react-icons/fi'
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

// Sentiment shown with colour and a word.
const SENTIMENT = {
  positive: { label: 'Positive', border: 'border-l-emerald-500', tile: 'bg-emerald-50 text-emerald-700', pill: 'bg-emerald-50 text-emerald-800' },
  negative: { label: 'Negative', border: 'border-l-red-500', tile: 'bg-red-50 text-red-700', pill: 'bg-red-50 text-red-800' },
  neutral: { label: 'Neutral', border: 'border-l-slate-300', tile: 'bg-slate-100 text-slate-600', pill: 'bg-slate-100 text-slate-700' },
}

export const NarrativeBadge = ({ narrative }) => {
  const ai = narrative === 'ai'
  const Icon = ai ? FiZap : FiCpu
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
        ai ? 'bg-violet-50 text-violet-800' : 'bg-gray-100 text-gray-700'
      }`}
      title={ai ? 'Sentences written by AI from numbers computed on your data; every number is checked against them.' : 'Sentences filled in from numbers computed on your data.'}
    >
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {ai ? 'AI summary of computed facts' : 'Automatic insights'}
    </span>
  )
}

const InsightCard = ({ insight }) => {
  const s = SENTIMENT[insight.sentiment] || SENTIMENT.neutral
  const Icon = KIND_ICONS[insight.kind] || FiActivity
  return (
    <li className={`bg-white rounded-2xl shadow-sm border border-gray-100 border-l-4 ${s.border} p-4 flex gap-3`}>
      <div className={`h-9 w-9 flex-shrink-0 rounded-xl flex items-center justify-center ${s.tile}`}>
        <Icon className="w-4 h-4" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-gray-900 leading-snug">{insight.headline}</h3>
        {insight.detail && <p className="mt-1 text-sm text-gray-600 leading-relaxed">{insight.detail}</p>}
        <p className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
          <span className={`rounded-full px-2 py-0.5 font-medium ${s.pill}`}>{s.label}</span>
          {insight.kind && <span className="rounded-full px-2 py-0.5 bg-gray-50 text-gray-600 capitalize">{insight.kind}</span>}
        </p>
      </div>
    </li>
  )
}

const InsightsSection = ({ analytics, filterNote }) => {
  const insights = analytics.insights || []
  const filtered = analytics.filtered || (analytics.applied_filters || []).length > 0
  return (
    <Section id="insights" title="Key insights" extra={<NarrativeBadge narrative={analytics.narrative} />}>
      {(filtered || filterNote) && (
        <p className="flex items-start gap-1.5 text-xs text-gray-600">
          <FiInfo className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-gray-400" aria-hidden="true" />
          <span>
            {filtered && 'Insights for filtered data use automatic wording. '}
            {filterNote && `${filterNote}.`}
          </span>
        </p>
      )}
      {insights.length ? (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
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

export default InsightsSection
