import type { BusyTime, Day, Lecture, MoveTarget, Slot } from "@/types";

export const DAYS: Day[] = [0, 1, 2, 3, 4, 5];

export const SLOTS: Slot[] = [
  { id: 0, start: "08:30", end: "10:00" },
  { id: 1, start: "10:00", end: "11:30" },
  { id: 2, start: "11:30", end: "13:00" },
  { id: 3, start: "13:00", end: "14:30" },
  { id: 4, start: "14:30", end: "16:00" },
  { id: 5, start: "16:00", end: "17:30" },
];

export function toggleBusy(times: BusyTime[], day: Day, slot: number): BusyTime[] {
  return times.some((t) => t.day === day && t.slot === slot)
    ? times.filter((t) => t.day !== day || t.slot !== slot)
    : [...times, { day, slot }];
}

export function colorIndex(id: string): number {
  return [...id].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0) % 6;
}

export function findClash(
  lecture: Lecture,
  target: MoveTarget,
  lectures: Lecture[],
): "roomConflict" | "doctorConflict" | "courseConflict" | null {
  const others = lectures.filter(
    (other) => other.id !== lecture.id && other.day === target.day && other.slot === target.slot,
  );
  if (others.some((other) => other.roomId === lecture.roomId)) return "roomConflict";
  if (others.some((other) => other.doctorId === lecture.doctorId)) return "doctorConflict";
  if (others.some((other) => other.courseId === lecture.courseId)) return "courseConflict";
  return null;
}