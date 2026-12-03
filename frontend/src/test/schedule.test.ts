import { describe, expect, it } from "vitest";
import { DAYS, SLOTS, colorIndex, findClash, toggleBusy } from "@/lib/schedule";
import type { Lecture } from "@/types";

describe("schedule helpers", () => {
  it("exposes 6 academic days (Saturday-Thursday) and 6 time slots", () => {
    expect(DAYS).toEqual([0, 1, 2, 3, 4, 5]);
    expect(SLOTS).toHaveLength(6);
    expect(SLOTS[0]).toEqual({ id: 0, start: "08:30", end: "10:00" });
    expect(SLOTS[5]).toEqual({ id: 5, start: "16:00", end: "17:30" });
  });

  it("toggles busy slots on and off", () => {
    const added = toggleBusy([], 1, 2);
    expect(added).toEqual([{ day: 1, slot: 2 }]);
    expect(toggleBusy(added, 1, 2)).toEqual([]);
  });

  it("maps entity IDs deterministically into 6 color buckets", () => {
    const bucket = colorIndex("dr-1");
    expect(bucket).toBeGreaterThanOrEqual(0);
    expect(bucket).toBeLessThan(6);
    expect(colorIndex("dr-1")).toBe(bucket);
  });

  it("detects room, doctor, and course conflicts accurately", () => {
    const base: Lecture = { id: "l1", courseId: "c1", doctorId: "d1", roomId: "r1", day: 0, slot: 0 };
    const roomClash: Lecture = { id: "l2", courseId: "c2", doctorId: "d2", roomId: "r1", day: 1, slot: 1 };
    const doctorClash: Lecture = { id: "l3", courseId: "c3", doctorId: "d1", roomId: "r3", day: 2, slot: 2 };
    const courseClash: Lecture = { id: "l4", courseId: "c1", doctorId: "d4", roomId: "r4", day: 3, slot: 3 };
    const all = [base, roomClash, doctorClash, courseClash];

    expect(findClash(base, { day: 1, slot: 1 }, all)).toBe("roomConflict");
    expect(findClash(base, { day: 2, slot: 2 }, all)).toBe("doctorConflict");
    expect(findClash(base, { day: 3, slot: 3 }, all)).toBe("courseConflict");
    expect(findClash(base, { day: 4, slot: 4 }, all)).toBeNull();
  });
});