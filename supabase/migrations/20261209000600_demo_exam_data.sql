-- Smart Scheduler: demo exam data.
-- The demo dataset now includes one exam session per course plus a demo
-- exam_config (start/end dates, slots per day, minimum gap), and
-- seed_demo_data upserts that exam_config because every organization
-- already has a default exam_config row from organization creation.
-- Workspaces that loaded the earlier demo data are backfilled by
-- seed_demo_exam_data(organization_id), which derives each missing exam
-- from the stored course rows (same doctor and groups as the course's
-- teaching sessions and enrollments, 3 periods for 4-hour courses and
-- 2 otherwise, hall seating) and is safe to run more than once: courses
-- that already have an exam session are skipped. The DO block at the end
-- runs that backfill once, at migration time, for organizations the demo
-- seeder marked in audit_log ('demo.seeded') that have no exam sessions
-- yet, without touching their other data. The "Load exam demo data"
-- button in the app calls the same RPC for any other workspace.

-- ---------------------------------------------------------------------------
-- Demo data seeder (extended with exam_config)
-- ---------------------------------------------------------------------------

create or replace function public.seed_demo_data(p_organization_id uuid, p_dataset jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_dataset jsonb := coalesce(p_dataset, '{}'::jsonb);
  v_building jsonb;
  v_session jsonb;
  v_unavailability jsonb;
  v_session_id uuid;
  v_group_code text;
  v_counts jsonb;
begin
  if (select auth.uid()) is not null then
    if not public.has_org_role(
      p_organization_id,
      array['admin', 'scheduler']::public.member_role[]
    ) then
      raise exception 'unauthorized';
    end if;
  end if;

  if not exists (select 1 from public.organizations where id = p_organization_id) then
    raise exception 'invalid_organization';
  end if;

  if exists (select 1 from public.buildings where organization_id = p_organization_id)
     or exists (select 1 from public.rooms where organization_id = p_organization_id)
     or exists (select 1 from public.doctors where organization_id = p_organization_id)
     or exists (select 1 from public.student_groups where organization_id = p_organization_id)
     or exists (select 1 from public.courses where organization_id = p_organization_id)
     or exists (select 1 from public.sessions where organization_id = p_organization_id)
     or exists (select 1 from public.enrollments where organization_id = p_organization_id) then
    raise exception 'demo_data_exists';
  end if;

  perform set_config('app.silent_audit', 'on', true);

  insert into public.buildings (
    organization_id, name, name_ar, code, campus, latitude, longitude
  )
  select
    p_organization_id,
    b ->> 'name',
    nullif(b ->> 'name_ar', ''),
    b ->> 'code',
    nullif(b ->> 'campus', ''),
    nullif(b ->> 'latitude', '')::double precision,
    nullif(b ->> 'longitude', '')::double precision
  from jsonb_array_elements(coalesce(v_dataset -> 'buildings', '[]'::jsonb)) as t(b);

  insert into public.rooms (
    organization_id, building_id, name, name_ar, code, capacity, type,
    floor, equipment, notes, active
  )
  select
    p_organization_id,
    b.id,
    r ->> 'name',
    nullif(r ->> 'name_ar', ''),
    r ->> 'code',
    (r ->> 'capacity')::integer,
    coalesce(nullif(r ->> 'type', ''), 'hall')::public.room_type,
    nullif(r ->> 'floor', '')::smallint,
    coalesce(
      array(
        select trim(entry)
        from jsonb_array_elements_text(coalesce(r -> 'equipment', '[]'::jsonb)) as t(entry)
        where trim(entry) <> ''
      ),
      '{}'::text[]
    ),
    nullif(r ->> 'notes', ''),
    coalesce((r ->> 'active')::boolean, true)
  from jsonb_array_elements(coalesce(v_dataset -> 'rooms', '[]'::jsonb)) as t(r)
  join public.buildings b
    on b.organization_id = p_organization_id
   and b.code = r ->> 'building_code';

  insert into public.doctors (
    organization_id, full_name, full_name_ar, email, phone, department,
    max_hours_per_day, max_sessions_per_day, preferred_days, active
  )
  select
    p_organization_id,
    d ->> 'full_name',
    nullif(d ->> 'full_name_ar', ''),
    nullif(lower(d ->> 'email'), ''),
    nullif(d ->> 'phone', ''),
    nullif(d ->> 'department', ''),
    coalesce((d ->> 'max_hours_per_day')::numeric, 6),
    coalesce((d ->> 'max_sessions_per_day')::smallint, 6),
    coalesce(
      array(
        select value::smallint
        from jsonb_array_elements_text(coalesce(d -> 'preferred_days', '[]'::jsonb)) as t(value)
      ),
      '{}'::smallint[]
    ),
    coalesce((d ->> 'active')::boolean, true)
  from jsonb_array_elements(coalesce(v_dataset -> 'doctors', '[]'::jsonb)) as t(d);

  insert into public.student_groups (
    organization_id, name, name_ar, code, level, size, department
  )
  select
    p_organization_id,
    g ->> 'name',
    nullif(g ->> 'name_ar', ''),
    g ->> 'code',
    (g ->> 'level')::smallint,
    (g ->> 'size')::integer,
    nullif(g ->> 'department', '')
  from jsonb_array_elements(coalesce(v_dataset -> 'student_groups', '[]'::jsonb)) as t(g);

  insert into public.courses (
    organization_id, code, name, name_ar, type, hours, level, department, requires_lab
  )
  select
    p_organization_id,
    c ->> 'code',
    c ->> 'name',
    nullif(c ->> 'name_ar', ''),
    coalesce(nullif(c ->> 'type', ''), 'lecture')::public.course_type,
    coalesce((c ->> 'hours')::smallint, 3),
    nullif(c ->> 'level', '')::smallint,
    nullif(c ->> 'department', ''),
    coalesce((c ->> 'requires_lab')::boolean, false)
  from jsonb_array_elements(coalesce(v_dataset -> 'courses', '[]'::jsonb)) as t(c);

  for v_session in
    select value from jsonb_array_elements(coalesce(v_dataset -> 'sessions', '[]'::jsonb))
  loop
    insert into public.sessions (
      organization_id, course_id, doctor_id, kind, duration_periods, locked,
      fixed_day, fixed_period, required_room_type, expected_students, notes
    )
    values (
      p_organization_id,
      (
        select c.id from public.courses c
        where c.organization_id = p_organization_id
          and c.code = v_session ->> 'course_code'
      ),
      (
        select d.id from public.doctors d
        where d.organization_id = p_organization_id
          and lower(d.email) = lower(v_session ->> 'doctor_email')
      ),
      coalesce(nullif(v_session ->> 'kind', ''), 'lecture')::public.session_kind,
      coalesce(nullif(v_session ->> 'duration_periods', '')::smallint, 1),
      coalesce((v_session ->> 'locked')::boolean, false),
      nullif(v_session ->> 'fixed_day', '')::smallint,
      nullif(v_session ->> 'fixed_period', '')::smallint,
      nullif(v_session ->> 'required_room_type', '')::public.room_type,
      nullif(v_session ->> 'expected_students', '')::integer,
      nullif(v_session ->> 'notes', '')
    )
    returning id into v_session_id;

    for v_group_code in
      select value from jsonb_array_elements_text(coalesce(v_session -> 'group_codes', '[]'::jsonb))
    loop
      insert into public.session_groups (session_id, group_id, organization_id)
      select v_session_id, g.id, p_organization_id
      from public.student_groups g
      where g.organization_id = p_organization_id
        and g.code = v_group_code
      on conflict do nothing;
    end loop;
  end loop;

  insert into public.enrollments (organization_id, course_id, group_id)
  select p_organization_id, c.id, g.id
  from jsonb_array_elements(coalesce(v_dataset -> 'enrollments', '[]'::jsonb)) as t(e)
  join public.courses c
    on c.organization_id = p_organization_id
   and c.code = e ->> 'course_code'
  join public.student_groups g
    on g.organization_id = p_organization_id
   and g.code = e ->> 'group_code'
  on conflict do nothing;

  for v_unavailability in
    select value
    from jsonb_array_elements(coalesce(v_dataset -> 'doctor_unavailability', '[]'::jsonb))
  loop
    insert into public.doctor_unavailability (
      organization_id, doctor_id, weekday, specific_date, period_start, period_end, reason
    )
    select
      p_organization_id,
      d.id,
      nullif(v_unavailability ->> 'weekday', '')::smallint,
      nullif(v_unavailability ->> 'specific_date', '')::date,
      nullif(v_unavailability ->> 'period_start', '')::smallint,
      nullif(v_unavailability ->> 'period_end', '')::smallint,
      nullif(v_unavailability ->> 'reason', '')
    from public.doctors d
    where d.organization_id = p_organization_id
      and lower(d.email) = lower(v_unavailability ->> 'doctor_email');
  end loop;

  for v_unavailability in
    select value
    from jsonb_array_elements(coalesce(v_dataset -> 'room_unavailability', '[]'::jsonb))
  loop
    insert into public.room_unavailability (
      organization_id, room_id, weekday, specific_date, period_start, period_end, reason
    )
    select
      p_organization_id,
      r.id,
      nullif(v_unavailability ->> 'weekday', '')::smallint,
      nullif(v_unavailability ->> 'specific_date', '')::date,
      nullif(v_unavailability ->> 'period_start', '')::smallint,
      nullif(v_unavailability ->> 'period_end', '')::smallint,
      nullif(v_unavailability ->> 'reason', '')
    from public.rooms r
    where r.organization_id = p_organization_id
      and r.code = v_unavailability ->> 'room_code';
  end loop;

  -- Demo exam period. exam_config already has one row per organization
  -- (created with defaults at organization creation), so upsert on the
  -- unique organization_id instead of inserting a second row.
  if v_dataset ? 'exam_config' and jsonb_typeof(v_dataset -> 'exam_config') = 'object' then
    insert into public.exam_config (
      organization_id, start_date, end_date, slots_per_day, min_gap_minutes, max_exams_per_day
    )
    values (
      p_organization_id,
      coalesce(nullif(v_dataset #>> '{exam_config,start_date}', '')::date, current_date),
      coalesce(nullif(v_dataset #>> '{exam_config,end_date}', '')::date, current_date + 14),
      coalesce(nullif(v_dataset #>> '{exam_config,slots_per_day}', '')::smallint, 2),
      coalesce(nullif(v_dataset #>> '{exam_config,min_gap_minutes}', '')::integer, 60),
      coalesce(nullif(v_dataset #>> '{exam_config,max_exams_per_day}', '')::smallint, 2)
    )
    on conflict (organization_id) do update set
      start_date = excluded.start_date,
      end_date = excluded.end_date,
      slots_per_day = excluded.slots_per_day,
      min_gap_minutes = excluded.min_gap_minutes,
      max_exams_per_day = excluded.max_exams_per_day;
  end if;

  perform set_config('app.silent_audit', 'off', true);

  select jsonb_build_object(
    'buildings', (select count(*) from public.buildings where organization_id = p_organization_id),
    'rooms', (select count(*) from public.rooms where organization_id = p_organization_id),
    'doctors', (select count(*) from public.doctors where organization_id = p_organization_id),
    'groups', (select count(*) from public.student_groups where organization_id = p_organization_id),
    'courses', (select count(*) from public.courses where organization_id = p_organization_id),
    'sessions', (select count(*) from public.sessions where organization_id = p_organization_id),
    'exam_sessions', (
      select count(*) from public.sessions s
      where s.organization_id = p_organization_id and s.kind = 'exam'::public.session_kind
    ),
    'enrollments', (select count(*) from public.enrollments where organization_id = p_organization_id),
    'doctor_unavailability', (
      select count(*) from public.doctor_unavailability where organization_id = p_organization_id
    ),
    'room_unavailability', (
      select count(*) from public.room_unavailability where organization_id = p_organization_id
    ),
    'exam_config', (
      select count(*) from public.exam_config where organization_id = p_organization_id
    )
  )
  into v_counts;

  insert into public.audit_log (organization_id, actor_id, action, entity, metadata)
  values (
    p_organization_id,
    v_actor,
    'demo.seeded',
    'organization',
    jsonb_build_object('counts', v_counts)
  );

  return v_counts;
end;
$$;

revoke all on function public.seed_demo_data(uuid, jsonb) from public;
grant execute on function public.seed_demo_data(uuid, jsonb) to authenticated;
grant execute on function public.seed_demo_data(uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Demo exam backfill for workspaces that already have academic data
-- ---------------------------------------------------------------------------

create or replace function public.seed_demo_exam_data(p_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_course record;
  v_doctor_id uuid;
  v_expected_students integer;
  v_session_id uuid;
  v_created integer := 0;
  v_skipped integer := 0;
  v_total integer := 0;
  v_config_count integer := 0;
  v_counts jsonb;
begin
  if (select auth.uid()) is not null then
    if not public.has_org_role(
      p_organization_id,
      array['admin', 'scheduler']::public.member_role[]
    ) then
      raise exception 'unauthorized';
    end if;
  end if;

  if not exists (select 1 from public.organizations where id = p_organization_id) then
    raise exception 'invalid_organization';
  end if;

  if not exists (select 1 from public.courses where organization_id = p_organization_id) then
    raise exception 'demo_exam_no_courses';
  end if;

  perform set_config('app.silent_audit', 'on', true);

  for v_course in
    select c.id, c.code, coalesce(c.hours, 3) as hours
    from public.courses c
    where c.organization_id = p_organization_id
    order by c.code
  loop
    -- Safe to re-run: a course that already has an exam keeps it.
    if exists (
      select 1 from public.sessions s
      where s.organization_id = p_organization_id
        and s.course_id = v_course.id
        and s.kind = 'exam'::public.session_kind
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    -- The exam is taken by the course's enrolled groups plus the groups
    -- of its existing teaching sessions; skip courses with neither so
    -- no group-less exam sessions are created.
    if not exists (
      select 1
      from (
        select e.group_id
        from public.enrollments e
        where e.organization_id = p_organization_id
          and e.course_id = v_course.id
          and e.group_id is not null
        union
        select sg.group_id
        from public.session_groups sg
        join public.sessions teaching
          on teaching.id = sg.session_id
         and teaching.organization_id = p_organization_id
        where sg.organization_id = p_organization_id
          and teaching.course_id = v_course.id
          and teaching.kind <> 'exam'::public.session_kind
      ) as target_groups
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    select teaching.doctor_id, teaching.expected_students
    into v_doctor_id, v_expected_students
    from public.sessions teaching
    where teaching.organization_id = p_organization_id
      and teaching.course_id = v_course.id
      and teaching.kind <> 'exam'::public.session_kind
    order by teaching.created_at, teaching.id
    limit 1;

    insert into public.sessions (
      organization_id, course_id, doctor_id, kind, duration_periods, locked,
      fixed_day, fixed_period, required_room_type, expected_students, notes
    )
    values (
      p_organization_id,
      v_course.id,
      v_doctor_id,
      'exam'::public.session_kind,
      (case when v_course.hours >= 4 then 3 else 2 end)::smallint,
      false,
      null,
      null,
      'hall'::public.room_type,
      coalesce(
        v_expected_students,
        (
          select sum(g.size)::integer
          from public.student_groups g
          where g.organization_id = p_organization_id
            and g.id in (
              select e.group_id
              from public.enrollments e
              where e.organization_id = p_organization_id
                and e.course_id = v_course.id
                and e.group_id is not null
              union
              select sg.group_id
              from public.session_groups sg
              join public.sessions teaching
                on teaching.id = sg.session_id
               and teaching.organization_id = p_organization_id
              where sg.organization_id = p_organization_id
                and teaching.course_id = v_course.id
                and teaching.kind <> 'exam'::public.session_kind
            )
        )
      ),
      v_course.code || ' final exam'
    )
    returning id into v_session_id;

    insert into public.session_groups (session_id, group_id, organization_id)
    select v_session_id, target_groups.group_id, p_organization_id
    from (
      select e.group_id
      from public.enrollments e
      where e.organization_id = p_organization_id
        and e.course_id = v_course.id
        and e.group_id is not null
      union
      select sg.group_id
      from public.session_groups sg
      join public.sessions teaching
        on teaching.id = sg.session_id
       and teaching.organization_id = p_organization_id
      where sg.organization_id = p_organization_id
        and teaching.course_id = v_course.id
        and teaching.kind <> 'exam'::public.session_kind
    ) as target_groups
    on conflict do nothing;

    v_created := v_created + 1;
  end loop;

  select count(*) into v_total
  from public.sessions s
  where s.organization_id = p_organization_id
    and s.kind = 'exam'::public.session_kind;

  if v_total = 0 then
    raise exception 'demo_exam_no_courses';
  end if;

  -- Same demo exam period the dataset carries (see exam_config in
  -- scripts/generate-demo-dataset.mjs); upserted because the row already
  -- exists for every organization.
  insert into public.exam_config (
    organization_id, start_date, end_date, slots_per_day, min_gap_minutes, max_exams_per_day
  )
  values (
    p_organization_id,
    date '2026-12-13',
    date '2026-12-31',
    3::smallint,
    60,
    2::smallint
  )
  on conflict (organization_id) do update set
    start_date = excluded.start_date,
    end_date = excluded.end_date,
    slots_per_day = excluded.slots_per_day,
    min_gap_minutes = excluded.min_gap_minutes,
    max_exams_per_day = excluded.max_exams_per_day;

  select count(*) into v_config_count
  from public.exam_config
  where organization_id = p_organization_id;

  perform set_config('app.silent_audit', 'off', true);

  select jsonb_build_object(
    'exam_sessions_created', v_created,
    'exam_sessions_skipped', v_skipped,
    'exam_sessions', v_total,
    'exam_config', v_config_count
  )
  into v_counts;

  insert into public.audit_log (organization_id, actor_id, action, entity, metadata)
  values (
    p_organization_id,
    v_actor,
    'demo.exam_seeded',
    'organization',
    jsonb_build_object('counts', v_counts)
  );

  return v_counts;
end;
$$;

revoke all on function public.seed_demo_exam_data(uuid) from public;
grant execute on function public.seed_demo_exam_data(uuid) to authenticated;
grant execute on function public.seed_demo_exam_data(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- One-time backfill of workspaces that already loaded the demo data
-- ---------------------------------------------------------------------------

do $$
declare
  v_organization_id uuid;
begin
  for v_organization_id in
    select distinct a.organization_id
    from public.audit_log a
    where a.action = 'demo.seeded'
      and a.entity = 'organization'
      and a.organization_id is not null
      and exists (
        select 1 from public.courses c
        where c.organization_id = a.organization_id
      )
      and not exists (
        select 1 from public.sessions s
        where s.organization_id = a.organization_id
          and s.kind = 'exam'::public.session_kind
      )
    order by a.organization_id
  loop
    begin
      perform public.seed_demo_exam_data(v_organization_id);
    exception
      when others then
        raise notice 'demo exam backfill skipped for organization %: %', v_organization_id, sqlerrm;
    end;
  end loop;
end;
$$;
