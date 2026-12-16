import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiUploadCloud, FiFile, FiX, FiAlertCircle } from 'react-icons/fi'
import { uploadDataset } from '../../api/datasets'

const ACCEPTED = ['.csv', '.xlsx', '.xlsm']
const MAX_MB = 30
// Shown in turn while the upload request runs (the server does everything in one request).
const STAGES = ['Uploading files…', 'Reading sheets…', 'Profiling columns…', 'Finding links between sheets…', 'Building your dashboard…']

const extension = (name) => name.slice(name.lastIndexOf('.')).toLowerCase()

const FileUpload = () => {
  const [files, setFiles] = useState([])
  const [dragActive, setDragActive] = useState(false)
  const [stage, setStage] = useState(null)
  const [error, setError] = useState(null)
  const inputRef = useRef(null)
  const navigate = useNavigate()
  const busy = stage !== null

  useEffect(() => {
    if (!busy) return undefined
    const timer = setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 2500)
    return () => clearInterval(timer)
  }, [busy])

  const addFiles = (list) => {
    const incoming = Array.from(list || [])
    const rejected = incoming.filter((f) => !ACCEPTED.includes(extension(f.name)))
    const accepted = incoming.filter((f) => ACCEPTED.includes(extension(f.name)))
    setError(
      rejected.length
        ? `${rejected.map((f) => f.name).join(', ')}: only .csv, .xlsx and .xlsm files are supported.`
        : null,
    )
    setFiles((current) => {
      const names = new Set(current.map((f) => f.name))
      return [...current, ...accepted.filter((f) => !names.has(f.name))]
    })
  }

  const handleDrag = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(e.type === 'dragenter' || e.type === 'dragover')
  }

  const handleDrop = (e) => {
    handleDrag(e)
    setDragActive(false)
    addFiles(e.dataTransfer.files)
  }

  const totalMb = files.reduce((sum, f) => sum + f.size, 0) / (1024 * 1024)

  const handleSubmit = async () => {
    if (!files.length) return
    if (totalMb > MAX_MB) {
      setError(`The files add up to ${totalMb.toFixed(1)} MB. The limit is ${MAX_MB} MB per upload.`)
      return
    }
    setError(null)
    setStage(0)
    try {
      const dataset = await uploadDataset(files)
      navigate(`/d/${dataset.id}`)
    } catch (err) {
      setError(err.message)
      setStage(null)
    }
  }

  return (
    <div className="max-w-2xl mx-auto p-6">
      <h2 className="text-2xl font-bold mb-6 text-center text-gray-800">Upload your data</h2>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-md flex items-start gap-2">
          <FiAlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <p className="text-sm">{error}</p>
        </div>
      )}

      <div
        className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-colors ${
          dragActive ? 'border-primary-500 bg-primary-50' : 'border-gray-300 hover:border-primary-400'
        } ${busy ? 'opacity-50 pointer-events-none' : ''}`}
        onDragEnter={handleDrag}
        onDragOver={handleDrag}
        onDragLeave={handleDrag}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept={ACCEPTED.join(',')}
          multiple
          onChange={(e) => {
            addFiles(e.target.files)
            e.target.value = ''
          }}
          disabled={busy}
        />
        <div className="flex flex-col items-center justify-center space-y-3">
          <FiUploadCloud className="w-14 h-14 text-gray-400" />
          <p className="text-lg text-gray-600">Drag and drop files here, or click to browse</p>
          <p className="text-sm text-gray-500">
            CSV or Excel. Several files or a workbook with several sheets are fine: related sheets are linked automatically.
          </p>
        </div>
      </div>

      {files.length > 0 && (
        <div className="mt-6 bg-white p-4 rounded-lg shadow-md">
          <ul className="divide-y divide-gray-100">
            {files.map((file) => (
              <li key={file.name} className="flex items-center justify-between py-2">
                <div className="flex items-center min-w-0">
                  <FiFile className="w-5 h-5 text-primary-600 mr-3 flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium text-gray-800 truncate">{file.name}</p>
                    <p className="text-xs text-gray-500">{(file.size / 1024).toFixed(1)} KB</p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  className="text-gray-400 hover:text-red-600 p-1"
                  onClick={() => setFiles((current) => current.filter((f) => f !== file))}
                  disabled={busy}
                >
                  <FiX className="w-5 h-5" />
                </button>
              </li>
            ))}
          </ul>

          <button
            type="button"
            className={`w-full mt-4 btn btn-primary py-3 flex items-center justify-center ${busy ? 'opacity-75 cursor-not-allowed' : ''}`}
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
        </div>
      )}
    </div>
  )
}

export default FileUpload
