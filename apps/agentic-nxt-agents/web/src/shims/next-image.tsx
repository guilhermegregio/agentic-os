// Shim de `next/image`: <img> puro, ignorando as props de otimização do Next.
import type { ImgHTMLAttributes } from 'react'

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string | { src: string }
  fill?: boolean
  priority?: boolean
  quality?: number
  placeholder?: string
  blurDataURL?: string
  unoptimized?: boolean
}

export default function Image({ src, fill, priority: _p, quality: _q, placeholder: _ph, blurDataURL: _b, unoptimized: _u, style, ...rest }: Props) {
  const fillStyle = fill ? { position: 'absolute' as const, inset: 0, width: '100%', height: '100%' } : undefined
  return <img src={typeof src === 'string' ? src : src.src} style={{ ...fillStyle, ...style }} {...rest} />
}
