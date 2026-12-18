// Loading placeholders shaped like the real pages (header card, view tabs, filter bar, then the content),
// so moving between Dashboard and Analytics doesn't jump from one grey layout to another.

const Bone = ({ className = '', style }) => <div className={`skeleton ${className}`} style={style} aria-hidden="true" />

const HeaderBones = () => (
  <div className="rounded-2xl border border-line bg-white p-5 shadow-card md:p-6" aria-hidden="true">
    <div className="flex items-start gap-4">
      <Bone className="h-12 w-12 flex-shrink-0 rounded-2xl" />
      <div className="min-w-0 flex-1 space-y-2.5">
        <Bone className="h-5 w-20 rounded-full" />
        <Bone className="h-7 w-2/3 max-w-md rounded-lg" />
        <Bone className="h-4 w-40 rounded-md" />
      </div>
    </div>
    <div className="mt-4 flex gap-2">
      <Bone className="h-7 w-36 rounded-full" />
    </div>
  </div>
)

const TabsBones = () => (
  <div className="flex gap-6 border-b border-line-2 pb-3 pt-2" aria-hidden="true">
    <Bone className="h-5 w-24 rounded-md" />
    <Bone className="h-5 w-24 rounded-md" />
  </div>
)

const FilterBones = () => (
  <div className="flex flex-wrap items-end gap-4 rounded-2xl border border-line bg-white px-5 py-4 shadow-card" aria-hidden="true">
    <Bone className="h-8 w-24 rounded-lg" />
    {[0, 1, 2].map((i) => (
      <div key={i} className="space-y-1.5">
        <Bone className="h-3 w-20 rounded" />
        <Bone className="h-10 w-48 rounded-lg" />
      </div>
    ))}
  </div>
)

const CardBones = ({ tall = false }) => (
  <div className="rounded-2xl border border-line bg-white p-5 shadow-card" aria-hidden="true">
    <div className="flex items-center gap-3">
      <Bone className="h-9 w-9 rounded-xl" />
      <Bone className="h-4 w-2/5 rounded-md" />
    </div>
    <Bone className={`mt-5 w-full rounded-xl ${tall ? 'h-48' : 'h-20'}`} />
    <Bone className="mt-4 h-3.5 w-4/5 rounded" />
    <Bone className="mt-2 h-3.5 w-3/5 rounded" />
  </div>
)

// The cards under the tabs of the Analytics page (also while the analysis itself is computed).
export const AnalyticsBodySkeleton = ({ label = 'Analysing the data…', withTabs = true }) => (
  <div role="status" className="space-y-6">
    <span className="sr-only">{label}</span>
    {withTabs && (
      <div className="flex flex-wrap gap-2" aria-hidden="true">
        {[28, 24, 24, 28, 24, 28].map((w, i) => (
          <Bone key={i} className="h-9 rounded-full" style={{ width: `${w * 4}px` }} />
        ))}
      </div>
    )}
    <div className="space-y-2" aria-hidden="true">
      <Bone className="h-7 w-48 rounded-lg" />
      <Bone className="h-4 w-64 rounded" />
    </div>
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <CardBones key={i} />
      ))}
    </div>
  </div>
)

export const DashboardBodySkeleton = () => (
  <div role="status" className="space-y-8">
    <span className="sr-only">Loading dashboard…</span>
    <div className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5">
          <div className="flex items-center gap-2.5">
            <Bone className="h-8 w-8 rounded-lg" />
            <Bone className="h-3.5 w-24 rounded" />
          </div>
          <Bone className="mt-5 h-8 w-28 rounded-lg" />
          <Bone className="mt-4 h-3.5 w-36 rounded" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2" aria-hidden="true">
      {[0, 1].map((i) => (
        <CardBones key={i} tall />
      ))}
    </div>
  </div>
)

// Whole page, used while the page's code or its dataset is loading. `view` picks the body.
export const DatasetPageSkeleton = ({ view = 'dashboard' }) => (
  <div className="space-y-5">
    <HeaderBones />
    <TabsBones />
    <FilterBones />
    {view === 'analytics' ? <AnalyticsBodySkeleton /> : <DashboardBodySkeleton />}
  </div>
)
