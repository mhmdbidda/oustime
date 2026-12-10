'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import {
  feasibleAlternatives,
  slotLabelFrom,
  sortedAlternatives,
  summarizeBlockedSlots,
  summarizeRoomEligibility,
  type ExplainPanelData,
} from '@/lib/schedule/explain';
import type { ConflictReasonDetail, SlotDescriptor } from '@/lib/scheduler/types';

function formatNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="space-y-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function NeighborsSection({ data }: { data: ExplainPanelData }) {
  const t = useTranslations('Explain');
  const sessionLabel = (id: string): string => data.labels.sessions[id] ?? id;
  const doctorLabel = (id: string): string => data.labels.doctors[id] ?? id;
  const groupLabel = (id: string): string => data.labels.groups[id] ?? id;
  const slotText = (slot: SlotDescriptor): string =>
    slotLabelFrom(data.dayLabels, data.periodLabels, slot);

  const reasonText = (reason: ConflictReasonDetail): string => {
    const base = t(`conflictKinds.${reason.kind}` as never);
    if (reason.kind === 'same_doctor' && reason.doctorId) {
      return `${base} · ${doctorLabel(reason.doctorId)}`;
    }
    if (reason.kind === 'same_group' && reason.groupIds) {
      return `${base} · ${reason.groupIds.map(groupLabel).join(', ')}`;
    }
    if (reason.kind === 'shared_students' && reason.studentIds) {
      return `${base} (${reason.studentIds.length})`;
    }
    if (reason.kind === 'explicit_conflict' && reason.detail) {
      return `${base} · ${reason.detail}`;
    }
    return base;
  };

  return (
    <Section title={t('sections.neighbors')} description={t('neighborsDescription')}>
      {data.conflictingNeighbors.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noNeighbors')}</p>
      ) : (
        <ul className="max-h-64 space-y-1.5 overflow-y-auto pe-1">
          {data.conflictingNeighbors.map((neighbor) => (
            <li key={neighbor.sessionId} className="rounded-lg border bg-muted/20 px-2.5 py-2">
              <p className="text-sm font-medium" dir="auto">
                {sessionLabel(neighbor.sessionId)}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-1">
                {neighbor.reasons.map((reason, index) => (
                  <Badge key={index} variant="outline" className="text-[11px] font-normal">
                    <span dir="auto">{reasonText(reason)}</span>
                  </Badge>
                ))}
                {neighbor.neighborSlot ? (
                  <span className="text-xs text-muted-foreground">
                    {t('slotAt', { slot: slotText(neighbor.neighborSlot) })}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">{t('neighborUnscheduled')}</span>
                )}
                {neighbor.overlapsChosen ? (
                  <Badge variant="destructive" className="text-[11px]">
                    {t('overlapsChosen')}
                  </Badge>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function BlockedSlotsSection({ data }: { data: ExplainPanelData }) {
  const t = useTranslations('Explain');
  const sessionLabel = (id: string): string => data.labels.sessions[id] ?? id;
  const slotText = (slot: SlotDescriptor): string =>
    slotLabelFrom(data.dayLabels, data.periodLabels, slot);
  const summary = summarizeBlockedSlots(data);

  const codeText = (code: string): string => {
    const key = `blockedReasons.${code}` as never;
    return t.has(key) ? t(key) : code;
  };

  return (
    <Section title={t('sections.blocked')} description={t('blockedDescription')}>
      {Object.keys(summary.byCode).length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {Object.entries(summary.byCode).map(([code, count]) => (
            <Badge key={code} variant="secondary" className="text-[11px] font-normal">
              {codeText(code)} ×{count}
            </Badge>
          ))}
        </div>
      ) : null}
      {data.blockedSlots.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noBlocked')}</p>
      ) : (
        <ul className="max-h-80 space-y-1.5 overflow-y-auto pe-1">
          {data.blockedSlots.map((blocked) => {
            const codes = [...new Set(blocked.reasons.map((reason) => reason.code))];
            return (
              <li
                key={blocked.slot.slotIndex}
                className="rounded-lg border bg-muted/20 px-2.5 py-2"
              >
                <p className="text-sm font-medium tabular-nums" dir="auto">
                  {slotText(blocked.slot)}
                  {blocked.blockedByNeighbors.length > 0 ? (
                    <span className="ms-2 text-xs font-normal text-muted-foreground">
                      {t('blockedByCount', { count: blocked.blockedByNeighbors.length })}
                    </span>
                  ) : null}
                </p>
                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                  {blocked.blockedByNeighbors.map((neighbor) => (
                    <li key={neighbor.sessionId} dir="auto">
                      {t('blockedBy', { session: sessionLabel(neighbor.sessionId) })}
                    </li>
                  ))}
                  {codes
                    .filter((code) => code !== 'neighbor_conflict')
                    .map((code) => (
                      <li key={code} dir="auto">
                        {codeText(code)}
                      </li>
                    ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

export function ConstraintHitsSection({ data }: { data: ExplainPanelData }) {
  const t = useTranslations('Explain');
  const hitText = (code: string, fallback: string): string => {
    const key = `hits.${code}` as never;
    return t.has(key) ? t(key) : fallback;
  };

  return (
    <Section title={t('sections.hits')} description={t('hitsDescription')}>
      {data.constraintHits.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noHits')}</p>
      ) : (
        <ul className="space-y-1.5">
          {data.constraintHits.map((hit, index) => (
            <li
              key={`${hit.code}-${index}`}
              className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/20 px-2.5 py-2 text-sm"
            >
              <span dir="auto">{hitText(hit.code, hit.kind)}</span>
              <Badge
                variant={hit.nature === 'hard' ? 'destructive' : 'secondary'}
                className="text-[11px]"
              >
                {hit.nature === 'hard' ? t('natureHard') : t('natureSoft')}
              </Badge>
              {hit.penalty !== 0 ? (
                <Badge variant="outline" className="text-[11px] tabular-nums">
                  {t('penalty', { penalty: formatNumber(hit.penalty) })}
                </Badge>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function AlternativesSection({ data }: { data: ExplainPanelData }) {
  const t = useTranslations('Explain');
  const slotText = (slot: SlotDescriptor): string =>
    slotLabelFrom(data.dayLabels, data.periodLabels, slot);
  const feasible = feasibleAlternatives(data);
  const ordered = sortedAlternatives(data);
  const chosenIndex = data.chosenSlot?.slotIndex ?? null;

  return (
    <Section title={t('sections.alternatives')} description={t('alternativesDescription')}>
      {feasible.length === 0 && ordered.length > 0 ? (
        <p className="text-sm text-muted-foreground">{t('noAlternatives')}</p>
      ) : null}
      {ordered.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noAlternatives')}</p>
      ) : (
        <ul className="max-h-64 space-y-1.5 overflow-y-auto pe-1">
          {ordered.map((alternative) => (
            <li
              key={alternative.slot.slotIndex}
              className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/20 px-2.5 py-2 text-sm"
            >
              <span className="font-medium tabular-nums" dir="auto">
                {slotText(alternative.slot)}
              </span>
              {alternative.slot.slotIndex === chosenIndex ? (
                <Badge className="text-[11px]">{t('chosen')}</Badge>
              ) : null}
              <Badge variant={alternative.feasible ? 'success' : 'outline'} className="text-[11px]">
                {alternative.feasible ? t('feasible') : t('blocked')}
              </Badge>
              <span className="ms-auto text-xs tabular-nums text-muted-foreground">
                {t('cost', { cost: formatNumber(alternative.estimatedPenalty) })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function RoomEligibilitySection({ data }: { data: ExplainPanelData }) {
  const t = useTranslations('Explain');
  const roomLabel = (id: string): string => data.labels.rooms[id] ?? id;
  const sessionLabel = (id: string): string => data.labels.sessions[id] ?? id;
  const summary = summarizeRoomEligibility(data);

  if (!data.room) {
    return (
      <Section title={t('sections.room')}>
        <p className="text-sm text-muted-foreground">{t('roomNoRooms')}</p>
      </Section>
    );
  }

  const codeText = (code: string): string => {
    const key = `roomCodes.${code}` as never;
    return t.has(key) ? t(key) : code;
  };

  return (
    <Section title={t('sections.room')}>
      <div className="space-y-2 text-sm">
        <p dir="auto">
          <span className="text-muted-foreground">{t('roomAssigned')}: </span>
          <span className="font-medium">
            {data.room.roomId ? roomLabel(data.room.roomId) : t('noRoomAssigned')}
          </span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="success">{t('roomEligible', { count: summary.eligibleCount })}</Badge>
          <Badge variant="outline">{t('roomRejected', { count: summary.rejectedCount })}</Badge>
        </div>
        {data.room.eligibleRoomIds.length > 0 ? (
          <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
            {data.room.eligibleRoomIds.map((roomId) => (
              <span
                key={roomId}
                className="rounded-full border bg-muted/40 px-2 py-0.5 text-xs"
                dir="auto"
              >
                {roomLabel(roomId)}
              </span>
            ))}
          </div>
        ) : null}
        {data.room.rejectedRooms.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('roomNoRejected')}</p>
        ) : (
          <ul className="max-h-64 space-y-1.5 overflow-y-auto pe-1">
            {data.room.rejectedRooms.map((rejected) => (
              <li key={rejected.roomId} className="rounded-lg border bg-muted/20 px-2.5 py-2">
                <p className="font-medium" dir="auto">
                  {roomLabel(rejected.roomId)}
                </p>
                <p className="mt-1 flex flex-wrap gap-1">
                  {rejected.codes.map((code) => (
                    <Badge key={code} variant="secondary" className="text-[11px] font-normal">
                      {codeText(code)}
                    </Badge>
                  ))}
                </p>
                {rejected.occupiedBySessionIds.length > 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground" dir="auto">
                    {rejected.occupiedBySessionIds
                      .map((sessionId) => t('roomOccupiedBy', { session: sessionLabel(sessionId) }))
                      .join(' · ')}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

export function ExplanationSections({
  data,
  showNeighbors = true,
}: {
  data: ExplainPanelData;
  showNeighbors?: boolean;
}) {
  const t = useTranslations('Explain');
  const tSchedules = useTranslations('Schedules');
  return (
    <div className="space-y-5">
      {data.unscheduledReasons.length > 0 ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{t('unscheduledReasonsTitle')}</h3>
          <div className="flex flex-wrap gap-1.5">
            {data.unscheduledReasons.map((reason) => {
              const key = `reasons.${reason}` as never;
              return (
                <Badge key={reason} variant="destructive">
                  {tSchedules.has(key) ? tSchedules(key) : reason}
                </Badge>
              );
            })}
          </div>
        </section>
      ) : null}
      {showNeighbors ? <NeighborsSection data={data} /> : null}
      <BlockedSlotsSection data={data} />
      <ConstraintHitsSection data={data} />
      <AlternativesSection data={data} />
      <RoomEligibilitySection data={data} />
    </div>
  );
}
