import { FiArrowRight, FiCpu, FiDownload, FiFileText, FiLock, FiPieChart, FiUploadCloud, FiZap } from 'react-icons/fi'
import FileUpload from '../components/upload/FileUpload'
import { DOMAIN_THEMES } from '../utils/domainTheme'

const ICON = { strokeWidth: 1.75, 'aria-hidden': true }

const STEPS = [
  {
    Icon: FiUploadCloud,
    title: 'Upload',
    text: 'Drop CSV or Excel files. Sheets that share keys, like orders and customers, are linked automatically.',
  },
  {
    Icon: FiCpu,
    title: 'Analyze',
    text: 'Savant AI profiles every column and plans the KPIs and charts that fit your data.',
  },
  {
    Icon: FiPieChart,
    title: 'Visualize',
    text: 'Filter the dashboard, share its link, and ask questions. Every answer is calculated from your data.',
  },
]

const FACTS = [
  { Icon: FiFileText, label: 'CSV, XLSX, XLSM' },
  { Icon: FiZap, label: 'Dashboard in under a minute' },
  { Icon: FiLock, label: 'Up to 30 MB per upload' },
]

const DOMAINS = Object.values(DOMAIN_THEMES).filter((t) => t.id !== 'Generic')

const Upload = () => (
  <div className="space-y-8">
    {/* intro */}
    <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="max-w-2xl">
        <p className="eyebrow mb-2">Savant AI</p>
        <h1 className="text-text">
          Turn spreadsheets into <span className="text-brand">a dashboard.</span>
        </h1>
        <p className="mt-3 text-[16px] leading-relaxed text-gray-600">
          Upload your files. Savant AI links related sheets, builds a dashboard for your data, and answers questions about it in plain English.
        </p>
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="Highlights">
        {FACTS.map(({ Icon, label }) => (
          <li key={label} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-full bg-white border border-line-2 text-[13px] font-medium text-gray-700">
            <Icon className="w-4 h-4 text-brand" {...ICON} />
            {label}
          </li>
        ))}
      </ul>
    </section>

    {/* upload + side panel */}
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="card !p-6 md:!p-8">
        <div className="mb-5">
          <h2 className="!text-lg md:!text-xl">Upload your data</h2>
          <p className="mt-1 text-sm text-mute">Add one file, several files, or a workbook with several sheets.</p>
        </div>
        <FileUpload />
      </div>

      <aside className="space-y-6" aria-label="Help">
        <div className="relative overflow-hidden rounded-2xl bg-brand p-6 text-white shadow-card">
          <div className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/10" aria-hidden="true" />
          <div className="absolute -right-2 top-16 h-20 w-20 rounded-full bg-white/10" aria-hidden="true" />
          <div className="relative">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
              <FiDownload className="w-5 h-5" {...ICON} />
            </span>
            <h3 className="mt-4 text-lg font-semibold text-white">First time here? Try the demo.</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-white/80">
              Nine ready-to-use sample CSVs, one for each domain below. Unzip, upload any file, and watch the dashboard build itself.
            </p>
            <a
              href="/sample_data.zip"
              download="sample_data.zip"
              className="mt-5 inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-white text-brand-ink text-[13px] font-semibold hover:bg-brand-soft transition-colors"
            >
              <FiDownload className="w-4 h-4" {...ICON} />
              Download sample data
            </a>
          </div>
        </div>

        <div className="card">
          <h3 className="text-[15px] font-semibold">Built for your domain</h3>
          <p className="mt-1 text-sm text-mute">KPIs and charts adapt to what your columns describe.</p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {DOMAINS.map(({ id, label, Icon }) => (
              <li key={id} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-canvas border border-line text-[12.5px] font-medium text-gray-700">
                <Icon className="w-3.5 h-3.5 text-brand" {...ICON} />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </section>

    {/* how it works */}
    <section aria-labelledby="how-it-works">
      <div className="mb-4 flex items-center gap-3">
        <h2 id="how-it-works" className="!text-lg md:!text-xl">How it works</h2>
        <span className="h-px flex-1 bg-line-2" aria-hidden="true" />
      </div>
      <ol className="grid gap-4 md:grid-cols-3 md:gap-6">
        {STEPS.map(({ Icon, title, text }, i) => (
          <li key={title} className="card group relative animate-rise !p-6 transition-shadow hover:shadow-float motion-reduce:animate-none" style={{ animationDelay: `${i * 80}ms` }}>
            <div className="flex items-center justify-between">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <Icon className="w-[22px] h-[22px]" {...ICON} />
              </span>
              <span className="font-mono text-[13px] text-faint tabular">0{i + 1}</span>
            </div>
            <h3 className="mt-5 text-[17px] font-semibold">{title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{text}</p>
            {i < STEPS.length - 1 && (
              <span className="absolute -right-[26px] top-1/2 z-10 hidden h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-line-2 bg-white text-brand shadow-card md:flex" aria-hidden="true">
                <FiArrowRight className="h-3.5 w-3.5" />
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  </div>
)

export default Upload
