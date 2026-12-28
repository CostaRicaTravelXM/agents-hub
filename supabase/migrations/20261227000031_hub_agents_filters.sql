-- The filters of Admin > Agents, answered by the database for any number of people. "owed" is
-- also what the advisor's own page reads, so the list and the page follow one rule: a profile the
-- team verified by hand, or one Zoho already had, owes Zoho nothing.
create or replace view public.agent_summary with (security_invoker = true) as
 SELECT id,
    email,
    full_name,
    company,
    country,
    role,
    created_at,
    last_seen_at,
    onboarded_at,
    ( SELECT count(*) AS count
           FROM enrollments e
          WHERE e.user_id = p.id) AS enrollments,
    ( SELECT count(*) AS count
           FROM enrollments e
          WHERE e.user_id = p.id AND e.completed_at IS NOT NULL) AS completed_courses,
    ( SELECT count(*) AS count
           FROM certificates c
          WHERE c.user_id = p.id) AS certificates,
    ( SELECT COALESCE(sum(t.seconds), 0::bigint) AS "coalesce"
           FROM learning_time_daily t
          WHERE t.user_id = p.id) AS learning_seconds,
    ( SELECT COALESCE(round(avg(e.progress_pct), 1), 0::numeric) AS "coalesce"
           FROM enrollments e
          WHERE e.user_id = p.id) AS avg_progress,
    ( SELECT max(e.last_activity_at) AS max
           FROM enrollments e
          WHERE e.user_id = p.id) AS last_activity_at,
    (id IN (SELECT hub_unconfirmed_signups())) AS unconfirmed_signup,
    EXISTS (SELECT 1 FROM hub_advisor_intake i WHERE i.user_id = p.id AND i.has_client_now) AS has_client_now,
    EXISTS (SELECT 1 FROM hub_advisor_intake i WHERE i.user_id = p.id AND i.sold_costa_rica IN ('few', 'regularly')) AS sold_before,
    EXISTS (SELECT 1 FROM hub_crm_leads l WHERE l.user_id = p.id AND l.sent_at IS NULL) AS signup_owed,
    EXISTS (SELECT 1 FROM agent_verifications v WHERE v.user_id = p.id AND v.status = 'approved' AND v.crm_synced_at IS NULL
              AND COALESCE(v.completed_via, '') NOT IN ('crm', 'staff')) AS profile_owed
   FROM profiles p;

-- Inside (select ...) these ask once per query, not once per advisor. The answers are the same.
alter policy hub_advisor_intake_read on public.hub_advisor_intake
  using (user_id = (select auth.uid()) or (select public.is_staff()) or (select public.has_permission('agents', 'read')) or (select public.has_permission('quotes', 'read')));
alter policy hub_crm_leads_staff_read on public.hub_crm_leads using ((select public.has_permission('agents', 'read')));

-- A role made in Admin > Roles that may open Agents or Quotes sees the real profile status and
-- the business logo. Before, only the two built-in roles did and the others read "Not completed".
alter policy agent_verifications_read on public.agent_verifications
  using (user_id = (select auth.uid()) or (select public.has_permission('agents', 'read')) or (select public.has_permission('quotes', 'read')));
alter policy agent_logos_read on storage.objects
  using (bucket_id = 'agent-logos' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.has_permission('agents', 'read')) or (select public.has_permission('quotes', 'read'))));
