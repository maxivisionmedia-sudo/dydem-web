-- The rubro screens need links between visible activities, not Gantt administration.
create or replace function public.dydem_activity_predecessor_links()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with visible as materialized (
    select a.id from public.activities a
    where a.deleted_at is null and public.dydem_has_project_access(a.project_id)
  )
  select coalesce(jsonb_object_agg(c.activity_id::text,
    jsonb_build_object('ids', links.ids, 'unavailable', links.unavailable)), '{}'::jsonb)
  from public.dydem_critical_config c
  join visible owner_activity on owner_activity.id = c.activity_id
  cross join lateral (
    select coalesce(jsonb_agg(v.id order by p.seq) filter (where v.id is not null), '[]'::jsonb) as ids,
           coalesce(bool_or(v.id is null), false) as unavailable
    from unnest(c.predecessors) with ordinality p(id,seq)
    left join visible v on v.id = p.id
  ) links
$$;
revoke all on function public.dydem_activity_predecessor_links() from public, anon;
grant execute on function public.dydem_activity_predecessor_links() to authenticated;
