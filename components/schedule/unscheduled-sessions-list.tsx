'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { AdvisorPanel } from '@/components/ai/advisor-panel';
import { ListShowMoreToggle, useListWindow } from '@/components/paged-list';
import { ScheduleExplainButton } from '@/components/schedule/explain-panel';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';

export interface UnscheduledListItem {
  sessionId: string;
  label: string;
  reasons: string[];
}

const SEARCH_THRESHOLD = 20;

/**
 * Unscheduled sessions on the schedule view: windowed to the first 12
 * items with Show more/less, plus a search box for long lists. The UL is
 * paint-contained so its (still internally scrollable) overflow can never
 * propagate to the document height.
 */
export function UnscheduledSessionsList({
  items,
  reasonLabels,
  scheduleId,
  canEdit,
}: {
  items: UnscheduledListItem[];
  reasonLabels: Record<string, string>;
  scheduleId: string;
  canEdit: boolean;
}) {
  const t = useTranslations('Schedules');
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter((item) => item.label.toLowerCase().includes(normalized));
  }, [items, query]);
  const { visible, expanded, setExpanded, total, hasMore } = useListWindow(filtered);

  return (
    <div className="space-y-2">
      {items.length > SEARCH_THRESHOLD ? (
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t('unscheduledSearchPlaceholder')}
            placeholder={t('unscheduledSearchPlaceholder')}
            className="ps-9"
          />
        </div>
      ) : null}
      {filtered.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">{t('unscheduledNoResults')}</p>
      ) : (
        <ul className="max-h-72 divide-y overflow-auto contain-paint">
          {visible.map((entry) => (
            <li key={entry.sessionId} className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
              <span className="flex items-start justify-between gap-2">
                <span className="text-sm font-medium" dir="auto">
                  {entry.label}
                </span>
                <ScheduleExplainButton
                  scheduleId={scheduleId}
                  sessionId={entry.sessionId}
                  sessionLabel={entry.label}
                />
              </span>
              <span className="flex flex-wrap gap-1">
                {entry.reasons.map((reason) => (
                  <Badge key={reason} variant="destructive">
                    {reasonLabels[reason] ?? reason}
                  </Badge>
                ))}
              </span>
              <AdvisorPanel
                scheduleId={scheduleId}
                sessionId={entry.sessionId}
                sessionLabel={entry.label}
                canEdit={canEdit}
              />
            </li>
          ))}
        </ul>
      )}
      {hasMore ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {t('unscheduledShowing', { shown: visible.length, total })}
          </span>
          <ListShowMoreToggle
            expanded={expanded}
            onToggle={() => setExpanded((value) => !value)}
            showMoreLabel={t('showMore')}
            showLessLabel={t('showLess')}
          />
        </div>
      ) : null}
    </div>
  );
}
