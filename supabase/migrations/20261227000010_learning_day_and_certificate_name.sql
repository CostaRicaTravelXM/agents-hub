-- * The learning day is Costa Rica's, like every other day in the Hub: what an advisor
--   studied after 6pm there used to count for the next day (and the next week on Sundays).
-- * A certificate shows the advisor's name as it is today, on the verify page and the PDF
--   (owner's decision, Dec 2026). The stored rows stay as they were issued; that name is
--   used when the profile is gone or has no name. The same columns as before go out.
-- Both functions keep their arguments and results, so the code already live keeps working.
CREATE OR REPLACE FUNCTION public.record_progress(p_lesson uuid, p_position_seconds integer DEFAULT 0, p_watch_pct numeric DEFAULT 0, p_seconds_delta integer DEFAULT 0)
 RETURNS TABLE(status progress_status, watch_pct numeric, just_completed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  l public.lessons;
  lp public.lesson_progress;
  was_completed boolean;
  new_pct numeric;
begin
  l := public.assert_lesson_available(p_lesson);
  perform public.ensure_enrollment(auth.uid(), l.course_id);

  select * into lp from public.lesson_progress where user_id = auth.uid() and lesson_id = l.id;
  was_completed := coalesce(lp.status = 'completed', false);
  new_pct := greatest(coalesce(lp.watch_pct, 0), least(100, greatest(0, coalesce(p_watch_pct, 0))));

  insert into public.lesson_progress as t (
    user_id, lesson_id, course_id, status, watch_pct, seconds_spent, last_position_seconds, completed_at
  ) values (
    auth.uid(), l.id, l.course_id,
    (case when l.type = 'video' and new_pct >= l.required_completion_pct then 'completed' else 'in_progress' end)::public.progress_status,
    new_pct,
    least(greatest(coalesce(p_seconds_delta, 0), 0), 120),
    greatest(coalesce(p_position_seconds, 0), 0),
    case when l.type = 'video' and new_pct >= l.required_completion_pct then now() end
  )
  on conflict (user_id, lesson_id) do update set
    watch_pct = new_pct,
    seconds_spent = t.seconds_spent + least(greatest(coalesce(p_seconds_delta, 0), 0), 120),
    last_position_seconds = greatest(coalesce(p_position_seconds, 0), 0),
    status = case
      when t.status = 'completed' then 'completed'::public.progress_status
      when l.type = 'video' and new_pct >= l.required_completion_pct then 'completed'::public.progress_status
      else 'in_progress'::public.progress_status
    end,
    completed_at = case
      when t.completed_at is not null then t.completed_at
      when l.type = 'video' and new_pct >= l.required_completion_pct then now()
    end,
    updated_at = now()
  returning * into lp;

  update public.enrollments
     set started_at = coalesce(started_at, now()), last_lesson_id = l.id, last_activity_at = now()
   where user_id = auth.uid() and course_id = l.course_id;

  if coalesce(p_seconds_delta, 0) > 0 then
    insert into public.learning_time_daily as d (user_id, course_id, day, seconds)
    values (auth.uid(), l.course_id, public.hub_today(), least(p_seconds_delta, 120))
    on conflict (user_id, course_id, day) do update set seconds = d.seconds + least(p_seconds_delta, 120);
  end if;

  if lp.status = 'completed' and not was_completed then
    insert into public.learning_events (user_id, course_id, lesson_id, event, payload)
    values (auth.uid(), l.course_id, l.id, 'lesson_complete', jsonb_build_object('watch_pct', new_pct));
  end if;

  return query select lp.status, lp.watch_pct, (lp.status = 'completed' and not was_completed);
end $function$
;

CREATE OR REPLACE FUNCTION public.verify_certificate(p_code text)
 RETURNS TABLE(code text, recipient_name text, course_title text, issued_at timestamp with time zone, course_slug text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select c.code, coalesce(nullif(trim(p.full_name), ''), c.recipient_name), c.course_title, c.issued_at, co.slug
  from public.certificates c
  join public.courses co on co.id = c.course_id
  left join public.profiles p on p.id = c.user_id
  where c.code = upper(trim(p_code));
$function$;
