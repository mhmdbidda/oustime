-- Smart Scheduler: Phase 4 generation support.
-- schedule_entries.day must hold exam day offsets (0..n over a long exam
-- period), not only weekdays, so the check widens from 0..6 to 0..366.
-- Audit triggers record schedule and scheduler-run writes via the shared
-- audit_data_change() function from the data-management migration.

alter table public.schedule_entries
  drop constraint if exists schedule_entries_day_check;

alter table public.schedule_entries
  add constraint schedule_entries_day_check check (day between 0 and 366);

create index schedule_entries_schedule_slot_idx
  on public.schedule_entries (organization_id, schedule_id, day, period);

drop trigger if exists schedules_audit on public.schedules;
create trigger schedules_audit
  after insert or update or delete on public.schedules
  for each row execute function public.audit_data_change();

drop trigger if exists scheduler_runs_audit on public.scheduler_runs;
create trigger scheduler_runs_audit
  after insert or update or delete on public.scheduler_runs
  for each row execute function public.audit_data_change();
