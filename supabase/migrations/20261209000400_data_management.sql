-- Smart Scheduler: Phase 2 data management support.
-- Adds an audit trail for academic data, an atomic session save RPC,
-- and the demo dataset seeder used by the app and the CLI script.

-- ---------------------------------------------------------------------------
-- Academic data audit trail
-- ---------------------------------------------------------------------------

create or replace function public.audit_data_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_org uuid;
  v_id uuid;
  v_action text;
  v_metadata jsonb;
begin
  if coalesce(current_setting('app.silent_audit', true), 'off') = 'on' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    v_row := to_jsonb(old);
    v_org := old.organization_id;
    v_id := old.id;
  else
    v_row := to_jsonb(new);
    v_org := new.organization_id;
    v_id := new.id;
  end if;

  if v_org is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  v_action := tg_table_name || '.' || lower(tg_op);
  v_metadata := jsonb_strip_nulls(
    jsonb_build_object(
      'code', v_row ->> 'code',
      'name', coalesce(v_row ->> 'name', v_row ->> 'full_name'),
      'weekday', v_row ->> 'weekday'
    )
  );

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (v_org, (select auth.uid()), v_action, tg_table_name, v_id, v_metadata);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.audit_data_change() from public;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'buildings',
    'rooms',
    'room_unavailability',
    'doctors',
    'doctor_unavailability',
    'student_groups',
    'students',
    'courses',
    'enrollments',
    'sessions'
  ] loop
    execute format('drop trigger if exists %I on public.%I', v_table || '_audit', v_table);
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_data_change()',
      v_table || '_audit',
      v_table
    );
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Atomic session save (session row plus its group links)
-- ---------------------------------------------------------------------------

create or replace function public.save_session(
  p_session_id uuid,
  p_organization_id uuid,
  p_course_id uuid,
  p_doctor_id uuid,
  p_kind public.session_kind,
  p_duration_periods smallint,
  p_locked boolean,
  p_fixed_day smallint,
  p_fixed_period smallint,
  p_required_room_type public.room_type,
  p_expected_students integer,
  p_notes text,
  p_group_ids uuid[]
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_session_id uuid;
begin
  if not exists (
    select 1 from public.courses c
    where c.id = p_course_id and c.organization_id = p_organization_id
  ) then
    raise exception 'invalid_reference';
  end if;

  if p_doctor_id is not null and not exists (
    select 1 from public.doctors d
    where d.id = p_doctor_id and d.organization_id = p_organization_id
  ) then
    raise exception 'invalid_reference';
  end if;

  if p_group_ids is null or cardinality(p_group_ids) = 0 then
    raise exception 'groups_required';
  end if;

  if exists (
    select 1
    from unnest(p_group_ids) as gid
    where not exists (
      select 1 from public.student_groups g
      where g.id = gid and g.organization_id = p_organization_id
    )
  ) then
    raise exception 'invalid_reference';
  end if;

  if p_session_id is null then
    insert into public.sessions (
      organization_id,
      course_id,
      doctor_id,
      kind,
      duration_periods,
      locked,
      fixed_day,
      fixed_period,
      required_room_type,
      expected_students,
      notes
    )
    values (
      p_organization_id,
      p_course_id,
      p_doctor_id,
      p_kind,
      p_duration_periods,
      p_locked,
      p_fixed_day,
      p_fixed_period,
      p_required_room_type,
      p_expected_students,
      p_notes
    )
    returning id into v_session_id;
  else
    update public.sessions
    set course_id = p_course_id,
        doctor_id = p_doctor_id,
        kind = p_kind,
        duration_periods = p_duration_periods,
        locked = p_locked,
        fixed_day = p_fixed_day,
        fixed_period = p_fixed_period,
        required_room_type = p_required_room_type,
        expected_students = p_expected_students,
        notes = p_notes
    where id = p_session_id
      and organization_id = p_organization_id
    returning id into v_session_id;

    if v_session_id is null then
      raise exception 'not_found';
    end if;
  end if;

  delete from public.session_groups where session_id = v_session_id;

  insert into public.session_groups (session_id, group_id, organization_id)
  select v_session_id, gid, p_organization_id
  from unnest(p_group_ids) as gid
  on conflict do nothing;

  return v_session_id;
end;
$$;

revoke all on function public.save_session(
  uuid, uuid, uuid, uuid, public.session_kind, smallint, boolean, smallint, smallint,
  public.room_type, integer, text, uuid[]
) from public;

grant execute on function public.save_session(
  uuid, uuid, uuid, uuid, public.session_kind, smallint, boolean, smallint, smallint,
  public.room_type, integer, text, uuid[]
) to authenticated;

-- ---------------------------------------------------------------------------
-- Demo data seeder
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

  perform set_config('app.silent_audit', 'off', true);

  select jsonb_build_object(
    'buildings', (select count(*) from public.buildings where organization_id = p_organization_id),
    'rooms', (select count(*) from public.rooms where organization_id = p_organization_id),
    'doctors', (select count(*) from public.doctors where organization_id = p_organization_id),
    'groups', (select count(*) from public.student_groups where organization_id = p_organization_id),
    'courses', (select count(*) from public.courses where organization_id = p_organization_id),
    'sessions', (select count(*) from public.sessions where organization_id = p_organization_id),
    'enrollments', (select count(*) from public.enrollments where organization_id = p_organization_id),
    'doctor_unavailability', (
      select count(*) from public.doctor_unavailability where organization_id = p_organization_id
    ),
    'room_unavailability', (
      select count(*) from public.room_unavailability where organization_id = p_organization_id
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
