-- * Two submits at the same moment both passed the "attempts left" check: they now go one by one.
-- * While the answers are hidden, the explanation of a wrong answer gave the right one away to
--   anyone reading the response. The page never showed it, so nothing changes on screen.
CREATE OR REPLACE FUNCTION public.submit_quiz(p_lesson uuid, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  l public.lessons;
  q public.quizzes;
  used int;
  total int;
  right_count int := 0;
  score numeric;
  did_pass boolean;
  reveal boolean;
  results jsonb := '[]'::jsonb;
  rec record;
  given jsonb;
  is_right boolean;
  already_passed boolean;
begin
  l := public.assert_lesson_available(p_lesson);
  select * into q from public.quizzes where lesson_id = l.id;
  if q.id is null then
    raise exception 'Quiz not found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('quiz:' || q.id || ':' || auth.uid(), 0));
  select count(*), coalesce(bool_or(passed), false) into used, already_passed
    from public.quiz_attempts where quiz_id = q.id and user_id = auth.uid();
  if q.max_attempts is not null and used >= q.max_attempts and not public.is_staff() then
    raise exception 'No attempts left for this quiz' using errcode = '42501';
  end if;

  select count(*) into total from public.quiz_questions where quiz_id = q.id;
  if total = 0 then
    raise exception 'This quiz has no questions yet' using errcode = 'P0002';
  end if;

  for rec in select * from public.quiz_questions where quiz_id = q.id order by sort_order loop
    given := coalesce(p_answers -> rec.id::text, '[]'::jsonb);
    if jsonb_typeof(given) <> 'array' then
      given := jsonb_build_array(given);
    end if;
    is_right := (
      select coalesce(array_agg(x order by x), '{}') from jsonb_array_elements_text(given) x
    ) = (
      select coalesce(array_agg(x order by x), '{}') from jsonb_array_elements_text(rec.correct) x
    );
    if is_right then
      right_count := right_count + 1;
    end if;
    results := results || jsonb_build_object(
      'question_id', rec.id, 'correct', is_right, 'given', given,
      'correct_options', rec.correct, 'explanation', rec.explanation
    );
  end loop;

  score := round(right_count::numeric * 100 / total, 2);
  did_pass := score >= q.passing_score;
  reveal := did_pass or (q.max_attempts is not null and used + 1 >= q.max_attempts);

  insert into public.quiz_attempts (user_id, quiz_id, answers, score, passed)
  values (auth.uid(), q.id, p_answers, score, did_pass);

  perform public.ensure_enrollment(auth.uid(), l.course_id);
  insert into public.learning_events (user_id, course_id, lesson_id, event, payload)
  values (auth.uid(), l.course_id, l.id, 'quiz_submit', jsonb_build_object('score', score, 'passed', did_pass));

  if did_pass then
    insert into public.lesson_progress as t (user_id, lesson_id, course_id, status, watch_pct, completed_at)
    values (auth.uid(), l.id, l.course_id, 'completed', 100, now())
    on conflict (user_id, lesson_id) do update set
      status = 'completed', completed_at = coalesce(t.completed_at, now()), updated_at = now();
    if not already_passed then
      insert into public.learning_events (user_id, course_id, lesson_id, event)
      values (auth.uid(), l.course_id, l.id, 'lesson_complete');
    end if;
  else
    insert into public.lesson_progress (user_id, lesson_id, course_id, status)
    values (auth.uid(), l.id, l.course_id, 'in_progress')
    on conflict (user_id, lesson_id) do update set updated_at = now();
  end if;

  update public.enrollments
     set started_at = coalesce(started_at, now()), last_lesson_id = l.id, last_activity_at = now()
   where user_id = auth.uid() and course_id = l.course_id;

  -- Hide the answer key until the learner passes or runs out of attempts.
  if not reveal then
    results := (
      select coalesce(jsonb_agg(case when (r ->> 'correct')::boolean then r - 'correct_options' else r - 'correct_options' - 'explanation' end), '[]'::jsonb) from jsonb_array_elements(results) r
    );
  end if;

  return jsonb_build_object(
    'score', score,
    'passed', did_pass,
    'passing_score', q.passing_score,
    'attempts_used', used + 1,
    'max_attempts', q.max_attempts,
    'revealed', reveal,
    'results', results
  );
end $function$;
