"use client";

import { memo, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { Button } from "@/components/ui/button";
import { useApp } from "@/hooks/use-app";
import { useMoveLectureMutation } from "@/hooks/use-timetable-queries";
import { DAYS, SLOTS, colorIndex, findClash } from "@/lib/schedule";
import type { ColorBy, Course, Day, Doctor, Lecture, MoveTarget, Room, Timetable } from "@/types";

interface GridProps {
  timetable: Timetable;
  courses: Course[];
  doctors: Doctor[];
  rooms: Room[];
  colorBy: ColorBy;
  editable?: boolean;
}

export const LectureCard = memo(function LectureCard({
  lecture,
  course,
  doctor,
  room,
  colorBy,
  editable,
  selected,
  onSelect,
}: {
  lecture: Lecture;
  course: Course | undefined;
  doctor: Doctor | undefined;
  room: Room | undefined;
  colorBy: ColorBy;
  editable: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useApp();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: lecture.id,
    disabled: !editable,
  });
  const slot = SLOTS.find((s) => s.id === lecture.slot);
  const title = `${course?.code || t("noCourse")} · ${course?.name || ""}\n${doctor?.name || t("noDoctor")}\n${room?.name || t("noRoom")} · ${t(`day${lecture.day}`)} · ${slot?.start || ""} - ${slot?.end || ""}`;

  return (
    <Button
      ref={setNodeRef}
      variant="ghost"
      className={`lecture-card ${selected ? "selected" : ""} ${isDragging ? "opacity-50" : ""}`}
      data-color={colorIndex(colorBy === "doctor" ? lecture.doctorId : lecture.courseId)}
      title={title}
      aria-label={title}
      {...attributes}
      {...listeners}
      onClick={(e) => {
        e.stopPropagation();
        if (editable) onSelect();
      }}
      style={
        transform
          ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 20 }
          : undefined
      }
    >
      <span className="lecture-content">
        <strong>
          <bdi>{course?.code || t("noCourse")}</bdi>
        </strong>
        <span>{room?.name || t("noRoom")}</span>
        <small>{doctor?.name || t("noDoctor")}</small>
      </span>
    </Button>
  );
});

function GridCell({
  day,
  slot,
  lectures,
  grid,
  selected,
  onSelect,
  onMove,
  dragId,
}: {
  day: Day;
  slot: number;
  lectures: Lecture[];
  grid: GridProps;
  selected: Lecture | null;
  onSelect: (lecture: Lecture) => void;
  onMove: (lecture: Lecture, target: MoveTarget) => void;
  dragId: string | null;
}) {
  const { t } = useApp();
  const { setNodeRef, isOver } = useDroppable({
    id: `${day}:${slot}`,
    data: { day, slot },
    disabled: !grid.editable,
  });
  const active = selected || grid.timetable.lectures.find((l) => l.id === dragId) || null;
  const clash = active ? findClash(active, { day, slot }, grid.timetable.lectures) : null;

  return (
    <td
      ref={setNodeRef}
      className={`slot-cell ${isOver ? (clash ? "is-clash" : "is-over") : ""}`}
      title={isOver ? t(clash || "allowed") : undefined}
    >
      {selected && (
        <Button
          variant="ghost"
          className="move-target"
          aria-label={`${t(`day${day}`)} ${SLOTS.find((s) => s.id === slot)?.start || ""} ${t(clash ? "clash" : "allowed")}`}
          title={t(clash || "allowed")}
          onClick={() => onMove(selected, { day, slot })}
        />
      )}
      {lectures.map((lecture) => (
        <LectureCard
          key={lecture.id}
          lecture={lecture}
          course={grid.courses.find((c) => c.id === lecture.courseId)}
          doctor={grid.doctors.find((d) => d.id === lecture.doctorId)}
          room={grid.rooms.find((r) => r.id === lecture.roomId)}
          colorBy={grid.colorBy}
          editable={!!grid.editable}
          selected={selected?.id === lecture.id}
          onSelect={() => onSelect(lecture)}
        />
      ))}
    </td>
  );
}

export const TimetableGrid = memo(function TimetableGrid(props: GridProps) {
  const { t } = useApp();
  const [selected, setSelected] = useState<Lecture | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  const move = useMoveLectureMutation(() => setSelected(null));

  const onMove = (lecture: Lecture, target: MoveTarget) => {
    if (!move.isPending) move.mutate({ lecture, target });
  };

  const onDragEnd = (event: DragEndEvent) => {
    setDragId(null);
    if (!event.over) return;
    const [dayText, slotText] = String(event.over.id).split(":");
    const day = DAYS.find((d) => d === Number(dayText));
    const slot = SLOTS.find((s) => s.id === Number(slotText));
    const lecture = props.timetable.lectures.find((l) => l.id === String(event.active.id));
    if (day !== undefined && slot && lecture) onMove(lecture, { day, slot: slot.id });
  };

  return (
    <DndContext
      sensors={sensors}
      onDragStart={(event) => setDragId(String(event.active.id))}
      onDragCancel={() => setDragId(null)}
      onDragEnd={onDragEnd}
      accessibility={{
        announcements: {
          onDragStart: () => t("moveSelected"),
          onDragOver: ({ over }) => {
            const targetDay = DAYS.find((day) => day === Number(String(over?.id).split(":")[0]));
            const targetSlot = Number(String(over?.id).split(":")[1]);
            const lecture = props.timetable.lectures.find((l) => l.id === dragId);
            return targetDay !== undefined && lecture
              ? t(
                  findClash(
                    lecture,
                    { day: targetDay, slot: targetSlot },
                    props.timetable.lectures,
                  ) || "allowed",
                )
              : t("moveSelected");
          },
          onDragEnd: () => t("scheduleChanged"),
          onDragCancel: () => t("cancel"),
        },
        screenReaderInstructions: { draggable: t("moveSelected") },
      }}
    >
      <div className="grid-scroll">
        <table className="timetable-grid" aria-label={t("timetable")}>
          <thead>
            <tr>
              <th className="day-cell">
                <span className="sr-only">{t("day")}</span>
              </th>
              {SLOTS.map((slot) => (
                <th key={slot.id} scope="col">
                  <bdi>
                    {slot.start} - {slot.end}
                  </bdi>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day) => (
              <tr key={day}>
                <th scope="row" className="day-cell">
                  {t(`day${day}`)}
                </th>
                {SLOTS.map((slot) => (
                  <GridCell
                    key={slot.id}
                    day={day}
                    slot={slot.id}
                    lectures={props.timetable.lectures.filter(
                      (l) => l.day === day && l.slot === slot.id,
                    )}
                    grid={props}
                    selected={selected}
                    onSelect={(l) => setSelected(selected?.id === l.id ? null : l)}
                    onMove={onMove}
                    dragId={dragId}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {props.timetable.lectures.length === 0 && (
          <div className="grid-empty">{t("noLectures")}</div>
        )}
      </div>
    </DndContext>
  );
});