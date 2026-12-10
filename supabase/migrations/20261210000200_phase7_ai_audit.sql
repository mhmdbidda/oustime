-- Phase 7: AI audit logging.
-- audit_log has no direct authenticated insert policy (writes happen
-- through security-definer functions), so AI calls are recorded through
-- this narrow RPC. It accepts only whitelisted feature/status codes and
-- a caller-supplied metadata object that the server builds from counts
-- and enum codes only -- never API keys or personal data.

create or replace function public.log_ai_call(
  p_organization_id uuid,
  p_feature text,
  p_status text,
  p_model text,
  p_latency_ms integer,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_organization_id is null or not public.is_org_member(p_organization_id) then
    raise exception 'not_org_member' using errcode = '42501';
  end if;

  if p_feature not in ('nl_constraint', 'explain_narrative', 'conflict_advisor', 'chat', 'import_cleanup') then
    raise exception 'invalid_ai_feature' using errcode = '22023';
  end if;

  if p_status not in ('success', 'error', 'rate_limited', 'invalid_response', 'not_configured') then
    raise exception 'invalid_ai_status' using errcode = '22023';
  end if;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, metadata)
  values (
    p_organization_id,
    (select auth.uid()),
    'ai.call',
    'nvidia',
    null,
    coalesce(p_metadata, '{}'::jsonb)
      || jsonb_build_object(
        'feature', p_feature,
        'status', p_status,
        'model', nullif(btrim(coalesce(p_model, '')), ''),
        'latencyMs', greatest(coalesce(p_latency_ms, 0), 0)
      )
  );
end;
$$;

revoke all on function public.log_ai_call(uuid, text, text, text, integer, jsonb) from public;
grant execute on function public.log_ai_call(uuid, text, text, text, integer, jsonb) to authenticated;
