// Shim de `next/link` para os componentes do @nxt/shared-components-app fora do Next:
// vira um <a> comum (a navegação do app NXT não existe aqui).
import { forwardRef, type AnchorHTMLAttributes, type ReactNode } from 'react'

type Href = string | { pathname?: string; query?: Record<string, string> }
type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: Href
  prefetch?: boolean
  replace?: boolean
  scroll?: boolean
  children?: ReactNode
}

const toHref = (href: Href) =>
  typeof href === 'string' ? href : `${href.pathname ?? ''}${href.query ? `?${new URLSearchParams(href.query)}` : ''}`

const Link = forwardRef<HTMLAnchorElement, Props>(function Link(
  { href, prefetch: _p, replace: _r, scroll: _s, ...rest },
  ref,
) {
  return <a ref={ref} href={toHref(href)} {...rest} />
})

export default Link
