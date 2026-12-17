import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Big libraries go into their own chunks: they change less often than the app, so browsers keep
// them cached across deploys (the server sends hashed /assets/ files as immutable), and the
// Upload page loads only react, redux and the app. Charts and Markdown load with the dataset pages.
const VENDOR_CHUNKS = {
  react: ['react', 'react-dom', 'scheduler', 'react-router', 'react-router-dom', '@remix-run/router'],
  redux: ['@reduxjs/toolkit', 'react-redux', 'redux', 'redux-thunk', 'reselect', 'immer', 'use-sync-external-store'],
  charts: [
    'recharts', 'recharts-scale', 'react-smooth', 'victory-vendor', /^d3-/, 'internmap', 'decimal.js-light',
    'eventemitter3', 'lodash', 'fast-equals', 'tiny-invariant', 'clsx', 'prop-types', 'react-is',
  ],
  markdown: [
    'react-markdown', /^remark-/, /^rehype-/, /^micromark/, /^mdast-/, /^hast-/, /^unist-/, /^vfile/, /^estree-util-/,
    'unified', 'bail', 'ccount', 'comma-separated-tokens', 'decode-named-character-reference', 'devlop',
    'escape-string-regexp', 'extend', 'html-url-attributes', 'inline-style-parser', 'is-plain-obj', 'longest-streak',
    'markdown-table', 'property-information', 'space-separated-tokens', 'style-to-js', 'style-to-object',
    'trim-lines', 'trough', '@ungap/structured-clone',
  ],
}

// "…/node_modules/@scope/name/…" or "…/node_modules/name/…" -> the package name.
function packageName(id) {
  const parts = id.replace(/\\/g, '/').split('/node_modules/').pop().split('/')
  return parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]
}

function manualChunks(id) {
  // The CommonJS interop helpers are used by react and the other vendor chunks: keep them in the
  // react chunk, which every page loads (left alone, Rollup puts them in the first chunk that uses
  // them, e.g. charts, and then every page would load charts).
  if (id.includes('commonjsHelpers')) return 'react'
  if (!id.includes('node_modules')) return undefined
  const name = packageName(id)
  for (const [chunk, packages] of Object.entries(VENDOR_CHUNKS)) {
    if (packages.some((p) => (typeof p === 'string' ? p === name : p.test(name)))) return chunk
  }
  return undefined // anything else stays with the code that uses it
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: { manualChunks },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        secure: false,
      }
    }
  }
})
