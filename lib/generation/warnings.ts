/**
 * Grouping for mapper warnings shown in the generator's input preview.
 *
 * The mapper emits one warning per affected row (e.g. every date-only
 * unavailability block), which can flood the preview with identical
 * lines. Identical warnings — same code; the display text is derived
 * from the code alone — collapse into one line with a count, in
 * first-seen order.
 */

export interface GroupedWarning<W> {
  /** The first warning of this group (displayed text comes from it). */
  warning: W;
  /** How many identical warnings were collapsed into this line. */
  count: number;
  /** All warnings in the group, in input order. */
  warnings: readonly W[];
}

export function groupMapperWarnings<W extends { code: string }>(
  warnings: readonly W[],
): Array<GroupedWarning<W>> {
  const groups = new Map<string, GroupedWarning<W>>();
  const order: Array<GroupedWarning<W>> = [];
  for (const warning of warnings) {
    const existing = groups.get(warning.code);
    if (existing) {
      // Mutate only our own accumulator copy, never the caller's objects.
      (existing.warnings as W[]).push(warning);
      existing.count += 1;
    } else {
      const group: GroupedWarning<W> = { warning, count: 1, warnings: [warning] };
      groups.set(warning.code, group);
      order.push(group);
    }
  }
  return order;
}
