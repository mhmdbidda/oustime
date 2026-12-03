"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { DoorOpen, FlaskConical } from "lucide-react";
import { EmptyState, Resource } from "@/components/ui/state-views";
import { useApp } from "@/hooks/use-app";
import { freeRoomsQuery } from "@/hooks/use-timetable-queries";
import { DAYS, SLOTS } from "@/lib/schedule";
import type { Day } from "@/types";

export function RoomsPage({
  day,
  slot,
  onDay,
  onSlot,
}: {
  day: Day;
  slot: number;
  onDay: (day: Day) => void;
  onSlot: (slot: number) => void;
}) {
  const { t } = useApp();
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{t("freeTitle")}</h1>
          <p>{t("freeSubtitle")}</p>
        </div>
      </div>
      <div className="filter-band">
        <label>
          <span>{t("day")}</span>
          <select
            value={day}
            onChange={(e) => {
              const next = DAYS.find((d) => d === Number(e.target.value));
              if (next !== undefined) onDay(next);
            }}
          >
            {DAYS.map((d) => (
              <option value={d} key={d}>
                {t(`day${d}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t("time")}</span>
          <select dir="ltr" value={slot} onChange={(e) => onSlot(Number(e.target.value))}>
            {SLOTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.start} - {s.end}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Resource key={`${day}-${slot}`}>
        <RoomResults day={day} slot={slot} onChange={() => onSlot((slot + 1) % 6)} />
      </Resource>
    </>
  );
}

function RoomResults({ day, slot, onChange }: { day: Day; slot: number; onChange: () => void }) {
  const { data: rooms } = useSuspenseQuery(freeRoomsQuery(day, slot));
  const { t } = useApp();
  if (!rooms.length) {
    return (
      <EmptyState
        title={t("noFreeRooms")}
        description={t("tryAnotherSlot")}
        action={t("changeTime")}
        onAction={onChange}
      />
    );
  }
  return (
    <div className="room-list">
      {rooms.map((room) => (
        <article className="room-card" key={room.id}>
          {room.type === "lab" ? <FlaskConical /> : <DoorOpen />}
          <div>
            <h3>{room.name}</h3>
            <p>
              {t(room.type)} · {t("capacity")}: {room.capacity}
            </p>
            {room.building && <p>{room.building}</p>}
            <span className="status-chip">{t("available")}</span>
          </div>
        </article>
      ))}
    </div>
  );
}