-- Storage buckets used by organization branding and member avatars.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 5242880, array['image/png', 'image/jpeg', 'image/webp']),
  ('organization-logos', 'organization-logos', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars_public_read"
  on storage.objects for select
  using (bucket_id = 'avatars');

create policy "avatars_owner_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy "avatars_owner_update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy "avatars_owner_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy "organization_logos_public_read"
  on storage.objects for select
  using (bucket_id = 'organization-logos');

create policy "organization_logos_admin_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'organization-logos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.has_org_role(
      ((storage.foldername(name))[1])::uuid,
      array['admin']::public.member_role[]
    )
  );

create policy "organization_logos_admin_update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'organization-logos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.has_org_role(
      ((storage.foldername(name))[1])::uuid,
      array['admin']::public.member_role[]
    )
  )
  with check (
    bucket_id = 'organization-logos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.has_org_role(
      ((storage.foldername(name))[1])::uuid,
      array['admin']::public.member_role[]
    )
  );

create policy "organization_logos_admin_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'organization-logos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.has_org_role(
      ((storage.foldername(name))[1])::uuid,
      array['admin']::public.member_role[]
    )
  );
