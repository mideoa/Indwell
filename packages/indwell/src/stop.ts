/** Why a step did not finish. */
export class Stop {
  constructor(
    readonly status:
      | 'blocked'
      | 'not_found'
      | 'ambiguous'
      | 'needs_confirmation'
      | 'invalid'
      | 'failed',
    readonly reason: string,
  ) {}
}
