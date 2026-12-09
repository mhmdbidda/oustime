-- Smart Scheduler: RLS helpers, onboarding and invitation RPCs, audit triggers.

-- ---------------------------------------------------------------------------
-- Access helpers (security definer avoids recursive membership policies)
-- ---------------------------------------------------------------------------

create or replace function public.is_org_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = p_organization_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_org_role(
  p_organization_id uuid,
  p_roles public.member_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = p_organization_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

create or replace function public.shares_organization_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs
      on theirs.organization_id = mine.organization_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = p_user_id
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.has_org_role(uuid, public.member_role[]) from public;
revoke all on function public.shares_organization_with(uuid) from public;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, public.member_role[]) to authenticated;
grant execute on function public.shares_organization_with(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- New auth user -> profile
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name text;
  v_locale text;
begin
  v_full_name := nullif(trim(coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    ''
  )), '');

  if v_full_name is not null and char_length(v_full_name) > 120 then
    v_full_name := left(v_full_name, 120);
  end if;

  if v_full_name is not null and char_length(v_full_name) < 2 then
    v_full_name := null;
  end if;

  v_locale := case
    when new.raw_user_meta_data ->> 'locale' = 'ar' then 'ar'
    else 'en'
  end;

  insert into public.profiles (id, full_name, locale)
  values (new.id, v_full_name, v_locale)
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Last-admin protection
-- ---------------------------------------------------------------------------

create or replace function public.protect_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_count integer;
begin
  if tg_op = 'DELETE' then
    if old.role = 'admin' then
      select count(*) into v_admin_count
      from public.memberships
      where organization_id = old.organization_id
        and role = 'admin';

      if v_admin_count <= 1 then
        raise exception 'last_admin';
      end if;
    end if;
    return old;
  end if;

  if old.role = 'admin' and new.role <> 'admin' then
    select count(*) into v_admin_count
    from public.memberships
    where organization_id = old.organization_id
      and role = 'admin';

    if v_admin_count <= 1 then
      raise exception 'last_admin';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.protect_last_admin() from public;

create trigger memberships_protect_last_admin
  before update of role or delete on public.memberships
  for each row execute function public.protect_last_admin();

-- ---------------------------------------------------------------------------
-- Audit triggers
-- ---------------------------------------------------------------------------

create or replace function public.audit_membership_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
  v_role public.member_role;
  v_action text;
begin
  if tg_op = 'DELETE' then
    v_org := old.organization_id;
    v_id := old.id;
    v_role := old.role;
    v_action := 'membership.removed';
  elsif tg_op = 'INSERT' then
    v_org := new.organization_id;
    v_id := new.id;
    v_role := new.role;
    v_action := 'membership.added';
  else
    v_org := new.organization_id;
    v_id := new.id;
    v_role := new.role;
    v_action := 'membership.role_changed';
  end if;

  if exists (select 1 from public.organizations where id = v_org) then
    insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
    values (
      v_org,
      (select auth.uid()),
      v_action,
      'membership',
      v_id,
      jsonb_build_object('role', v_role)
    );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.audit_membership_change() from public;

create trigger memberships_audit
  after insert or update or delete on public.memberships
  for each row execute function public.audit_membership_change();

create or replace function public.audit_invitation_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
  v_status public.invitation_status;
  v_action text;
begin
  if tg_op = 'DELETE' then
    v_org := old.organization_id;
    v_id := old.id;
    v_status := old.status;
    v_action := 'invitation.deleted';
  elsif tg_op = 'INSERT' then
    v_org := new.organization_id;
    v_id := new.id;
    v_status := new.status;
    v_action := 'invitation.created';
  else
    v_org := new.organization_id;
    v_id := new.id;
    v_status := new.status;
    v_action := 'invitation.' || new.status::text;
  end if;

  if exists (select 1 from public.organizations where id = v_org) then
    insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
    values (
      v_org,
      (select auth.uid()),
      v_action,
      'invitation',
      v_id,
      jsonb_build_object('status', v_status)
    );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.audit_invitation_change() from public;

create trigger invitations_audit
  after insert or update or delete on public.invitations
  for each row execute function public.audit_invitation_change();

