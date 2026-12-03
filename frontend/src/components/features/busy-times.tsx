"use client";

import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useApp } from "@/hooks/use-app";
import { DAYS, SLOTS, toggleBusy } from "@/lib/schedule";
import type { BusyTime, Preferences } from "@/types";

export function BusyTimes() {
  const { t, busyTimes, setBusyTimes } = useApp();
  return (
    <>
      <div className="timetable-toolbar">
        <p className="text-muted-foreground">
          {t("busyCount")}: {busyTimes.length}
        </p>
        <Button
          variant="outline"
          disabled={!busyTimes.length}
          onClick={() => {
            setBusyTimes([]);
            toast.success(t("busySaved"));
          }}
        >
          <X />
          {t("clearBusy")}
        </Button>
      </div>
      <div className="grid-scroll">
        <table className="timetable-grid busy-grid">
          <thead>
            <tr>
              <th className="day-cell">
                <span className="sr-only">{t("day")}</span>
              </th>
              {SLOTS.map((slot) => (
                <th key={slot.id}>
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
                {SLOTS.map((slot) => {
                  const active = busyTimes.some(
                    (time: BusyTime) => time.day === day && time.slot === slot.id,
                  );
                  return (
                    <td key={slot.id} className="slot-cell">
                      <Button
                        variant="ghost"
                        className="busy-slot"
                        data-active={active}
                        aria-pressed={active}
                        aria-label={`${t(`day${day}`)} ${slot.start} ${t(active ? "busy" : "available")}`}
                        onClick={() => {
                          setBusyTimes(toggleBusy(busyTimes, day, slot.id));
                          toast.success(t("busySaved"));
                        }}
                      >
                        {active ? <Check size={18} /> : null}
                      </Button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function PreferencesPanel() {
  const { t, preferences, setPreferences } = useApp();
  const fields: (keyof Preferences)[] = ["fewerDays", "noGaps", "noEarlyLectures"];
  return (
    <section className="data-surface preference-list">
      {fields.map((field) => (
        <div className="preference-row" key={field}>
          <div>
            <h3>{t(field)}</h3>
            <p>{t(`${field}Body`)}</p>
          </div>
          <Button
            variant="ghost"
            className="switch"
            data-active={preferences[field]}
            role="switch"
            aria-checked={preferences[field]}
            aria-label={t(field)}
            onClick={() => {
              setPreferences({ ...preferences, [field]: !preferences[field] });
              toast.success(t("preferencesSaved"));
            }}
          >
            <span aria-hidden="true">{preferences[field] ? <Check /> : null}</span>
          </Button>
        </div>
      ))}
    </section>
  );
}