create table dydem_private.pre_flex_d09711d (kind text not null, item text not null, snapshot jsonb not null, saved_at timestamptz not null default now(), primary key(kind,item));
revoke all on dydem_private.pre_flex_d09711d from public, anon, authenticated;
insert into dydem_private.pre_flex_d09711d(kind,item,snapshot)
select 'activity',id::text,to_jsonb(a) from public.activities a
union all select 'dependency',activity_id::text,to_jsonb(c) from public.dydem_critical_config c
union all select 'plan',kind||'/'||key,to_jsonb(p) from public.dydem_plan_records p
union all select 'function',p.oid::regprocedure::text,to_jsonb(pg_get_functiondef(p.oid)) from pg_proc p where p.oid in ('dydem_private.guard_activity_deadline()'::regprocedure,'dydem_private.guard_proposal_intervals()'::regprocedure,'dydem_private.check_fs_dates()'::regprocedure);