-- ---------------------------------------------------------------------------
-- Onboarding RPC
-- ---------------------------------------------------------------------------

create or replace function public.create_organization(
  p_name text,
  p_name_ar text,
  p_slug text,
  p_locale text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_org_id uuid;
  v_name text := trim(coalesce(p_name, ''));
  v_name_ar text := nullif(trim(coalesce(p_name_ar, '')), '');
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_locale text := case when p_locale = 'ar' then 'ar' else 'en' end;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 160 then
    raise exception 'invalid_name';
  end if;

  if v_name_ar is not null and char_length(v_name_ar) > 160 then
    raise exception 'invalid_name';
  end if;

  if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or char_length(v_slug) < 3 or char_length(v_slug) > 50 then
    raise exception 'invalid_slug';
  end if;

  insert into public.organizations (name, name_ar, slug, primary_locale, created_by)
  values (v_name, v_name_ar, v_slug, v_locale, v_user)
  returning id into v_org_id;

  insert into public.memberships (organization_id, user_id, role)
  values (v_org_id, v_user, 'admin');

  insert into public.time_config (organization_id)
  values (v_org_id);

  insert into public.exam_config (organization_id, start_date, end_date)
  values (v_org_id, current_date, current_date + 14);

  insert into public.profiles (id, full_name, locale, active_organization_id)
  select
    v_user,
    nullif(trim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')), ''),
    v_locale,
    v_org_id
  from auth.users u
  where u.id = v_user
  on conflict (id) do update
    set active_organization_id = excluded.active_organization_id,
        locale = excluded.locale;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    v_org_id,
    v_user,
    'organization.created',
    'organization',
    v_org_id,
    jsonb_build_object('slug', v_slug, 'locale', v_locale)
  );

  return v_org_id;

exception
  when unique_violation then
    raise exception 'slug_taken';
end;
$$;

revoke all on function public.create_organization(text, text, text, text) from public;
grant execute on function public.create_organization(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Invitation acceptance RPC
-- ---------------------------------------------------------------------------

create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_invite public.invitations%rowtype;
  v_org_id uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  if p_token is null or char_length(trim(p_token)) < 16 then
    raise exception 'invalid_invite';
  end if;

  select email into v_email
  from auth.users
  where id = v_user;

  select * into v_invite
  from public.invitations
  where token = trim(p_token)
  for update;

  if v_invite.id is null then
    raise exception 'invalid_invite';
  end if;

  if v_invite.status = 'revoked' then
    raise exception 'invite_revoked';
  end if;

  if v_invite.status = 'accepted' then
    if v_invite.accepted_by = v_user then
      return v_invite.organization_id;
    end if;
    raise exception 'invite_used';
  end if;

  if v_invite.status = 'expired' or v_invite.expires_at < now() then
    raise exception 'invite_expired';
  end if;

  if lower(coalesce(v_email, '')) <> lower(v_invite.email) then
    raise exception 'invite_email_mismatch';
  end if;

  insert into public.memberships (organization_id, user_id, role)
  values (v_invite.organization_id, v_user, v_invite.role)
  on conflict (organization_id, user_id) do nothing;

  update public.invitations
  set status = 'accepted',
      accepted_at = now(),
      accepted_by = v_user
  where id = v_invite.id;

  update public.profiles
  set active_organization_id = v_invite.organization_id
  where id = v_user;

  v_org_id := v_invite.organization_id;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    v_org_id,
    v_user,
    'invitation.accepted',
    'invitation',
    v_invite.id,
    jsonb_build_object('role', v_invite.role)
  );

  return v_org_id;
end;
$$;

revoke all on function public.accept_invitation(text) from public;
grant execute on function public.accept_invitation(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.buildings enable row level security;
alter table public.rooms enable row level security;
alter table public.room_unavailability enable row level security;
alter table public.doctors enable row level security;
alter table public.doctor_unavailability enable row level security;
alter table public.doctor_preferences enable row level security;
alter table public.student_groups enable row level security;
alter table public.students enable row level security;
alter table public.courses enable row level security;
alter table public.enrollments enable row level security;
alter table public.sessions enable row level security;
alter table public.session_groups enable row level security;
alter table public.time_config enable row level security;
alter table public.exam_config enable row level security;
alter table public.constraints enable row level security;
alter table public.schedules enable row level security;
alter table public.schedule_entries enable row level security;
alter table public.scheduler_runs enable row level security;
alter table public.audit_log enable row level security;

-- Organizations: members read; admins update. Creation only through RPC.
create policy "organizations_select_members"
  on public.organizations for select to authenticated
  using (public.is_org_member(id));

create policy "organizations_update_admins"
  on public.organizations for update to authenticated
  using (public.has_org_role(id, array['admin']::public.member_role[]))
  with check (public.has_org_role(id, array['admin']::public.member_role[]));

-- Profiles: own row plus teammates in shared organizations.
create policy "profiles_select_self_or_teammates"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or public.shares_organization_with(id)
  );

create policy "profiles_insert_self"
  on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));

