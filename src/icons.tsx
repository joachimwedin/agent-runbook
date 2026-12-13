const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 } as const

export const HumanIcon = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <circle cx="8" cy="5" r="3" />
    <path d="M2 15c0-3.3 2.7-5 6-5s6 1.7 6 5z" />
  </svg>
)

export const AgentIcon = () => (
  <svg viewBox="0 0 16 16" {...line} aria-hidden="true">
    <rect x="2.5" y="5" width="11" height="8.5" rx="2.2" />
    <path d="M8 5V2.8" strokeLinecap="round" />
    <circle cx="8" cy="2.2" r="1" fill="currentColor" stroke="none" />
    <circle cx="5.8" cy="9.2" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="10.2" cy="9.2" r="1.1" fill="currentColor" stroke="none" />
  </svg>
)

export const RunbookIcon = () => (
  <svg viewBox="0 0 16 16" {...line} strokeLinecap="round" aria-hidden="true">
    <rect x="3" y="2.5" width="10" height="11" rx="2" />
    <path d="M6 6h4M6 8.5h4M6 11h2" />
  </svg>
)

export const FolderIcon = () => (
  <svg viewBox="0 0 16 16" {...line} strokeLinejoin="round" aria-hidden="true">
    <path d="M1.8 4.2c0-.8.6-1.4 1.4-1.4h3l1.5 1.6h5.1c.8 0 1.4.6 1.4 1.4v6.1c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4z" />
  </svg>
)

export const SearchIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="7" cy="7" r="4.5" />
    <path d="m10.5 10.5 3 3" />
  </svg>
)

export const ChevronIcon = () => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M6 3.5 10.5 8 6 12.5" />
  </svg>
)

export const CopyIcon = () => (
  <svg className="i" viewBox="0 0 16 16" {...line} strokeLinejoin="round" aria-hidden="true">
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" />
    <path d="M10.5 3.2V3a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.3" />
  </svg>
)

export const CheckIcon = () => (
  <svg
    className="k"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 8.5 6.5 12 13 4.5" />
  </svg>
)
