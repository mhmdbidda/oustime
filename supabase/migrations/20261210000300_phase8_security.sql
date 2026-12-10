-- Phase 8: defense-in-depth tenant integrity + audit metadata hardening.
-- Existing migrations remain unchanged. This migration refuses to hide
-- pre-existing cross-organization references; inspect and repair them first.

CREATE OR REPLACE FUNCTION public.enforce_same_organization_reference()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_reference_id uuid;
  v_exists boolean;
BEGIN
  v_reference_id := nullif(to_jsonb(NEW) ->> TG_ARGV[1], '')::uuid;
  IF v_reference_id IS NULL THEN
    RETURN NEW;
  END IF;

  EXECUTE format(
    'SELECT EXISTS (SELECT 1 FROM public.%I WHERE id = $1 AND organization_id = $2)',
    TG_ARGV[0]
  )
  INTO v_exists
  USING v_reference_id, NEW.organization_id;

  IF NOT v_exists THEN
    RAISE EXCEPTION 'cross_organization_reference'
      USING ERRCODE = '42501', DETAIL = TG_TABLE_NAME || '.' || TG_ARGV[1];
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_same_organization_reference() FROM PUBLIC;

-- Existing references must already be tenant-local. The checks are intentionally
-- strict rather than silently deleting or rewriting another organization's data.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.rooms child JOIN public.buildings parent ON parent.id = child.building_id
    WHERE child.building_id IS NOT NULL AND parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: rooms.building_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.room_unavailability child JOIN public.rooms parent ON parent.id = child.room_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: room_unavailability.room_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.doctor_unavailability child JOIN public.doctors parent ON parent.id = child.doctor_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: doctor_unavailability.doctor_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.doctor_preferences child JOIN public.doctors parent ON parent.id = child.doctor_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: doctor_preferences.doctor_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.students child JOIN public.student_groups parent ON parent.id = child.group_id
    WHERE child.group_id IS NOT NULL AND parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: students.group_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.enrollments child JOIN public.courses parent ON parent.id = child.course_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: enrollments.course_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.enrollments child JOIN public.students parent ON parent.id = child.student_id
    WHERE child.student_id IS NOT NULL AND parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: enrollments.student_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.enrollments child JOIN public.student_groups parent ON parent.id = child.group_id
    WHERE child.group_id IS NOT NULL AND parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: enrollments.group_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.sessions child JOIN public.courses parent ON parent.id = child.course_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: sessions.course_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.sessions child JOIN public.doctors parent ON parent.id = child.doctor_id
    WHERE child.doctor_id IS NOT NULL AND parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: sessions.doctor_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.session_groups child JOIN public.sessions parent ON parent.id = child.session_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: session_groups.session_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.session_groups child JOIN public.student_groups parent ON parent.id = child.group_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: session_groups.group_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.schedules child JOIN public.schedules parent ON parent.id = child.parent_id
    WHERE child.parent_id IS NOT NULL AND parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: schedules.parent_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.schedule_entries child JOIN public.schedules parent ON parent.id = child.schedule_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: schedule_entries.schedule_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.schedule_entries child JOIN public.sessions parent ON parent.id = child.session_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: schedule_entries.session_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.schedule_entries child JOIN public.rooms parent ON parent.id = child.room_id
    WHERE child.room_id IS NOT NULL AND parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: schedule_entries.room_id'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.scheduler_runs child JOIN public.schedules parent ON parent.id = child.schedule_id
    WHERE parent.organization_id <> child.organization_id
  ) THEN RAISE EXCEPTION 'existing cross-organization reference: scheduler_runs.schedule_id'; END IF;
END;
$$;

CREATE TRIGGER rooms_building_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, building_id ON public.rooms
  FOR EACH ROW WHEN (NEW.building_id IS NOT NULL)
  EXECUTE FUNCTION public.enforce_same_organization_reference('buildings', 'building_id');

