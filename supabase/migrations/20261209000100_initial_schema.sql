-- Smart Scheduler: initial schema
-- Multi-tenant by organization. Every operational row carries organization_id.

create type public.member_role as enum ('admin', 'scheduler', 'viewer');
create type public.room_type as enum ('hall', 'lab', 'seminar', 'online');
create type public.course_type as enum ('lecture', 'lab', 'seminar');
create type public.session_kind as enum ('lecture', 'lab', 'section', 'exam');
create type public.schedule_mode as enum ('timetable', 'exam');
create type public.schedule_status as enum ('draft', 'published', 'archived');
create type public.constraint_nature as enum ('hard', 'soft');
create type public.invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');
create type public.scheduler_algorithm as enum ('greedy', 'dsatur', 'backtracking', 'auto');

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 160),
  name_ar text check (name_ar is null or char_length(name_ar) between 2 and 160),
  slug text not null unique check (
    char_length(slug) between 3 and 50
    and slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
  ),
  logo_url text,
  primary_locale text not null default 'en' check (primary_locale in ('en', 'ar')),
  timezone text not null default 'Asia/Riyadh',
  settings jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (full_name is null or char_length(full_name) between 2 and 120),
  avatar_url text,
  locale text not null default 'en' check (locale in ('en', 'ar')),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  active_organization_id uuid references public.organizations (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'viewer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254 and position('@' in email) > 1),
  role public.member_role not null default 'viewer',
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  invited_by uuid references auth.users (id) on delete set null,
  status public.invitation_status not null default 'pending',
  expires_at timestamptz not null default (now() + interval '14 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index invitations_organization_status_idx
  on public.invitations (organization_id, status, created_at desc);

create unique index invitations_pending_email_unique
  on public.invitations (organization_id, lower(email))
  where status = 'pending';

create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  name_ar text check (name_ar is null or char_length(name_ar) between 1 and 160),
  code text not null check (char_length(code) between 1 and 32),
  campus text,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

create index buildings_organization_idx on public.buildings (organization_id);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  building_id uuid references public.buildings (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  name_ar text check (name_ar is null or char_length(name_ar) between 1 and 120),
  code text not null check (char_length(code) between 1 and 32),
  capacity integer not null check (capacity > 0),
  type public.room_type not null default 'hall',
  floor smallint,
  equipment text[] not null default '{}'::text[],
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

create index rooms_organization_idx on public.rooms (organization_id);
create index rooms_building_idx on public.rooms (building_id);

create table public.room_unavailability (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  weekday smallint check (weekday between 0 and 6),
  specific_date date,
  period_start smallint check (period_start between 0 and 20),
  period_end smallint check (period_end between 0 and 20),
  reason text,
  created_at timestamptz not null default now(),
  constraint room_unavailability_window_valid check (
    (weekday is not null or specific_date is not null)
    and ((period_start is null) = (period_end is null))
    and (period_start is null or period_end is null or period_end >= period_start)
  )
);

create index room_unavailability_room_idx on public.room_unavailability (room_id);
create index room_unavailability_organization_idx on public.room_unavailability (organization_id);

create table public.doctors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 160),
  full_name_ar text check (full_name_ar is null or char_length(full_name_ar) between 2 and 160),
  email text check (email is null or char_length(email) <= 254),
  phone text,
  department text,
  max_hours_per_day numeric(4, 1) not null default 6 check (max_hours_per_day > 0 and max_hours_per_day <= 24),
  max_sessions_per_day smallint not null default 6 check (max_sessions_per_day between 1 and 20),
  preferred_days smallint[] not null default '{}'::smallint[],
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index doctors_organization_idx on public.doctors (organization_id);
create index doctors_department_idx on public.doctors (organization_id, department);

create table public.doctor_unavailability (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  doctor_id uuid not null references public.doctors (id) on delete cascade,
  weekday smallint check (weekday between 0 and 6),
  specific_date date,
  period_start smallint check (period_start between 0 and 20),
  period_end smallint check (period_end between 0 and 20),
  reason text,
  created_at timestamptz not null default now(),
  constraint doctor_unavailability_window_valid check (
    (weekday is not null or specific_date is not null)
    and ((period_start is null) = (period_end is null))
    and (period_start is null or period_end is null or period_end >= period_start)
  )
);

create index doctor_unavailability_doctor_idx on public.doctor_unavailability (doctor_id);
create index doctor_unavailability_organization_idx on public.doctor_unavailability (organization_id);

create table public.doctor_preferences (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  doctor_id uuid not null references public.doctors (id) on delete cascade,
  preference_type text not null check (char_length(preference_type) between 1 and 64),
  params jsonb not null default '{}'::jsonb,
  weight numeric(4, 2) not null default 1 check (weight >= 0),
  created_at timestamptz not null default now(),
  unique (doctor_id, preference_type)
);

create index doctor_preferences_organization_idx on public.doctor_preferences (organization_id);

create table public.student_groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  name_ar text check (name_ar is null or char_length(name_ar) between 1 and 120),
  code text not null check (char_length(code) between 1 and 32),
  level smallint not null check (level between 1 and 12),
  size integer not null check (size > 0),
  department text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

create index student_groups_organization_idx on public.student_groups (organization_id);
create index student_groups_level_idx on public.student_groups (organization_id, level);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 160),
  student_number text not null check (char_length(student_number) between 1 and 64),
  email text,
  group_id uuid references public.student_groups (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, student_number)
);

create index students_organization_idx on public.students (organization_id);
create index students_group_idx on public.students (group_id);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  code text not null check (char_length(code) between 1 and 32),
  name text not null check (char_length(name) between 1 and 200),
  name_ar text check (name_ar is null or char_length(name_ar) between 1 and 200),
  type public.course_type not null default 'lecture',
  hours smallint not null default 3 check (hours between 1 and 24),
  level smallint check (level between 1 and 12),
  department text,
  requires_lab boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