create policy "profiles_update_self"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (
    id = (select auth.uid())
    and (
      active_organization_id is null
      or public.is_org_member(active_organization_id)
    )
  );

-- Memberships: visible to the user and to teammates; managed by admins.
create policy "memberships_select_own_or_teammates"
  on public.memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_org_member(organization_id)
  );

create policy "memberships_insert_admins"
  on public.memberships for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin']::public.member_role[]));

create policy "memberships_update_admins"
  on public.memberships for update to authenticated
  using (public.has_org_role(organization_id, array['admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin']::public.member_role[]));

create policy "memberships_delete_admins"
  on public.memberships for delete to authenticated
  using (public.has_org_role(organization_id, array['admin']::public.member_role[]));

-- Invitations: admins and schedulers create; schedulers cannot invite admins.
create policy "invitations_select_managers"
  on public.invitations for select to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "invitations_insert_managers"
  on public.invitations for insert to authenticated
  with check (
    public.has_org_role(organization_id, array['admin']::public.member_role[])
    or (
      public.has_org_role(organization_id, array['scheduler']::public.member_role[])
      and role <> 'admin'
    )
  );

create policy "invitations_update_admins"
  on public.invitations for update to authenticated
  using (public.has_org_role(organization_id, array['admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin']::public.member_role[]));

create policy "invitations_delete_admins"
  on public.invitations for delete to authenticated
  using (public.has_org_role(organization_id, array['admin']::public.member_role[]));

-- Generic operational tables:
-- members read; admins and schedulers write.
create policy "buildings_select_members" on public.buildings for select to authenticated
  using (public.is_org_member(organization_id));
create policy "buildings_insert_editors" on public.buildings for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "buildings_update_editors" on public.buildings for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "buildings_delete_editors" on public.buildings for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "rooms_select_members" on public.rooms for select to authenticated
  using (public.is_org_member(organization_id));
create policy "rooms_insert_editors" on public.rooms for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "rooms_update_editors" on public.rooms for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "rooms_delete_editors" on public.rooms for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "room_unavailability_select_members" on public.room_unavailability for select to authenticated
  using (public.is_org_member(organization_id));
create policy "room_unavailability_insert_editors" on public.room_unavailability for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "room_unavailability_update_editors" on public.room_unavailability for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "room_unavailability_delete_editors" on public.room_unavailability for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "doctors_select_members" on public.doctors for select to authenticated
  using (public.is_org_member(organization_id));
create policy "doctors_insert_editors" on public.doctors for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "doctors_update_editors" on public.doctors for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "doctors_delete_editors" on public.doctors for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "doctor_unavailability_select_members" on public.doctor_unavailability for select to authenticated
  using (public.is_org_member(organization_id));
create policy "doctor_unavailability_insert_editors" on public.doctor_unavailability for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "doctor_unavailability_update_editors" on public.doctor_unavailability for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "doctor_unavailability_delete_editors" on public.doctor_unavailability for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "doctor_preferences_select_members" on public.doctor_preferences for select to authenticated
  using (public.is_org_member(organization_id));