CREATE TRIGGER room_unavailability_room_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, room_id ON public.room_unavailability
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('rooms', 'room_id');

CREATE TRIGGER doctor_unavailability_doctor_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, doctor_id ON public.doctor_unavailability
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('doctors', 'doctor_id');

CREATE TRIGGER doctor_preferences_doctor_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, doctor_id ON public.doctor_preferences
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('doctors', 'doctor_id');

CREATE TRIGGER students_group_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, group_id ON public.students
  FOR EACH ROW WHEN (NEW.group_id IS NOT NULL)
  EXECUTE FUNCTION public.enforce_same_organization_reference('student_groups', 'group_id');

CREATE TRIGGER enrollments_course_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, course_id ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('courses', 'course_id');

CREATE TRIGGER enrollments_student_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, student_id ON public.enrollments
  FOR EACH ROW WHEN (NEW.student_id IS NOT NULL)
  EXECUTE FUNCTION public.enforce_same_organization_reference('students', 'student_id');

CREATE TRIGGER enrollments_group_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, group_id ON public.enrollments
  FOR EACH ROW WHEN (NEW.group_id IS NOT NULL)
  EXECUTE FUNCTION public.enforce_same_organization_reference('student_groups', 'group_id');

CREATE TRIGGER sessions_course_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, course_id ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('courses', 'course_id');

CREATE TRIGGER sessions_doctor_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, doctor_id ON public.sessions
  FOR EACH ROW WHEN (NEW.doctor_id IS NOT NULL)
  EXECUTE FUNCTION public.enforce_same_organization_reference('doctors', 'doctor_id');

CREATE TRIGGER session_groups_session_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, session_id ON public.session_groups
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('sessions', 'session_id');

CREATE TRIGGER session_groups_group_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, group_id ON public.session_groups
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('student_groups', 'group_id');

CREATE TRIGGER schedules_parent_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, parent_id ON public.schedules
  FOR EACH ROW WHEN (NEW.parent_id IS NOT NULL)
  EXECUTE FUNCTION public.enforce_same_organization_reference('schedules', 'parent_id');

CREATE TRIGGER schedule_entries_schedule_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, schedule_id ON public.schedule_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('schedules', 'schedule_id');

CREATE TRIGGER schedule_entries_session_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, session_id ON public.schedule_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('sessions', 'session_id');

CREATE TRIGGER schedule_entries_room_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, room_id ON public.schedule_entries
  FOR EACH ROW WHEN (NEW.room_id IS NOT NULL)
  EXECUTE FUNCTION public.enforce_same_organization_reference('rooms', 'room_id');

CREATE TRIGGER scheduler_runs_schedule_same_organization
  BEFORE INSERT OR UPDATE OF organization_id, schedule_id ON public.scheduler_runs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_organization_reference('schedules', 'schedule_id');

-- Scrub AI audit metadata at the database boundary as well as in application code.
CREATE OR REPLACE FUNCTION public.scrub_ai_audit_metadata()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_metadata jsonb;
BEGIN
  SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  INTO v_metadata
  FROM jsonb_each(coalesce(NEW.metadata, '{}'::jsonb))
  WHERE key IN (
    'proposalCount', 'resolvedCount', 'unresolvedCount', 'suggestionCount',
    'candidateCount', 'messageCount', 'toolCallCount', 'attempts', 'rowCount',
    'sampledRowCount', 'locale', 'entity', 'scheduleId', 'feature', 'status',
    'model', 'latencyMs'
  )
    AND jsonb_typeof(value) IN ('string', 'number', 'boolean');

  NEW.metadata := v_metadata;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.scrub_ai_audit_metadata() FROM PUBLIC;

CREATE TRIGGER audit_log_scrub_ai_metadata
  BEFORE INSERT ON public.audit_log
  FOR EACH ROW WHEN (NEW.entity = 'nvidia')
  EXECUTE FUNCTION public.scrub_ai_audit_metadata();
