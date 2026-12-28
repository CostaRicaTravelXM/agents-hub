-- Since when a report runs the way it does now. Changing its day or how often it goes out,
-- or switching it back on, starts it from that moment: a period that closed before is not
-- emailed. Written by the database, so every way of saving a report counts. Null: never changed.
alter table public.hub_report_schedules add column active_since timestamptz;

create function public.hub_report_schedules_active()
returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.enabled and not old.enabled) or new.frequency <> old.frequency or (new.frequency = 'weekly' and new.weekday <> old.weekday) then
    new.active_since := now();
  end if;
  return new;
end $$;
create trigger hub_report_schedules_active before update on public.hub_report_schedules
  for each row execute function public.hub_report_schedules_active();
