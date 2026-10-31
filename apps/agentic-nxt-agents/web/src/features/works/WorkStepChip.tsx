import { Stepper } from '~/components/ui'
import { cx } from '~/lib/format'
import { WORK_STEPS } from './types'

/** Passo atual em texto + barrinhas (lista de trabalhos, cards). */
export function WorkStepChip({ step, className }: { step: number; className?: string }) {
  const label = WORK_STEPS[step - 1]
  return (
    <div className={cx('w-44', className)}>
      <div className="mb-1 flex items-center justify-between text-[13px]">
        <span className={cx('font-medium', step === 6 ? 'text-accent' : step === 7 ? 'text-ok' : 'text-foreground')}>{label}</span>
        <span className="text-muted-foreground">
          {step}/{WORK_STEPS.length}
        </span>
      </div>
      <Stepper steps={WORK_STEPS} current={step} compact />
    </div>
  )
}
