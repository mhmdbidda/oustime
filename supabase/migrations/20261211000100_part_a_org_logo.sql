-- Part A (white-label branding): organization logo storage + public share.
--
-- The `organization-logos` bucket and `organizations.logo_url` already
-- exist (20261209000100 / 20261209000300). This migration:
--   1. admits SVG logos and caps uploads at 2 MB on the bucket itself
--      (the server action enforces the same limit with byte sniffing);
--   2. returns `logo_url` from get_public_schedule so the public share
--      page can render the organization's OrgBrand (logo or initials).
-- Admin-only write policies keyed on the `{organization_id}/` folder are
-- unchanged. Apply with `supabase db push` (filename order).

update storage.buckets
set
  file_size_limit = 2097152,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
where id = 'organization-logos';

-- ---------------------------------------------------------------------------
-- Token-scoped public read (anonymous visitors only see published schedules)
-- ---------------------------------------------------------------------------

create or replace function public.get_public_schedule(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_schedule public.schedules%rowtype;
  v_org public.organizations%rowtype;
  v_time public.time_config%rowtype;
  v_exam public.exam_config%rowtype;
  v_run public.scheduler_runs%rowtype;
  v_entries jsonb;
begin
  if p_token is null or char_length(trim(p_token)) < 16 then
    return null;
  end if;

  select * into v_schedule
  from public.schedules
  where share_token = trim(p_token)
    and status = 'published'
  limit 1;

  if v_schedule.id is null then
    return null;
  end if;

  select * into v_org from public.organizations where id = v_schedule.organization_id;
  select * into v_time from public.time_config where organization_id = v_schedule.organization_id;
  select * into v_exam from public.exam_config where organization_id = v_schedule.organization_id;

  select * into v_run
  from public.scheduler_runs
  where schedule_id = v_schedule.id
  order by started_at desc
  limit 1;

  select coalesce(jsonb_agg(entry order by entry_day, entry_period, entry_code), '[]'::jsonb)
  into v_entries
  from (
    select
      e.day as entry_day,
      e.period as entry_period,
      c.code as entry_code,
      jsonb_build_object(
        'session_id', e.session_id,
        'day', e.day,
        'period', e.period,
        'room_id', e.room_id,
        'locked', e.locked,
        'duration_periods', s.duration_periods,
        'kind', s.kind,
        'course_code', c.code,
        'course_name', c.name,
        'course_name_ar', c.name_ar,
        'doctor_name', d.full_name,
        'doctor_name_ar', d.full_name_ar,
        'room_code', r.code,
        'room_name', r.name,
        'room_name_ar', r.name_ar,
        'building_name', b.name,
        'building_name_ar', b.name_ar,
        'groups', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object('code', g.code, 'name', g.name, 'name_ar', g.name_ar)
              order by g.code
            )
            from public.session_groups sg
            join public.student_groups g on g.id = sg.group_id
            where sg.session_id = e.session_id
          ),
          '[]'::jsonb
        )
      ) as entry
    from public.schedule_entries e
    join public.sessions s on s.id = e.session_id
    join public.courses c on c.id = s.course_id
    left join public.doctors d on d.id = s.doctor_id
    left join public.rooms r on r.id = e.room_id
    left join public.buildings b on b.id = r.building_id
    where e.schedule_id = v_schedule.id
  ) entry_rows;

  return jsonb_build_object(
    'schedule', jsonb_build_object(
      'id', v_schedule.id,
      'name', v_schedule.name,
      'mode', v_schedule.mode,
      'status', v_schedule.status,
      'version', v_schedule.version,
      'published_at', v_schedule.published_at
    ),
    'organization', jsonb_build_object(
      'name', v_org.name,
      'name_ar', v_org.name_ar,
      'logo_url', v_org.logo_url
    ),
    'entries', v_entries,
    'unscheduled', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'session_id', s.id,
            'course_code', c.code,
            'course_name', c.name,
            'course_name_ar', c.name_ar,
            'kind', s.kind,
            'reasons', coalesce(item -> 'reasons', '[]'::jsonb)
          )
          order by c.code
        )
        from jsonb_array_elements(coalesce(v_run.stats -> 'unscheduled', '[]'::jsonb)) as item
        join public.sessions s on s.id = (item ->> 'sessionId')::uuid
        join public.courses c on c.id = s.course_id
      ),
      '[]'::jsonb
    ),
    'time_config', case
      when v_time.id is null then null
      else jsonb_build_object(
        'days', to_jsonb(v_time.days),
        'periods_per_day', v_time.periods_per_day,
        'period_length_minutes', v_time.period_length_minutes,
        'day_start_time', v_time.day_start_time
      )
    end,
    'exam_config', case
      when v_exam.id is null then null
      else jsonb_build_object(
        'start_date', v_exam.start_date,
        'end_date', v_exam.end_date,
        'slots_per_day', v_exam.slots_per_day
      )
    end
  );
end;
$$;

revoke all on function public.get_public_schedule(text) from public;
grant execute on function public.get_public_schedule(text) to anon, authenticated;
