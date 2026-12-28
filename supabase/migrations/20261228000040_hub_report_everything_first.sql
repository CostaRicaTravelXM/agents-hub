-- The first email of a report covers everything since the Hub opened; the ones after it
-- cover only their own period. The Hub switches this off once that first email is sent.
-- Additive only.
alter table public.hub_report_schedules add column everything_next boolean not null default true;