create index courses_organization_idx on public.courses (organization_id);
create index courses_level_idx on public.courses (organization_id, level);

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  student_id uuid references public.students (id) on delete cascade,
  group_id uuid references public.student_groups (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint enrollments_single_subject check (num_nonnulls(student_id, group_id) = 1)
);

create index enrollments_organization_idx on public.enrollments (organization_id);
create index enrollments_course_idx on public.enrollments (course_id);
create unique index enrollments_course_student_unique
  on public.enrollments (course_id, student_id)
  where student_id is not null;
create unique index enrollments_course_group_unique
  on public.enrollments (course_id, group_id)
  where group_id is not null;

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  doctor_id uuid references public.doctors (id) on delete set null,
  kind public.session_kind not null default 'lecture',
  duration_periods smallint not null default 1 check (duration_periods between 1 and 4),
  locked boolean not null default false,
  fixed_day smallint check (fixed_day between 0 and 6),
  fixed_period smallint check (fixed_period between 0 and 20),
  required_room_type public.room_type,
  expected_students integer check (expected_students is null or expected_students > 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sessions_fixed_slot_complete check ((fixed_day is null) = (fixed_period is null))
);

create index sessions_organization_idx on public.sessions (organization_id);
create index sessions_course_idx on public.sessions (course_id);
create index sessions_doctor_idx on public.sessions (doctor_id);
create index sessions_kind_idx on public.sessions (organization_id, kind);

create table public.session_groups (
  session_id uuid not null references public.sessions (id) on delete cascade,
  group_id uuid not null references public.student_groups (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  primary key (session_id, group_id)
);

create index session_groups_group_idx on public.session_groups (group_id);
create index session_groups_organization_idx on public.session_groups (organization_id);

create table public.time_config (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  days smallint[] not null default '{0,1,2,3,4}'::smallint[],
  periods_per_day smallint not null default 6 check (periods_per_day between 1 and 14),
  period_length_minutes smallint not null default 50 check (period_length_minutes between 20 and 180),
  day_start_time time not null default '08:00',
  breaks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.exam_config (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  slots_per_day smallint not null default 2 check (slots_per_day between 1 and 8),
  min_gap_minutes integer not null default 60 check (min_gap_minutes >= 0),
  max_exams_per_day smallint not null default 2 check (max_exams_per_day between 1 and 8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exam_config_range_valid check (end_date >= start_date)
);

create table public.constraints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  constraint_type text not null check (char_length(constraint_type) between 1 and 64),
  scope text not null default 'organization' check (char_length(scope) between 1 and 64),
  nature public.constraint_nature not null default 'hard',
  weight numeric(5, 2) not null default 1 check (weight >= 0),
  params jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index constraints_organization_idx on public.constraints (organization_id);

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  mode public.schedule_mode not null,
  status public.schedule_status not null default 'draft',
  version integer not null default 1 check (version > 0),
  parent_id uuid references public.schedules (id) on delete set null,
  share_token text unique,
  published_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index schedules_organization_idx on public.schedules (organization_id, created_at desc);
create index schedules_status_idx on public.schedules (organization_id, status);

create table public.schedule_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete cascade,
  day smallint not null check (day between 0 and 6),
  period smallint not null check (period between 0 and 20),
  room_id uuid references public.rooms (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (schedule_id, session_id)
);

create index schedule_entries_schedule_idx on public.schedule_entries (schedule_id);
create index schedule_entries_session_idx on public.schedule_entries (session_id);
create index schedule_entries_room_idx on public.schedule_entries (room_id);
create unique index schedule_entries_room_slot_unique
  on public.schedule_entries (schedule_id, room_id, day, period)
  where room_id is not null;

create table public.scheduler_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  algorithm public.scheduler_algorithm not null,
  seed bigint,
  status text not null default 'running' check (status in ('running', 'completed', 'failed', 'cancelled')),
  stats jsonb not null default '{}'::jsonb,
  score numeric(12, 3),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index scheduler_runs_schedule_idx on public.scheduler_runs (schedule_id, started_at desc);
create index scheduler_runs_organization_idx on public.scheduler_runs (organization_id);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) between 1 and 64),
  entity text not null check (char_length(entity) between 1 and 64),
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_organization_idx on public.audit_log (organization_id, created_at desc);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);

-- Shared updated_at trigger.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger organizations_set_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger memberships_set_updated_at before update on public.memberships
  for each row execute function public.set_updated_at();
create trigger invitations_set_updated_at before update on public.invitations
  for each row execute function public.set_updated_at();
create trigger buildings_set_updated_at before update on public.buildings
  for each row execute function public.set_updated_at();
create trigger rooms_set_updated_at before update on public.rooms
  for each row execute function public.set_updated_at();
create trigger doctors_set_updated_at before update on public.doctors
  for each row execute function public.set_updated_at();
create trigger student_groups_set_updated_at before update on public.student_groups
  for each row execute function public.set_updated_at();
create trigger students_set_updated_at before update on public.students
  for each row execute function public.set_updated_at();
create trigger courses_set_updated_at before update on public.courses
  for each row execute function public.set_updated_at();
create trigger sessions_set_updated_at before update on public.sessions
  for each row execute function public.set_updated_at();
create trigger time_config_set_updated_at before update on public.time_config
  for each row execute function public.set_updated_at();
create trigger exam_config_set_updated_at before update on public.exam_config
  for each row execute function public.set_updated_at();
create trigger constraints_set_updated_at before update on public.constraints
  for each row execute function public.set_updated_at();
create trigger schedules_set_updated_at before update on public.schedules
  for each row execute function public.set_updated_at();
