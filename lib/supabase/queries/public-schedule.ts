import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const entrySchema = z.object({
  session_id: z.string().uuid(),
  day: z.number().int(),
  period: z.number().int(),
  room_id: z.string().uuid().nullable(),
  locked: z.boolean(),
  duration_periods: z.number().int(),
  kind: z.enum(['lecture', 'lab', 'section', 'exam']),
  course_code: z.string(),
  course_name: z.string(),
  course_name_ar: z.string().nullable(),
  doctor_name: z.string().nullable(),
  doctor_name_ar: z.string().nullable(),
  room_code: z.string().nullable(),
  room_name: z.string().nullable(),
  room_name_ar: z.string().nullable(),
  building_name: z.string().nullable(),
  building_name_ar: z.string().nullable(),
  groups: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      name_ar: z.string().nullable(),
    }),
  ),
});

const unscheduledSchema = z.object({
  session_id: z.string().uuid(),
  course_code: z.string(),
  course_name: z.string(),
  course_name_ar: z.string().nullable(),
  kind: z.string(),
  reasons: z.array(z.string()),
});

const publicScheduleSchema = z.object({
  schedule: z.object({
    id: z.string().uuid(),
    name: z.string(),
    mode: z.enum(['timetable', 'exam']),
    status: z.string(),
    version: z.number(),
    published_at: z.string().nullable(),
  }),
  organization: z.object({
    name: z.string(),
    name_ar: z.string().nullable(),
    logo_url: z.string().nullable().optional(),
  }),
  entries: z.array(entrySchema),
  unscheduled: z.array(unscheduledSchema),
  time_config: z
    .object({
      days: z.array(z.number()),
      periods_per_day: z.number(),
      period_length_minutes: z.number(),
      day_start_time: z.string().nullable(),
    })
    .nullable(),
  exam_config: z
    .object({
      start_date: z.string(),
      end_date: z.string().nullable(),
      slots_per_day: z.number(),
    })
    .nullable(),
});

export type PublicSchedule = z.infer<typeof publicScheduleSchema>;

export type PublicScheduleResult =
  | { status: 'ok'; data: PublicSchedule }
  | { status: 'not_found' }
  | { status: 'error' };

export async function getPublicSchedule(token: string): Promise<PublicScheduleResult> {
  if (token.trim().length < 16) return { status: 'not_found' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_public_schedule', {
    p_token: token.trim(),
  });
  if (error) return { status: 'error' };
  if (!data) return { status: 'not_found' };

  const parsed = publicScheduleSchema.safeParse(data);
  if (!parsed.success) return { status: 'error' };
  return { status: 'ok', data: parsed.data };
}
