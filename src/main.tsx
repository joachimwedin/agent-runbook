import '@fontsource/fira-code/400.css'
import '@fontsource/fira-code/600.css'
import '@fontsource/fira-code/700.css'
import '@fontsource/manrope/400.css'
import '@fontsource/manrope/500.css'
import '@fontsource/manrope/600.css'
import '@fontsource/manrope/700.css'
import '@fontsource/manrope/800.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './index.css'
import './links.css'
import './after-reference.css'
import { pathOfOldHash } from './route.ts'
import { RunbookStore } from './store.ts'

const oldHashPath = pathOfOldHash(location.hash)
if (oldHashPath) history.replaceState(null, '', oldHashPath)

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App store={new RunbookStore()} />
  </StrictMode>,
)
