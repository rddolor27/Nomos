// Visual word `job` is index + 1, 0 none (interfaces.md). Append only, so no id shifts.
export const JOB_ITEMS = ['builder', 'clinic', 'farmer', 'merchant', 'police', 'soldier'] as const;

export type JobItem = (typeof JOB_ITEMS)[number];

export function findJobId(item: JobItem): number {
  return JOB_ITEMS.indexOf(item) + 1;
}
