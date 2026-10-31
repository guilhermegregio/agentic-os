// `pnpm nx run agentic-nxt-agents:remote-info` — como abrir o app de outro aparelho da
// tailnet: as URLs (MagicDNS com HTTPS pelo `tailscale serve`, e o IP do Tailscale), o
// comando recomendado e um QR no terminal com a URL. Só lê o estado do Tailscale
// (`tailscale ip -4`, `tailscale status --json`); não liga nem configura nada.
//
// O QR não leva token: quem abre entra pela tela Entrar (colando o token) ou pelo QR de
// uso único da tela Acessos. Nunca na internet pública: só o `tailscale serve` (tailnet).
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadConfig, loadEnvFile, SERVER_DIR } from './config.js'

type Run = (args: string[]) => string

const tailscale: Run = (args) => execFileSync('tailscale', args, { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] })

export interface RemoteInfo {
  port: number
  ip: string | null
  /** `<máquina>.<tailnet>.ts.net` (sem o ponto final), se o MagicDNS estiver ligado. */
  dnsName: string | null
  /** URL para o QR e para o celular (HTTPS do `tailscale serve` se houver MagicDNS). */
  url: string | null
  serveCommand: string
  problems: string[]
}

/** Lê o Tailscale e monta as URLs. `run` é injetável (testes). */
export function remoteInfo(port: number, run: Run = tailscale): RemoteInfo {
  const problems: string[] = []
  let ip: string | null = null
  let dnsName: string | null = null
  try {
    ip = run(['ip', '-4']).split(/\s+/).find((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x)) ?? null
    if (!ip) problems.push('o Tailscale não tem IPv4 nesta máquina — rode `tailscale up`.')
  } catch (e) {
    problems.push(`\`tailscale ip -4\` falhou (${e instanceof Error ? e.message.split('\n')[0] : String(e)}) — o Tailscale está instalado e ligado (\`tailscale up\`)?`)
  }
  try {
    const st = JSON.parse(run(['status', '--json'])) as { Self?: { DNSName?: string }; CurrentTailnet?: { MagicDNSEnabled?: boolean } }
    const name = st.Self?.DNSName?.replace(/\.$/, '') || null
    if (name && st.CurrentTailnet?.MagicDNSEnabled !== false) dnsName = name
    else problems.push('MagicDNS desligado na tailnet: sem o nome `.ts.net` não há HTTPS do `tailscale serve` (ligue em DNS no admin do Tailscale).')
  } catch {
    if (ip) problems.push('não deu para ler `tailscale status --json` (MagicDNS desconhecido).')
  }
  return {
    port,
    ip,
    dnsName,
    url: dnsName ? `https://${dnsName}/` : null,
    serveCommand: `tailscale serve --bg --https=443 http://127.0.0.1:${port}`,
    problems,
  }
}

/** QR em texto (meio-bloco: 2 módulos por linha), com a margem de 4 módulos. */
export function qrText(matrix: boolean[][]): string {
  const n = matrix.length
  const q = 4
  const at = (y: number, x: number) => y >= 0 && y < n && x >= 0 && x < n && matrix[y][x]
  const lines: string[] = []
  for (let y = -q; y < n + q; y += 2) {
    let line = ''
    for (let x = -q; x < n + q; x++) {
      const top = at(y, x)
      const bottom = at(y + 1, x)
      // escuro = módulo; o terminal costuma ter fundo escuro, então desenhamos o claro
      line += top && bottom ? ' ' : top ? '▄' : bottom ? '▀' : '█'
    }
    lines.push(line)
  }
  return lines.join('\n')
}

export function render(info: RemoteInfo, qr: string | null): string {
  const out: string[] = []
  out.push('agentic-nxt-agents — uso pelo celular / outro computador da tailnet', '')
  out.push('1. Suba o app (num pane do herdr):  pnpm nx start agentic-nxt-agents')
  out.push(`   (web + API + previews dos cards em http://127.0.0.1:${info.port}, só loopback)`)
  out.push('2. Publique na tailnet com HTTPS (só quem está na sua tailnet enxerga; nunca a internet pública):')
  out.push(`   ${info.serveCommand}`)
  out.push('3. Crie um token para o aparelho (tela Acessos, ou pelo terminal):')
  out.push('   pnpm nx run agentic-nxt-agents:access -- create --role validador --name "Fulano · celular"')
  out.push('4. No aparelho, com o Tailscale ligado, abra a URL e entre com o token', '')
  out.push('URLs:')
  if (info.url) out.push(`   ${info.url}   ← recomendada (depois do passo 2)`)
  if (info.ip) out.push(`   http://${info.ip}:${info.port}/   ← só com NXTAG_HOST=tailscale (sem HTTPS)`)
  if (!info.url && !info.ip) out.push('   nenhuma — o Tailscale não respondeu')
  for (const p of info.problems) out.push(`   ⚠ ${p}`)
  if (qr && info.url) out.push('', `QR da URL (sem token — o acesso entra na tela Entrar ou pelo QR da tela Acessos):`, '', qr)
  return out.join('\n')
}

async function main() {
  loadEnvFile()
  const cfg = loadConfig()
  const info = remoteInfo(cfg.port)
  let qr: string | null = null
  if (info.url) {
    // o mesmo encoder do QR da tela Acessos (sem dependência)
    const mod = (await import(pathToFileURL(resolve(SERVER_DIR, '../web/src/features/access/Qr.tsx')).href)) as { qrMatrix(text: string): boolean[][] }
    qr = qrText(mod.qrMatrix(info.url))
  }
  console.log(render(info, qr))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void main()
