/** Erro de entrada do acesso (mensagem em pt-BR, pronta para a tela). */
export class AccessError extends Error {
  constructor(
    readonly code: 'invalid_input' | 'unknown_role' | 'unknown_capability' | 'role_only' | 'empty_grant',
    message: string,
  ) {
    super(message)
    this.name = 'AccessError'
  }
}

/** Papel: `'*'` (todas), lista explícita ou "todas menos". */
export type RoleSpec<C extends string> = '*' | readonly C[] | { readonly except: readonly C[] }

export interface CapabilitiesDef<C extends string, R extends string> {
  /** Todas as capacidades do app. */
  caps: readonly C[]
  /** Papel → capacidades. */
  roles: { readonly [K in R]: RoleSpec<C> }
  /** O que cada capacidade deixa fazer, para "Seu acesso não permite <isto>." */
  describe?: { readonly [K in C]?: string }
  /** Capacidades que todo avulso recebe (ex.: a de só ver). */
  baseline?: readonly C[]
  /** Capacidades que só vêm por papel: um avulso nunca recebe. */
  roleOnly?: readonly C[]
}

export interface Capabilities<C extends string, R extends string> {
  readonly caps: readonly C[]
  readonly roles: readonly R[]
  readonly baseline: readonly C[]
  readonly roleOnly: readonly C[]
  isCap(x: unknown): x is C
  isRole(x: unknown): x is R
  /** Capacidades do papel (papel desconhecido → nenhuma). */
  capsOf(role: string): C[]
  /** Capacidades efetivas de um acesso: as do papel, se houver; senão as avulsas conhecidas. */
  grantOf(grant: { role?: string; capabilities?: readonly string[] }): C[]
  /** Valida um pedido de criação e resolve papel → capacidades. Lança `AccessError`. */
  resolveGrant(input: { role?: string; capabilities?: readonly string[] }): { role?: R; capabilities: C[] }
  can(granted: readonly string[], cap: C): boolean
  /** O que a capacidade deixa fazer (default: `usar "<cap>"`). */
  describe(cap: C): string
  /** "Seu acesso não permite <o que a capacidade deixa fazer>." */
  deniedMessage(cap: C): string
  /** Só para tipos: `typeof x.$cap` / `typeof x.$role`. Sempre `undefined` em runtime. */
  readonly $cap: C
  readonly $role: R
}

/**
 * Define as capacidades e os papéis do app. O pacote não conhece nenhuma capacidade:
 * o app injeta a lista. Os tipos saem dos literais (`as const` não é preciso).
 */
export function defineCapabilities<const C extends string, const R extends string>(def: CapabilitiesDef<C, R>): Capabilities<C, R> {
  const caps = [...new Set(def.caps)] as C[]
  const known = new Set<string>(caps)
  const isCap = (x: unknown): x is C => typeof x === 'string' && known.has(x)
  const assertKnown = (list: readonly string[], where: string) => {
    for (const c of list) if (!known.has(c)) throw new Error(`defineCapabilities: capacidade desconhecida "${c}" em ${where}`)
  }
  const roleCaps = new Map<string, C[]>()
  for (const [role, spec] of Object.entries(def.roles) as [R, RoleSpec<C>][]) {
    if (spec === '*') roleCaps.set(role, [...caps])
    else if (Array.isArray(spec)) {
      assertKnown(spec, `roles.${role}`)
      roleCaps.set(role, caps.filter((c) => spec.includes(c)))
    } else {
      const except = (spec as { except: readonly C[] }).except
      assertKnown(except, `roles.${role}.except`)
      roleCaps.set(role, caps.filter((c) => !except.includes(c)))
    }
  }
  const baseline = [...(def.baseline ?? [])]
  const roleOnly = [...(def.roleOnly ?? [])]
  assertKnown(baseline, 'baseline')
  assertKnown(roleOnly, 'roleOnly')
  const roles = [...roleCaps.keys()] as R[]
  const isRole = (x: unknown): x is R => typeof x === 'string' && roleCaps.has(x)
  const capsOf = (role: string): C[] => [...(roleCaps.get(role) ?? [])]
  const describe = (cap: C) => def.describe?.[cap] ?? `usar "${cap}"`
  const rolesWith = (cap: C) => roles.filter((r) => roleCaps.get(r)!.includes(cap))

  return {
    caps,
    roles,
    baseline,
    roleOnly,
    isCap,
    isRole,
    capsOf,
    grantOf: (g) => (g.role !== undefined ? capsOf(g.role) : caps.filter((c) => g.capabilities?.includes(c))),
    resolveGrant(input) {
      if (input.role !== undefined && input.role !== '') {
        if (!isRole(input.role)) throw new AccessError('unknown_role', `Papel desconhecido: "${input.role}".`)
        return { role: input.role, capabilities: capsOf(input.role) }
      }
      const asked = input.capabilities ?? []
      for (const c of asked) if (!isCap(c)) throw new AccessError('unknown_capability', `Capacidade desconhecida: "${c}".`)
      for (const c of asked as C[])
        if (roleOnly.includes(c)) {
          const via = rolesWith(c)
          throw new AccessError('role_only', `"${c}" só ${via.length ? `no papel ${via.join(' ou ')}` : 'por papel'}; um acesso avulso não pode ter essa capacidade.`)
        }
      if (!asked.some((c) => !baseline.includes(c as C)))
        throw new AccessError('empty_grant', baseline.length ? `Escolha pelo menos uma capacidade além de ${baseline.map((b) => `"${b}"`).join(', ')}.` : 'Escolha pelo menos uma capacidade.')
      const set = new Set<string>([...baseline, ...asked])
      return { capabilities: caps.filter((c) => set.has(c)) }
    },
    can: (granted, cap) => granted.includes(cap),
    describe,
    deniedMessage: (cap) => `Seu acesso não permite ${describe(cap)}.`,
    $cap: undefined as unknown as C,
    $role: undefined as unknown as R,
  }
}
