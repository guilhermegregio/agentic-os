// Shim de `next/navigation` (usado pelo bottom-nav do shared-components-app, que entra
// no grafo via barrel `@nxt/shared-components-app`): só o suficiente para não quebrar.
export const usePathname = () => window.location.pathname
export const useSearchParams = () => new URLSearchParams(window.location.search)
export const useParams = () => ({})
export const useRouter = () => ({
  push: (href: string) => window.location.assign(href),
  replace: (href: string) => window.location.replace(href),
  back: () => window.history.back(),
  forward: () => window.history.forward(),
  refresh: () => {},
  prefetch: () => {},
})
export const redirect = (href: string) => window.location.assign(href)
export const notFound = () => {
  throw new Error('notFound() fora do Next')
}
