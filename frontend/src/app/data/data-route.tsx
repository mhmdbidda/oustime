"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DataPage } from "@/components/features/data-page";

export function DataRoute() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = params.get("tab") || "courses";
  const q = params.get("q") ?? "";
  const sort = params.get("sort") === "desc" ? "desc" : "asc";
  const filter = params.get("filter") || "all";

  const update = (patch: Record<string, string>, replace = false) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    const url = `${pathname}?${next.toString()}`;
    if (replace) router.replace(url);
    else router.push(url);
  };

  return (
    <DataPage
      tab={tab}
      onTab={(value) => update({ tab: value, q: "", filter: "all" })}
      search={q}
      onSearch={(value) => update({ q: value }, true)}
      sort={sort}
      onSort={(value) => update({ sort: value })}
      filter={filter}
      onFilter={(value) => update({ filter: value })}
    />
  );
}
