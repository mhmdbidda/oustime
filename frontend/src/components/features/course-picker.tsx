"use client";

import { useMemo } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/state-views";
import { useApp } from "@/hooks/use-app";
import { coursesQuery } from "@/hooks/use-timetable-queries";

export function CoursePicker({ search, clear }: { search: string; clear: () => void }) {
  const { data: courses } = useSuspenseQuery(coursesQuery);
  const { t, selected, setSelected } = useApp();
  const router = useRouter();

  const filtered = useMemo(
    () => courses.filter((c) => `${c.name} ${c.code}`.toLowerCase().includes(search.toLowerCase())),
    [courses, search],
  );

  if (!filtered.length) {
    return (
      <EmptyState
        title={t(search ? "noResults" : "noCourses")}
        description={t("emptyDescription")}
        action={t(search ? "clearSearch" : "refresh")}
        onAction={search ? clear : () => location.reload()}
      />
    );
  }

  const toggle = (id: string) => {
    setSelected(selected.includes(id) ? selected.filter((i) => i !== id) : [...selected, id]);
    toast.success(t("selectionSaved"));
  };

  const totalCredits = courses
    .filter((c) => selected.includes(c.id))
    .reduce((sum, c) => sum + c.credits, 0);

  return (
    <>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>
                <span className="sr-only">{t("selectedCourses")}</span>
              </th>
              <th>{t("code")}</th>
              <th>{t("name")}</th>
              <th>{t("credits")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((course) => (
              <tr key={course.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={selected.includes(course.id)}
                    onChange={() => toggle(course.id)}
                    aria-label={`${t("course")} ${course.name}`}
                  />
                </td>
                <td>
                  <strong>{course.code}</strong>
                </td>
                <td>{course.name}</td>
                <td>{course.credits}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-footer">
        <span>
          {t("selectedCourses")}: <strong>{selected.length}</strong>
        </span>
        <span>
          {t("credits")}: <strong>{totalCredits}</strong>
        </span>
        <Button
          className="ms-auto"
          disabled={!selected.length}
          onClick={() => router.push("/timetable")}
        >
          <CalendarDays />
          {t("timetable")}
        </Button>
      </div>
    </>
  );
}