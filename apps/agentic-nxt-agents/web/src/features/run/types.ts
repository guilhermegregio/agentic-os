export type Expectation = { text: string; passed: boolean; evidence: string }

export type RunValidation = {
  runId: string
  grader: string
  passRate: number
  expectations: Expectation[]
  ranAt: string
}