create policy "doctor_preferences_insert_editors" on public.doctor_preferences for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "doctor_preferences_update_editors" on public.doctor_preferences for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "doctor_preferences_delete_editors" on public.doctor_preferences for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "student_groups_select_members" on public.student_groups for select to authenticated
  using (public.is_org_member(organization_id));
create policy "student_groups_insert_editors" on public.student_groups for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "student_groups_update_editors" on public.student_groups for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "student_groups_delete_editors" on public.student_groups for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "students_select_members" on public.students for select to authenticated
  using (public.is_org_member(organization_id));
create policy "students_insert_editors" on public.students for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "students_update_editors" on public.students for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "students_delete_editors" on public.students for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "courses_select_members" on public.courses for select to authenticated
  using (public.is_org_member(organization_id));
create policy "courses_insert_editors" on public.courses for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "courses_update_editors" on public.courses for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "courses_delete_editors" on public.courses for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "enrollments_select_members" on public.enrollments for select to authenticated
  using (public.is_org_member(organization_id));
create policy "enrollments_insert_editors" on public.enrollments for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "enrollments_update_editors" on public.enrollments for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "enrollments_delete_editors" on public.enrollments for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "sessions_select_members" on public.sessions for select to authenticated
  using (public.is_org_member(organization_id));
create policy "sessions_insert_editors" on public.sessions for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "sessions_update_editors" on public.sessions for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "sessions_delete_editors" on public.sessions for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "session_groups_select_members" on public.session_groups for select to authenticated
  using (public.is_org_member(organization_id));
create policy "session_groups_insert_editors" on public.session_groups for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "session_groups_update_editors" on public.session_groups for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "session_groups_delete_editors" on public.session_groups for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "time_config_select_members" on public.time_config for select to authenticated
  using (public.is_org_member(organization_id));
create policy "time_config_insert_editors" on public.time_config for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "time_config_update_editors" on public.time_config for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "time_config_delete_editors" on public.time_config for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "exam_config_select_members" on public.exam_config for select to authenticated
  using (public.is_org_member(organization_id));
create policy "exam_config_insert_editors" on public.exam_config for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "exam_config_update_editors" on public.exam_config for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "exam_config_delete_editors" on public.exam_config for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "constraints_select_members" on public.constraints for select to authenticated
  using (public.is_org_member(organization_id));
create policy "constraints_insert_editors" on public.constraints for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "constraints_update_editors" on public.constraints for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "constraints_delete_editors" on public.constraints for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "schedules_select_members" on public.schedules for select to authenticated
  using (public.is_org_member(organization_id));
create policy "schedules_insert_editors" on public.schedules for insert to authenticated
  with check (
    public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[])
    and created_by = (select auth.uid())
  );
create policy "schedules_update_editors" on public.schedules for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "schedules_delete_editors" on public.schedules for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "schedule_entries_select_members" on public.schedule_entries for select to authenticated
  using (public.is_org_member(organization_id));
create policy "schedule_entries_insert_editors" on public.schedule_entries for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "schedule_entries_update_editors" on public.schedule_entries for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "schedule_entries_delete_editors" on public.schedule_entries for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

create policy "scheduler_runs_select_members" on public.scheduler_runs for select to authenticated
  using (public.is_org_member(organization_id));
create policy "scheduler_runs_insert_editors" on public.scheduler_runs for insert to authenticated
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "scheduler_runs_update_editors" on public.scheduler_runs for update to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));
create policy "scheduler_runs_delete_editors" on public.scheduler_runs for delete to authenticated
  using (public.has_org_role(organization_id, array['admin', 'scheduler']::public.member_role[]));

-- Audit log: administrators can read. Writes happen through security definer functions only.
create policy "audit_log_select_admins" on public.audit_log for select to authenticated
  using (
    organization_id is not null
    and public.has_org_role(organization_id, array['admin']::public.member_role[])
  );

-- Realtime for collaborative screens (used from Phase 5).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      execute 'alter publication supabase_realtime add table public.schedules';
    exception when duplicate_object then null;
    end;
    begin
      execute 'alter publication supabase_realtime add table public.schedule_entries';
    exception when duplicate_object then null;
    end;
    begin
      execute 'alter publication supabase_realtime add table public.memberships';
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;
