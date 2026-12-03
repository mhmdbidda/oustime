"use client";

import { useMemo, useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Resource } from "@/components/ui/state-views";
import { useApp, type MessageKey } from "@/hooks/use-app";
import { entityQuery, useDeleteEntityMutation } from "@/hooks/use-timetable-queries";
import type { Entity, EntityKind, SortOrder } from "@/types";
import { ConfirmDialog } from "./entity-editor";

export function EntityFilter({
  kind,
  filter,
  onFilter,
}: {
  kind: EntityKind;
  filter: string;
  onFilter: (value: string) => void;
}) {
  const { data } = useSuspenseQuery(entityQuery(kind));
  const { t } = useApp();
  const values =
    kind === "rooms"
      ? ["hall", "lab"]
      : [
          ...new Set(
            data
              .map((item) =>
                kind === "courses" && "credits" in item
                  ? String(item.credits)
                  : "department" in item
                    ? item.department
                    : "",
              )
              .filter(Boolean),
          ),
        ].sort();
  return (
    <select
      className="toolbar-select"
      value={filter}
      onChange={(e) => onFilter(e.target.value)}
      aria-label={t(kind === "courses" ? "credits" : kind === "doctors" ? "department" : "type")}
    >
      <option value="all">{t("all")}</option>
      {values.map((value) => (
        <option key={value} value={value}>
          {kind === "rooms"
            ? t(value === "hall" ? "halls" : "labs")
            : kind === "courses"
              ? `${value} ${t("credits")}`
              : value}
        </option>
      ))}
    </select>
  );
}

export function DataTable({
  kind,
  search,
  sort,
  filter,
  edit,
  add,
  clear,
}: {
  kind: EntityKind;
  search: string;
  sort: SortOrder;
  filter: string;
  edit: (entity: Entity) => void;
  add: () => void;
  clear: () => void;
}) {
  const { data } = useSuspenseQuery(entityQuery(kind));
  const { t } = useApp();
  const [deleting, setDeleting] = useState<Entity | null>(null);
  const mutation = useDeleteEntityMutation(kind, () => setDeleting(null));

  const records = useMemo(
    () =>
      data
        .filter(
          (item) =>
            `${item.name} ${"code" in item ? item.code : ""} ${"department" in item ? item.department : ""}`
              .toLowerCase()
              .includes(search.toLowerCase()) &&
            (filter === "all" ||
              (kind === "rooms" && "type" in item && item.type === filter) ||
              (kind === "courses" && "credits" in item && String(item.credits) === filter) ||
              (kind === "doctors" && "department" in item && item.department === filter)),
        )
        .sort((a, b) => a.name.localeCompare(b.name) * (sort === "asc" ? 1 : -1)),
    [data, search, sort, filter, kind],
  );

  const columns: MessageKey[] =
    kind === "courses"
      ? ["code", "name", "credits"]
      : kind === "doctors"
        ? ["name", "email", "department"]
        : ["name", "type", "capacity", "building"];

  return (
    <>
      {!records.length ? (
        <EmptyState
          title={t(search || filter !== "all" ? "noResults" : "noRecords")}
          description={t("emptyDescription")}
          action={t(search ? "clearSearch" : "add")}
          onAction={search ? clear : add}
        />
      ) : (
        <>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c}>{t(c)}</th>
                  ))}
                  <th>{t("actions")}</th>
                </tr>
              </thead>
              <tbody>
                {records.map((item) => (
                  <tr key={item.id}>
                    {columns.map((col) => (
                      <td key={col}>
                        {col === "name" ? (
                          <strong>{item.name}</strong>
                        ) : col === "code" && "code" in item ? (
                          item.code
                        ) : col === "credits" && "credits" in item ? (
                          item.credits
                        ) : col === "email" && "email" in item ? (
                          item.email
                        ) : col === "department" && "department" in item ? (
                          item.department
                        ) : col === "type" && "type" in item ? (
                          t(item.type)
                        ) : col === "capacity" && "capacity" in item ? (
                          item.capacity
                        ) : col === "building" && "building" in item ? (
                          item.building
                        ) : (
                          ""
                        )}
                      </td>
                    ))}
                    <td>
                      <div className="table-actions">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`${t("edit")} ${item.name}`}
                          title={t("edit")}
                          onClick={() => edit(item)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`${t("delete")} ${item.name}`}
                          title={t("delete")}
                          onClick={() => setDeleting(item)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-footer">
            {t(kind)}: <strong>{records.length}</strong>
          </div>
        </>
      )}
      {deleting && (
        <ConfirmDialog
          pending={mutation.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() => mutation.mutate(deleting.id)}
        />
      )}
    </>
  );
}

function StatCount({ kind, type }: { kind: EntityKind; type?: "hall" | "lab" }) {
  const { data } = useSuspenseQuery(entityQuery(kind));
  return (
    <strong>
      {type ? data.filter((e) => "type" in e && e.type === type).length : data.length}
    </strong>
  );
}

export function Overview() {
  const { t } = useApp();
  const [open, setOpen] = useState(true);
  return (
    <section className="overview">
      <Button
        variant="ghost"
        className="overview-toggle"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <ChevronDown className={open ? "" : "-rotate-90"} />
        {t("overview")}
      </Button>
      {open && (
        <div className="overview-stats">
          <div className="stat-tile">
            <p>{t("courses")}</p>
            <Resource compact>
              <StatCount kind="courses" />
            </Resource>
          </div>
          <div className="stat-tile">
            <p>{t("doctors")}</p>
            <Resource compact>
              <StatCount kind="doctors" />
            </Resource>
          </div>
          <div className="stat-tile">
            <p>{t("hall")}</p>
            <Resource compact>
              <StatCount kind="rooms" type="hall" />
            </Resource>
          </div>
          <div className="stat-tile">
            <p>{t("lab")}</p>
            <Resource compact>
              <StatCount kind="rooms" type="lab" />
            </Resource>
          </div>
        </div>
      )}
    </section>
  );
}