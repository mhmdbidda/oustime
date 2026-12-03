import type { Metadata } from "next";

export function pageMeta(title: string, description: string): Metadata {
  const full = `${title} · Timetable Generator`;
  return {
    title: full,
    description,
    openGraph: { title: full, description, type: "website" },
    twitter: { card: "summary_large_image" },
  };
}
