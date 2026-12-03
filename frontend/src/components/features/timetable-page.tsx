"use client";

import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  Printer,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState, Resource } from "@/components/ui/state-views";
import { useApp } from "@/hooks/use-app";
import {
  coursesQuery,
  doctorsQuery,
  roomsQuery,
  timetableQuery,
  useExportTimetableMutation,
  useGenerateTimetableMutation,
} from "@/hooks/use-timetable-queries";
import { deliverFile } from "@/lib/download";
import type { ColorBy, Timetable, TimetableView } from "@/types";
import { TimetableGrid } from "./timetable-grid";

const EMPTY_TIMETABLE: Timetable = { id: "", name: "", lectures: [] };

export function ExportControl() {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);
  const mutation = useExportTimetableMutation((ready) => {
    setFile(ready);
    setOpen(false);
  });

  return (
    <div className="export-menu">
      {file ? (
        <Button
          variant="outline"
          onClick={() => {
            void deliverFile(file.blob, file.name);
            setFile(null);
          }}
        >
          <Download />
          {t("download")}
        </Button>
      ) : (
        <Button
          variant="outline"
          disabled={mutation.isPending}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <Download />}
          {t("export")}
          <ChevronDown />
        </Button>
      )}
      {open && (
        <div className="export-popover">
          <Button
            variant="ghost"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate("excel")}
          >
            <FileSpreadsheet />
            {t("excel")}
          </Button>
          <Button
            variant="ghost"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate("pdf")}
          >
            <FileText />
            {t("pdf")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function TimetablePage() {
  const router = useRouter();
  const { t, role, selected, personal, setPersonal } = useApp();
  const [colorBy, setColorBy] = useState<ColorBy>("doctor");
  const [view, setView] = useState<TimetableView>("master");
  const [options, setOptions] = useState<Timetable[] | null>(null);
  const generation = useGenerateTimetableMutation(setOptions);

  const generate = (optimize = false) => {
    if (role === "student" && !selected.length) {
      toast.error(t("selectCoursesFirst"));
      return;
    }
    generation.mutate(optimize);
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{t(view === "master" ? "masterTitle" : "personal")}</h1>
          <p>{t("masterSubtitle")}</p>
        </div>
        <div className="timetable-controls">
          <span>{t("colorBy")}</span>
          <div className="segmented">
            {(["doctor", "course"] as const).map((color) => (
              <Button
                key={color}
                variant="segment"
                data-active={color === colorBy}
                aria-pressed={color === colorBy}
                onClick={() => setColorBy(color)}
              >
                {t(color)}
              </Button>
            ))}
          </div>
        </div>
      </div>
      <div className="timetable-toolbar">
        <div className="page-actions">
          {role === "student" && personal && (
            <div className="segmented">
              {(["master", "personal"] as const).map((v) => (
                <Button
                  key={v}
                  variant="segment"
                  data-active={view === v}
                  onClick={() => setView(v)}
                >
                  {t(v)}
                </Button>
              ))}
            </div>
          )}
          <Button disabled={generation.isPending} onClick={() => generate()}>
            {generation.isPending ? <LoaderCircle className="animate-spin" /> : <CalendarDays />}
            {t("generate")}
          </Button>
          {role === "admin" && (
            <Button
              variant="outline"
              disabled={generation.isPending}
              onClick={() => generate(true)}
            >
              <Wand2 />
              {t("optimize")}
            </Button>
          )}
          <Button variant="outline" onClick={() => window.print()}>
            <Printer />
            {t("print")}
          </Button>
          {role === "admin" && <ExportControl />}
        </div>
        {role === "admin" && (
          <div className="status-legend">
            <span className="status-chip">{t("allowed")}</span>
            <span className="status-chip clash">{t("clash")}</span>
          </div>
        )}
      </div>
      <Resource
        errorExtra={
          <TimetableGrid
            timetable={EMPTY_TIMETABLE}
            courses={[]}
            doctors={[]}
            rooms={[]}
            colorBy={colorBy}
          />
        }
      >
        <LoadedTimetable colorBy={colorBy} personal={view === "personal" ? personal : null} />
      </Resource>
      {options && (
        <section className="content-band">
          <h2>{t("optionsTitle")}</h2>
          {options.length ? (
            <div className="options-list">
              {options.map((option, index) => (
                <article className="option-card" key={option.id}>
                  <h3>
                    {t("option")} {index + 1}
                  </h3>
                  <p>
                    {t("lectures")}: {option.lectures.length} · {t("day")}:{" "}
                    {new Set(option.lectures.map((l) => l.day)).size}
                  </p>
                  <Button
                    variant={personal?.id === option.id ? "default" : "outline"}
                    onClick={() => {
                      setPersonal(option);
                      setView("personal");
                      toast.success(t("optionSelected"));
                    }}
                  >
                    {personal?.id === option.id && <Check />}
                    {t("chooseOption")}
                  </Button>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              title={t("noOptions")}
              description={t("adjustPreferences")}
              action={t("preferences")}
              onAction={() =>
                router.push("/data?tab=preferences")
              }
            />
          )}
        </section>
      )}
    </>
  );
}

function LoadedTimetable({
  colorBy,
  personal,
}: {
  colorBy: ColorBy;
  personal: Timetable | null;
}) {
  const { data: timetable } = useSuspenseQuery(timetableQuery);
  const { data: courses } = useSuspenseQuery(coursesQuery);
  const { data: doctors } = useSuspenseQuery(doctorsQuery);
  const { data: rooms } = useSuspenseQuery(roomsQuery);
  const { t, role } = useApp();

  return (
    <>
      <TimetableGrid
        timetable={personal || timetable}
        courses={courses}
        doctors={doctors}
        rooms={rooms}
        colorBy={colorBy}
        editable={role === "admin" && !personal}
      />
      {!timetable.lectures.length && (
        <div className="mt-4">
          <Button variant="outline" asChild>
            <Link href="/data">{t("courses")}</Link>
          </Button>
        </div>
      )}
    </>
  );
}