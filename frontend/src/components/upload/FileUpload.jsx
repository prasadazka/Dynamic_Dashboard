import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiUploadCloud, FiX, FiAlertCircle, FiInfo, FiCheck } from 'react-icons/fi'
import { uploadDataset } from '../../api/datasets'
import { preloadDatasetPage } from '../../pages/lazyPages'

const ACCEPTED = ['.csv', '.xlsx', '.xlsm']
const MAX_MB = 30
// Shown in turn while the upload request runs (the server does everything in one request).
const STAGES = ['Uploading files…', 'Reading sheets…', 'Profiling columns…', 'Finding links between sheets…', 'Building your dashboard…']

const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)
const BADGE = { '.csv': 'bg-emerald-50 text-emerald-700', '.xlsx': 'bg-sky-50 text-sky-700', '.xlsm': 'bg-sky-50 text-sky-700' }

const extension = (name) => name.slice(name.lastIndexOf('.')).toLowerCase()

const FileUpload = () => {
  const [files, setFiles] = useState([])
  const [dragActive, setDragActive] = useState(false)
  const [stage, setStage] = useState(null)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const inputRef = useRef(null)
  const submitting = useRef(false) // blocks a second request before the disabled state renders
  const navigate = useNavigate()
  const busy = stage !== null

  useEffect(() => {
    if (!busy) return undefined
    const timer = setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 2500)
    return () => clearInterval(timer)
  }, [busy])

  const addFiles = (list) => {
    const incoming = Array.from(list || [])
    const oldExcel = incoming.filter((f) => extension(f.name) === '.xls')
    const rejected = incoming.filter((f) => !ACCEPTED.includes(extension(f.name)) && extension(f.name) !== '.xls')
    const accepted = incoming.filter((f) => ACCEPTED.includes(extension(f.name)))
    const problems = []
    if (oldExcel.length) {
      problems.push(`${oldExcel.map((f) => f.name).join(', ')}: the old .xls format isn't supported. Open it in Excel and save it as .xlsx.`)
    }
    if (rejected.length) problems.push(`${rejected.map((f) => f.name).join(', ')}: only .csv, .xlsx and .xlsm files are supported.`)
    setError(problems.length ? problems.join(' ') : null)
    // Files are keyed by name (the server names tables after them): a repeated name is skipped, with a notice.
    const names = new Set(files.map((f) => f.name))
    const added = []
    const duplicates = []
    accepted.forEach((f) => {
      if (names.has(f.name)) duplicates.push(f.name)
      else {
        names.add(f.name)
        added.push(f)
      }
    })
    setNotice(duplicates.length ? `Already added, skipped: ${[...new Set(duplicates)].join(', ')}. Rename a file to upload both.` : null)
    setFiles((current) => [...current, ...added])
  }

  const openPicker = () => {
    if (!busy) inputRef.current?.click()
  }

  const handleDrag = (e) => {
    e.preventDefault() // also while busy: a dropped file must not make the browser leave the page
    e.stopPropagation()
    setDragActive(!busy && (e.type === 'dragenter' || e.type === 'dragover'))
  }

  const handleDrop = (e) => {
    handleDrag(e)
    setDragActive(false)
    if (!busy) addFiles(e.dataTransfer.files)
  }

  const totalMb = files.reduce((sum, f) => sum + f.size, 0) / (1024 * 1024)

  const handleSubmit = async () => {
    if (!files.length || submitting.current) return
    if (totalMb > MAX_MB) {
      setError(`The files add up to ${totalMb.toFixed(1)} MB. The limit is ${MAX_MB} MB per upload.`)
      return
    }
    setError(null)
    setStage(0)
    submitting.current = true
    preloadDatasetPage()
    try {
      const dataset = await uploadDataset(files)
      navigate(`/d/${dataset.id}`)
    } catch (err) {
      setError(err.message)
      setStage(null)
    } finally {
      submitting.current = false
    }
  }

  return (
    <div>

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800">
          <FiAlertCircle className="mt-0.5 h-[18px] w-[18px] flex-shrink-0" aria-hidden="true" />
          <p className="text-sm">{error}</p>
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-800">
          <FiInfo className="mt-0.5 h-[18px] w-[18px] flex-shrink-0" aria-hidden="true" />
          <p className="text-sm">{notice}</p>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        accept={ACCEPTED.join(',')}
        multiple
        onChange={(e) => {
          addFiles(e.target.files)
          e.target.value = ''
        }}
        disabled={busy}
      />
      <div
        role="button"
        tabIndex={busy ? -1 : 0}
        aria-disabled={busy || undefined}
        aria-label="Choose CSV or Excel files to upload, or drop them here"
        aria-describedby="upload-hint"
        className={`rounded-2xl border-2 border-dashed px-4 py-10 text-center sm:px-6 sm:py-14 cursor-pointer transition-all duration-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-200 ${
          dragActive ? 'border-brand bg-brand-soft scale-[1.01]' : 'border-gray-300 bg-canvas/60 hover:border-brand hover:bg-brand-soft/60'
        } ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
        onDragEnter={handleDrag}
        onDragOver={handleDrag}
        onDragLeave={handleDrag}
        onDrop={handleDrop}
        onClick={openPicker}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            openPicker()
          }
        }}
      >
        <div className="flex flex-col items-center justify-center">
          <span className={`flex h-16 w-16 items-center justify-center rounded-2xl transition-colors ${dragActive ? 'bg-brand text-white' : 'bg-white text-brand shadow-card border border-line'}`}>
            <FiUploadCloud className="w-8 h-8" strokeWidth={1.5} aria-hidden="true" />
          </span>
          <p className="mt-5 text-[17px] font-semibold text-text">Drag and drop files here</p>
          <p className="mt-1 text-sm text-mute">or <span className="font-semibold text-brand underline underline-offset-2">click to browse</span></p>
          <p id="upload-hint" className="mt-4 max-w-md text-[13px] leading-relaxed text-mute">
            CSV or Excel. Several files or a workbook with several sheets are fine: related sheets are linked automatically.
          </p>
          <p className="mt-4 flex items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-wide" aria-hidden="true">
            {['CSV', 'XLSX', 'XLSM'].map((t) => (
              <span key={t} className="rounded-md border border-line-2 bg-white px-2 py-1 text-gray-600">{t}</span>
            ))}
            <span className="text-gray-400">· up to {MAX_MB} MB</span>
          </p>
        </div>
      </div>

      {files.length > 0 && (
        <div className="mt-6 rounded-2xl border border-line-2 bg-white p-4 animate-rise motion-reduce:animate-none">
          <div className="mb-1 flex items-center justify-between gap-3 px-1">
            <p className="text-[13px] font-semibold text-text">
              {files.length} file{files.length > 1 ? 's' : ''} ready
              <span className={`ml-2 font-normal tabular-nums ${totalMb > MAX_MB ? 'text-red-600' : 'text-gray-500'}`}>
                {size(files.reduce((n, f) => n + f.size, 0))} of {MAX_MB} MB
              </span>
            </p>
            {!busy && (
              <button type="button" onClick={() => setFiles([])} className="text-[12px] font-semibold text-gray-500 hover:text-red-600">
                Clear all
              </button>
            )}
          </div>
          <ul className="divide-y divide-line">
            {files.map((file) => {
              const ext = extension(file.name)
              return (
                <li key={file.name} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center">
                    <span className={`mr-3 flex h-9 w-11 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold uppercase tracking-wide ${BADGE[ext] || 'bg-brand-soft text-brand'}`}>
                      {ext.slice(1)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-text">{file.name}</p>
                      <p className="text-xs tabular-nums text-gray-500">{size(file.size)}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                    onClick={() => setFiles((current) => current.filter((f) => f !== file))}
                    disabled={busy}
                  >
                    <FiX className="h-5 w-5" aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>

          <button
            type="button"
            className={`w-full mt-4 btn btn-primary !h-12 flex items-center justify-center ${busy ? 'opacity-75 cursor-not-allowed' : ''}`}
            onClick={handleSubmit}
            disabled={busy}
          >
            {busy ? (
              <>
                <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                {STAGES[stage]}
              </>
            ) : (
              `Build dashboard from ${files.length} file${files.length > 1 ? 's' : ''}`
            )}
          </button>
          {busy && (
            <div role="status" className="mt-4">
              <ol className="flex items-center gap-1.5" aria-hidden="true">
                {STAGES.map((label, i) => (
                  <li key={label} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${i <= stage ? 'bg-brand' : 'bg-sunken'}`} />
                ))}
              </ol>
              <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[13px] text-gray-500">
                {stage > 0 && <FiCheck className="h-3.5 w-3.5 text-brand" aria-hidden="true" />}
                Step {stage + 1} of {STAGES.length}. This can take up to a minute, so please keep this page open.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default FileUpload
