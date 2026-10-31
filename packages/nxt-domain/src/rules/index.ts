// Regras dos geradores NXT: modelo normalizado, schema zod, extratores (script e
// skill) e mapa de cópias.
export type {
  Constraints,
  InjuryMark,
  InjuryRule,
  InjuryStatus,
  PeriodCell,
  PeriodWeek,
  Phase,
  ProductRules,
  RuleCopy,
  RuleExercise,
  RuleSection,
  RulesOrigin,
  RunningMethod,
  RunningTemplate,
  Split,
  SplitDay,
  Tier,
  TierRule,
  Unparsed,
  WeeksRule,
} from './types.js'
export {
  ConstraintsSchema,
  InjuryStatusSchema,
  PeriodWeekSchema,
  PhaseSchema,
  ProductRulesSchema,
  RuleCopySchema,
  RuleExerciseSchema,
  SplitSchema,
  WeeksRuleSchema,
} from './schema.js'
export { GENERATORS, generator, pairOf, type GeneratorSpec } from './generators.js'
export { rulesFromScript } from './from-script.js'
export { readSkillFiles, rulesFromSkill, skillRules, type SkillFiles } from './from-skill.js'
export { copiesOf } from './copies.js'
