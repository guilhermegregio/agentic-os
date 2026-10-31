// Schema zod do `ProductRules`. A T03 valida a fonte única
// (`nxt-training-agents/skills/<gerador>/rules.json`) com ele em runtime.
import { z } from 'zod'
import type { ProductRules, RuleCopy } from './types.js'

const str = z.string()
const posInt = z.number().int().positive()

export const InjuryStatusSchema = z.enum(['livre', 'adaptar', 'bloqueado'])

export const PhaseSchema = z.object({
  id: str.min(1),
  name: str.min(1),
  deload: z.boolean(),
  params: z.record(str, z.unknown()).optional(),
})

const PeriodCellSchema = z.object({ sets: str.optional(), reps: str.optional(), rir: str.optional() })

export const PeriodWeekSchema = z.object({
  week: posInt,
  phaseId: str.min(1),
  volume: str.optional(),
  byTier: z.record(str, PeriodCellSchema),
})

export const WeeksRuleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fixed'), n: posInt }),
  z.object({ kind: z.literal('range'), min: posInt, max: posInt, default: posInt, byRaceDate: z.boolean() }),
  z.object({ kind: z.literal('race') }),
])

export const ConstraintsSchema = z.object({
  weeks: WeeksRuleSchema.optional(),
  daysPerWeek: z.array(posInt).optional(),
  durations: z.array(posInt).optional(),
})

const InjuryMarkSchema = z.object({ status: InjuryStatusSchema, note: str.optional(), substitute: str.optional() })

export const RuleExerciseSchema = z.object({
  id: str.min(1),
  name: str.min(1),
  tier: str.min(1),
  type: str.optional(),
  group: str.optional(),
  factor: z.number().optional(),
  complexity: str.optional(),
  equipment: str.optional(),
  pattern: str.optional(),
  obs: str.optional(),
  injury: z.record(str, InjuryMarkSchema).optional(),
})

export const SplitSchema = z.object({
  id: str.min(1),
  freq: posInt,
  name: str,
  archetype: str.optional(),
  days: z.array(
    z.object({
      label: str,
      exercises: z.array(str),
      slots: z.array(z.object({ group: str, tier: str })).optional(),
    }),
  ),
})

const TierRuleSchema = z.object({
  tier: str.min(1),
  label: str.optional(),
  role: str.optional(),
  reps: str.optional(),
  rest: str.optional(),
  cadence: str.optional(),
})

const RunningMethodSchema = z.object({ name: str.min(1) }).catchall(z.unknown())

const RunningTemplateSchema = z.object({
  limitante: str.min(1),
  objetivo: str.min(1),
  p1: str.optional(),
  p2: str.optional(),
  p3: str.optional(),
  grids: z.record(str, z.array(str)),
  kmRange: z.record(str, str).optional(),
})

export const ProductRulesSchema: z.ZodType<ProductRules> = z
  .object({
    generatorId: str.min(1),
    product: str.min(1),
    kind: z.enum(['base', 'lesao']),
    origin: z.enum(['fonte-unica', 'script', 'skill']),
    sources: z.array(str),
    tiers: z.array(TierRuleSchema),
    exercises: z.array(RuleExerciseSchema),
    splits: z.array(SplitSchema),
    phases: z.array(PhaseSchema),
    periodization: z.array(PeriodWeekSchema),
    constraints: ConstraintsSchema,
    phaseDistribution: z.record(str, z.record(str, z.number().int().nonnegative())).optional(),
    injuryRules: z.array(z.object({ region: str, category: str, text: str })).optional(),
    running: z.object({ methods: z.array(RunningMethodSchema), templates: z.array(RunningTemplateSchema) }).optional(),
    unparsed: z.array(z.object({ file: str, line: posInt.optional(), text: str })),
  })
  .superRefine((r, ctx) => {
    // Cada semana aponta para uma fase declarada.
    const ids = new Set(r.phases.map((p) => p.id))
    r.periodization.forEach((w, i) => {
      if (!ids.has(w.phaseId)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['periodization', i, 'phaseId'], message: `fase ${w.phaseId} não declarada em phases` })
    })
    const wk = r.constraints.weeks
    if (wk?.kind === 'range' && !(wk.min <= wk.default && wk.default <= wk.max))
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['constraints', 'weeks'], message: 'default fora de min..max' })
  })

export const RuleCopySchema: z.ZodType<RuleCopy> = z.object({
  copy: z.enum(['fonte-unica', 'skill', 'script', 'lesao', 'video', 'validador', 'n8n']),
  repo: z.enum(['app', 'mastra', 'agents', 'vault-nxt']),
  path: str.min(1),
  symbol: str.optional(),
  covers: z.array(z.enum(['tiers', 'exercises', 'splits', 'periodization', 'constraints', 'injury', 'running'])),
})
