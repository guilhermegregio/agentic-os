import { cx } from '~/lib/format'

const lineCls = (l: string) =>
  l.startsWith('# ')
    ? 'text-accent font-bold'
    : l.startsWith('## ')
      ? 'text-primary font-bold mt-2'
      : l.startsWith('### ')
        ? 'text-foreground font-semibold mt-2'
        : /^\[[A-Z]\d+-[A-Z]\d+\]/.test(l)
          ? 'text-warn'
          : l.startsWith('- ')
            ? 'text-muted-foreground'
            : 'text-foreground/85'

export function MarkdownPane({ text }: { text: string }) {
  return (
    <pre className="h-full overflow-auto whitespace-pre-wrap p-4 font-mono text-[12px] leading-relaxed">
      {text.split('\n').map((l, i) => (
        <div key={i} className={cx('min-h-[1.2em]', lineCls(l))}>
          {l}
        </div>
      ))}
    </pre>
  )
}
