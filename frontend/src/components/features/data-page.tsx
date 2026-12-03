"use client";

import { useState } from "react";
import { BookOpen, Building2, Clock3, Plus, Search, SlidersHorizontal, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Resource } from "@/components/ui/state-views";
import { useApp, type MessageKey } from "@/hooks/use-app";
import type { Entity, EntityKind, SortOrder } from "@/types";
import { BusyTimes, PreferencesPanel } from "./busy-times";
import { CoursePicker } from "./course-picker";
import { EntityEditor } from "./entity-editor";
import { DataTable, EntityFilter, Overview } from "./entity-table";

export function DataPage({
  tab,
  onTab,
  search,
  onSearch,
  sort,
  onSort,
  filter,
  onFilter,
}: {
  tab: string;
  onTab: (v: string) => void;
  search: string;
  onSearch: (v: string) => void;
  sort: SortOrder;
  onSort: (v: SortOrder) => void;
  filter: string;
  onFilter: (v: string) => void;
}) {
  const { t, role } = useApp();
  const [editor, setEditor] = useState<{ kind: EntityKind; entity: Entity | null } | null>(null);
  const tabs =
    role === "admin"
      ? [
          { id: "courses", icon: BookOpen },
          { id: "doctors", icon: Users },
          { id: "rooms", icon: Building2 },
        ]
      : [
          { id: "courses", icon: BookOpen },
          { id: "busyTimes", icon: Clock3 },
          { id: "preferences", icon: SlidersHorizontal },
        ];
  const active = tabs.some((item) => item.id === tab) ? tab : "courses";
  const kind: EntityKind =
    active === "doctors" ? "doctors" : active === "rooms" ? "rooms" : "courses";

  return (
    <>
      <div className="page-heading">
        <h1>{t("data")}</h1>
      </div>
      <div className="sub-tabs" role="tablist">
        {tabs.map(({ id, icon: Icon }) => (
          <Button
            key={id}
            role="tab"
            aria-selected={active === id}
            variant="pill"
            data-active={active === id}
            onClick={() => onTab(id)}
          >
            <Icon />
            {t(id as MessageKey)}
          </Button>
        ))}
      </div>
      {active === "busyTimes" ? (
        <BusyTimes />
      ) : active === "preferences" ? (
        <PreferencesPanel />
      ) : (
        <section className="data-surface">
          <div className="data-toolbar">
            <div className="search-field">
              <Search size={18} />
              <input
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                aria-label={t("search")}
                placeholder={t(kind === "courses" ? "searchCourses" : "search")}
              />
            </div>
            {role === "admin" ? (
              <>
                <select
                  className="toolbar-select"
                  value={sort}
                  onChange={(e) => onSort(e.target.value === "desc" ? "desc" : "asc")}
                  aria-label={t("sort")}
                >
                  <option value="asc">{t("ascending")}</option>
                  <option value="desc">{t("descending")}</option>
                </select>
                <Resource key={`filter-${kind}`} compact>
                  <EntityFilter kind={kind} filter={filter} onFilter={onFilter} />
                </Resource>
                <Button onClick={() => setEditor({ kind, entity: null })}>
                  <Plus />
                  {t("add")}
                </Button>
              </>
            ) : null}
          </div>
          <Resource key={kind}>
            {role === "student" ? (
              <CoursePicker search={search} clear={() => onSearch("")} />
            ) : (
              <DataTable
                kind={kind}
                search={search}
                sort={sort}
                filter={filter}
                edit={(entity) => setEditor({ kind, entity })}
                add={() => setEditor({ kind, entity: null })}
                clear={() => onSearch("")}
              />
            )}
          </Resource>
        </section>
      )}
      <Overview />
      {editor && (
        <Resource key={`editor-${editor.kind}-${editor.entity?.id || "new"}`}>
          <EntityEditor {...editor} onClose={() => setEditor(null)} />
        </Resource>
      )}
    </>
  );
}