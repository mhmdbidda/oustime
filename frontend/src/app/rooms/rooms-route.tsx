"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { RoomsPage } from "@/components/features/rooms-page";
import { DAYS } from "@/lib/schedule";

const num = z.coerce.number().int().min(0).max(5).catch(0);

export function RoomsRoute() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const day = num.parse(params.get("day") ?? 0);
  const slot = num.parse(params.get("slot") ?? 0);
  const set = (key: string, value: number) => {
    const next = new URLSearchParams(params.toString());
    next.set(key, String(value));
    router.push(`${pathname}?${next.toString()}`);
  };
  return (
    <RoomsPage
      day={DAYS.find((d) => d === day) ?? 0}
      slot={slot}
      onDay={(value) => set("day", value)}
      onSlot={(value) => set("slot", value)}
    />
  );
}
