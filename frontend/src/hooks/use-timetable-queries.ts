"use client";

import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useApp, useErrorText } from "@/hooks/use-app";
import type {
  Day,
  Entity,
  EntityKind,
  EntityPayload,
  ExportFormat,
  Lecture,
  MoveTarget,
  Timetable,
} from "@/types";

export const coursesQuery = queryOptions({
  queryKey: ["courses"],
  queryFn: api.courses,
  retry: false,
  staleTime: 60_000,
});

export const doctorsQuery = queryOptions({
  queryKey: ["doctors"],
  queryFn: api.doctors,
  retry: false,
  staleTime: 60_000,
});

export const roomsQuery = queryOptions({
  queryKey: ["rooms"],
  queryFn: api.rooms,
  retry: false,
  staleTime: 60_000,
});

export const timetableQuery = queryOptions({
  queryKey: ["timetable"],
  queryFn: api.timetable,
  retry: false,
  staleTime: 30_000,
});

export const freeRoomsQuery = (day: Day, slot: number) =>
  queryOptions({
    queryKey: ["freeRooms", day, slot],
    queryFn: () => api.freeRooms(day, slot),
    retry: false,
    staleTime: 30_000,
  });

export const entityQuery = (kind: EntityKind) =>
  queryOptions({
    queryKey: [kind],
    queryFn: async (): Promise<Entity[]> =>
      kind === "courses" ? api.courses() : kind === "doctors" ? api.doctors() : api.rooms(),
    retry: false,
    staleTime: 60_000,
  });

export function useSaveEntityMutation(kind: EntityKind, entityId: string | undefined, onDone: () => void) {
  const { t } = useApp();
  const errorText = useErrorText();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: EntityPayload) => api.save(kind, payload, entityId),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [kind] });
      toast.success(t(entityId ? "updated" : "created"));
      onDone();
    },
    onError: (error) => toast.error(errorText(error)),
  });
}

export function useDeleteEntityMutation(kind: EntityKind, onDone: () => void) {
  const { t } = useApp();
  const errorText = useErrorText();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(kind, id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [kind] });
      toast.success(t("deleted"));
      onDone();
    },
    onError: (error) => toast.error(errorText(error)),
  });
}

export function useMoveLectureMutation(onCleared: () => void) {
  const { t } = useApp();
  const errorText = useErrorText();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ lecture, target }: { lecture: Lecture; target: MoveTarget }) =>
      api.move(lecture.id, target.day, target.slot),
    onMutate: async ({ lecture, target }) => {
      await client.cancelQueries({ queryKey: ["timetable"] });
      const previous = client.getQueryData<Timetable>(["timetable"]);
      client.setQueryData<Timetable>(["timetable"], (old) =>
        old
          ? {
              ...old,
              lectures: old.lectures.map((item) =>
                item.id === lecture.id ? { ...item, day: target.day, slot: target.slot } : item,
              ),
            }
          : old,
      );
      return { previous };
    },
    onSuccess: (result, _variables, ctx) => {
      if (!result.allowed) {
        if (ctx?.previous) client.setQueryData(["timetable"], ctx.previous);
        toast.error(result.reason || t("clash"));
      } else {
        if (result.timetable) client.setQueryData(["timetable"], result.timetable);
        toast.success(t("lectureMoved"));
      }
      onCleared();
    },
    onError: (error, _variables, ctx) => {
      if (ctx?.previous) client.setQueryData(["timetable"], ctx.previous);
      toast.error(errorText(error));
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["timetable"] });
    },
  });
}

export function useGenerateTimetableMutation(onGenerated: (options: Timetable[]) => void) {
  const { t, role, selected, busyTimes, preferences } = useApp();
  const errorText = useErrorText();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (optimize: boolean) =>
      api.generate({ courseIds: selected, busyTimes, preferences, mode: role, optimize }),
    onSuccess: (data) => {
      onGenerated(data);
      if (role === "admin") void client.invalidateQueries({ queryKey: ["timetable"] });
      if (data.length) toast.success(t("optionsTitle"));
    },
    onError: (error) => toast.error(errorText(error)),
  });
}

export function useExportTimetableMutation(
  onReady: (file: { blob: Blob; name: string }) => void,
) {
  const { t } = useApp();
  const errorText = useErrorText();
  return useMutation({
    mutationFn: (format: ExportFormat) => api.exportFile(format),
    onSuccess: (blob, format) => {
      onReady({ blob, name: `timetable.${format === "excel" ? "xlsx" : "pdf"}` });
      toast.success(t("downloadReady"));
    },
    onError: (error) => toast.error(errorText(error)),
  });
}