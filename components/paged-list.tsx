'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

/** Number of items rendered before a "Show more" affordance. */
export const LIST_WINDOW_SIZE = 12;

/**
 * Windowed rendering for long lists: show the first `LIST_WINDOW_SIZE`
 * items, expand to all on demand. Resets to collapsed whenever the item
 * collection identity changes (e.g. a search filter changes).
 */
export function useListWindow<T>(items: readonly T[]) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    setExpanded(false);
  }, [items]);
  const visible = expanded ? [...items] : items.slice(0, LIST_WINDOW_SIZE);
  return {
    visible,
    expanded,
    setExpanded,
    total: items.length,
    hasMore: items.length > LIST_WINDOW_SIZE,
  };
}

export function ListShowMoreToggle({
  expanded,
  onToggle,
  showMoreLabel,
  showLessLabel,
}: {
  expanded: boolean;
  onToggle: () => void;
  showMoreLabel: string;
  showLessLabel: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onToggle}
      aria-expanded={expanded}
    >
      {expanded ? showLessLabel : showMoreLabel}
    </Button>
  );
}
