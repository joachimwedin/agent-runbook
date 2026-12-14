import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { navigate } from './route.ts'

interface Props {
  to: string
  className?: string
  style?: CSSProperties
  children: ReactNode
}

// In-app link: a plain click routes without a reload; middle-click, modifier clicks and copying work as usual.
export function Link({ to, className, style, children }: Props) {
  const onClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(to)
  }
  return (
    <a href={to} className={className} style={style} onClick={onClick}>
      {children}
    </a>
  )
}
