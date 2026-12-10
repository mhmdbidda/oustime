-- Smart Scheduler: Phase 5 manual editing, versions, publishing, and sharing.
--
-- * Per-entry locks (a schedule-level pin, independent from the academic
--   session's fixed slot) plus an updated_at column used to order realtime
--   refreshes.
-- * Realtime replica identity so DELETE/UPDATE events carry the full row.
-- * Atomic entry replacement for undo/redo and re-optimisation.
-- * Version cloning, publishing, and a token-scoped public read RPC.
-- * `sessions` joins the realtime publication so data-workspace lock changes
--   are visible to open editors as well.

alter table public.schedule_entries
  add column if not exists locked boolean not null default false;

alter table public.schedule_entries
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists schedule_entries_set_updated_at on public.schedule_entries;
create trigger schedule_entries_set_updated_at
  before update on public.schedule_entries
  for each row execute function public.set_updated_at();

alter table public.schedule_entries replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      execute 'alter publication supabase_realtime add table public.sessions';
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Atomic full replacement of a schedule's entries (undo/redo, re-optimise)
-- ---------------------------------------------------------------------------

create or replace function public.replace_schedule_entries(
  p_schedule_id uuid,
  p_entries jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schedule public.schedules%rowtype;
  v_entry jsonb;
  v_session_id uuid;
  v_day integer;
  v_period integer;
  v_room_id uuid;
  v_locked boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_schedule
  from public.schedules
  where id = p_schedule_id;

  if v_schedule.id is null then
    raise exception 'schedule_not_found';
  end if;

  if not public.has_org_role(
    v_schedule.organization_id,
    array['admin', 'scheduler']::public.member_role[]
  ) then
    raise exception 'unauthorized';
  end if;

  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'invalid_entries';
  end if;

  delete from public.schedule_entries where schedule_id = p_schedule_id;

  for v_entry in select * from jsonb_array_elements(p_entries)
  loop
    begin
      v_session_id := (v_entry ->> 'sessionId')::uuid;
      v_day := (v_entry ->> 'day')::integer;
      v_period := (v_entry ->> 'period')::integer;
      v_room_id := nullif(v_entry ->> 'roomId', '')::uuid;
      v_locked := coalesce((v_entry ->> 'locked')::boolean, false);
    exception when others then
      raise exception 'invalid_entries';
    end;

    if v_session_id is null or v_day is null or v_period is null then
      raise exception 'invalid_entries';
    end if;

    if not exists (
      select 1
      from public.sessions
      where id = v_session_id
        and organization_id = v_schedule.organization_id
    ) then
      raise exception 'invalid_entries';
    end if;

    if v_room_id is not null and not exists (
      select 1
      from public.rooms
      where id = v_room_id
        and organization_id = v_schedule.organization_id
    ) then
      raise exception 'invalid_entries';
    end if;

    insert into public.schedule_entries (
      organization_id,
      schedule_id,
      session_id,
      day,
      period,
      room_id,
      locked
    ) values (
      v_schedule.organization_id,
      p_schedule_id,
      v_session_id,
      v_day,
      v_period,
      v_room_id,
      v_locked
    );
  end loop;
end;
$$;

revoke all on function public.replace_schedule_entries(uuid, jsonb) from public;
grant execute on function public.replace_schedule_entries(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Version cloning (save new version / restore an old version as a new draft)
-- ---------------------------------------------------------------------------

create or replace function public.create_schedule_version(
  p_schedule_id uuid,
  p_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_source public.schedules%rowtype;
  v_name text;
  v_version integer;
  v_new_id uuid;
  v_run public.scheduler_runs%rowtype;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_source
  from public.schedules
  where id = p_schedule_id;

  if v_source.id is null then
    raise exception 'schedule_not_found';
  end if;

  if not public.has_org_role(
    v_source.organization_id,
    array['admin', 'scheduler']::public.member_role[]
  ) then
    raise exception 'unauthorized';
  end if;

  v_name := coalesce(nullif(trim(coalesce(p_name, '')), ''), v_source.name);

  if char_length(v_name) < 1 or char_length(v_name) > 160 then
    raise exception 'invalid_name';
  end if;

  select coalesce(max(version), 0) + 1 into v_version
  from public.schedules
  where organization_id = v_source.organization_id
    and mode = v_source.mode
    and name = v_name;

  insert into public.schedules (
    organization_id,
    name,
    mode,
    status,
    version,
    parent_id,
    created_by
  ) values (
    v_source.organization_id,
    v_name,
    v_source.mode,
    'draft',
    v_version,
    p_schedule_id,
    v_user
  )
  returning id into v_new_id;

  insert into public.schedule_entries (
    organization_id,
    schedule_id,
    session_id,
    day,
    period,
    room_id,
    locked
  )
  select
    organization_id,
    v_new_id,
    session_id,
    day,
    period,
    room_id,
    locked
  from public.schedule_entries
  where schedule_id = p_schedule_id;

  select * into v_run
  from public.scheduler_runs
  where schedule_id = p_schedule_id
  order by started_at desc
  limit 1;

  if v_run.id is not null then
    insert into public.scheduler_runs (
      organization_id,
      schedule_id,
      algorithm,
      seed,
      status,
      stats,
      score,
      started_at,
      finished_at,
      created_by
    ) values (
      v_run.organization_id,
      v_new_id,
      v_run.algorithm,
      v_run.seed,
      'completed',
      v_run.stats,
      v_run.score,
      now(),
      now(),
      v_user
    );
  end if;

  return v_new_id;
end;
$$;

revoke all on function public.create_schedule_version(uuid, text) from public;
grant execute on function public.create_schedule_version(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Publish / unpublish and share-token management
-- ---------------------------------------------------------------------------

create or replace function public.publish_schedule(
  p_schedule_id uuid,
  p_publish boolean default true
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schedule public.schedules%rowtype;
  v_token text;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_schedule
  from public.schedules
  where id = p_schedule_id;

  if v_schedule.id is null then
    raise exception 'schedule_not_found';
  end if;

  if not public.has_org_role(
    v_schedule.organization_id,
    array['admin', 'scheduler']::public.member_role[]
  ) then
    raise exception 'unauthorized';
  end if;

  if p_publish then
    update public.schedules
    set status = 'published',
        published_at = coalesce(published_at, now()),
        share_token = coalesce(
          share_token,
          replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
        )
    where id = p_schedule_id
    returning share_token into v_token;
  else
    update public.schedules
    set status = 'draft',
        published_at = null
    where id = p_schedule_id
    returning share_token into v_token;
  end if;

  return v_token;
end;
$$;

revoke all on function public.publish_schedule(uuid, boolean) from public;
grant execute on function public.publish_schedule(uuid, boolean) to authenticated;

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
      'name_ar', v_org.name_ar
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
