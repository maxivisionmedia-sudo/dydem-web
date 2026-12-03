-- The authoritative dependency configuration supersedes both legacy activity links.
create view dydem_private.fs_edges as
 with live as (select id,data from public.activities where deleted_at is null),
 edges as (
  select c.activity_id child,p.id parent from public.dydem_critical_config c cross join lateral unnest(c.predecessors) p(id)
  union select a.id,b.id from live a join live b on a.id<>b.id and (a.data->>'after'=b.id::text or b.data->>'before'=a.id::text)
   where not exists(select from public.dydem_critical_config c where c.activity_id=a.id)
 )
 select e.child,e.parent,coalesce((a.data#>>array['fieldPlan','rules',e.parent::text,'lag'])::integer,0) lag
 from edges e join live a on a.id=e.child join live b on b.id=e.parent
 where coalesce(a.data#>>array['fieldPlan','rules',e.parent::text,'type'],'FS')='FS';
revoke all on dydem_private.fs_edges from public,anon,authenticated;

create function dydem_private.fs_windows(d jsonb) returns table(num integer,starts date,ends date)
language sql immutable set search_path='' as $$
 select 1,nullif(d->>'start','')::date,nullif(d->>'end','')::date
 union all
 select k::integer+1,coalesce(nullif(d->'proposalStarts'->>(k::integer-1),''),nullif(d->>'start',''))::date,v::date
 from jsonb_array_elements_text(case when nullif(d->>'revisedEnd','') is null then '[]'::jsonb
      else jsonb_build_array(d->>'revisedEnd')||coalesce(d->'additionalEnds','[]') end) with ordinality p(v,k)
$$;
create function dydem_private.fs_finish(d jsonb,today date) returns date
language sql immutable set search_path='' as $$
 select coalesce(
  case when nullif(d->>'workCompletedDate','')::date<=today then (d->>'workCompletedDate')::date end,
  case when d->'steps'->>6='true' and nullif(d->>'completedDate','')::date<=today then (d->>'completedDate')::date end,
  case when d#>>'{fieldPlan,milestone}'='true' then coalesce(w.starts,nullif(d#>>'{fieldPlan,target}','')::date,w.ends) else w.ends end)
 from dydem_private.fs_windows(d) w order by num desc limit 1
$$;
create function dydem_private.fs_release(finish date,lag_days integer,is_natural boolean,cal jsonb) returns date
language plpgsql immutable set search_path='' as $$
declare remaining integer:=greatest(0,lag_days)+1; day date:=finish;
begin
 if day is null then return null;end if;
 if is_natural or cal is null then return day+remaining;end if;
 while remaining>0 loop
  day:=day+1;
  if (cal->'week') @> jsonb_build_array(extract(dow from day)::integer) and not coalesce(cal->'closed' ? day::text,false) then remaining:=remaining-1;end if;
 end loop;
 return day;
end $$;

create function dydem_private.fs_check_start(child_id bigint,proposed date,today date)
returns void language plpgsql set search_path='' as $$
declare lim record;
begin
 if proposed is null then return;end if;
 select coalesce(nullif(child.data->>'annex',''),'#'||child.id) child_name,
        coalesce(nullif(parent.data->>'annex',''),'#'||parent.id) parent_name,
        dydem_private.fs_release(dydem_private.fs_finish(parent.data,today),e.lag,
           coalesce((child.data#>>'{fieldPlan,natural}')::boolean,false),
           (select payload from public.dydem_plan_records where kind='calendar' order by key limit 1)) first_day
 into lim from dydem_private.fs_edges e join public.activities parent on parent.id=e.parent
 join public.activities child on child.id=e.child where e.child=child_id
 order by first_day desc nulls first,e.parent limit 1;
 if not found then return;end if;
 if lim.first_day is null then raise exception 'Antes de programar %, registra el fin de su predecesora %.',lim.child_name,lim.parent_name using errcode='23514';end if;
 if proposed<lim.first_day then raise exception 'La actividad % puede iniciar a partir del % por su predecesora %. Ajusta la propuesta vigente de la sucesora.',lim.child_name,to_char(lim.first_day,'DD/MM/YYYY'),lim.parent_name using errcode='23514';end if;
end $$;

-- Validate the final graph after an RPC has written both the links and their types.
-- Check new intervals independently of their number, so deleting a historical entry
-- does not revalidate its untouched neighbours against today's dependencies.
create function dydem_private.check_fs_dates() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 today date:=(statement_timestamp() at time zone 'America/Mexico_City')::date;
 prior jsonb; d jsonb; subject bigint; targets bigint[]:='{}';
 changed_window record; child record; all_children boolean:=false; check_own boolean:=false;
begin
 if tg_table_name='dydem_plan_records' then
  if coalesce(new.kind,old.kind)<>'calendar' then return null;end if;
  all_children:=true;
 elsif tg_table_name='dydem_critical_config' then
  subject:=coalesce(new.activity_id,old.activity_id);check_own:=true;
 else
  subject:=coalesce(new.id,old.id);
  prior:=case when tg_op='INSERT' then '{}'::jsonb else old.data end;
  d:=case when tg_op='DELETE' then '{}'::jsonb else new.data end;
  if tg_op='UPDATE' and old.deleted_at is not distinct from new.deleted_at and
   (prior->'start',prior->'end',prior->'revisedEnd',prior->'additionalEnds',prior->'proposalStarts',prior->'before',prior->'after',prior->'workCompletedDate',prior->'completedDate',prior->'steps'->6,prior#>'{fieldPlan,rules}',prior#>'{fieldPlan,natural}',prior#>'{fieldPlan,milestone}',prior#>'{fieldPlan,target}')
   is not distinct from
   (d->'start',d->'end',d->'revisedEnd',d->'additionalEnds',d->'proposalStarts',d->'before',d->'after',d->'workCompletedDate',d->'completedDate',d->'steps'->6,d#>'{fieldPlan,rules}',d#>'{fieldPlan,natural}',d#>'{fieldPlan,milestone}',d#>'{fieldPlan,target}') then return null;end if;
 end if;
 perform pg_advisory_xact_lock(7112026,42);
 if tg_table_name='activities' then
  select data into d from public.activities where id=subject and deleted_at is null;
  if d is null then return null;end if;
  for changed_window in select starts,ends from dydem_private.fs_windows(d) except all select starts,ends from dydem_private.fs_windows(prior) loop
   if not (changed_window.ends<today and public.dydem_restoring_planning_change()) or changed_window.ends is null then
    perform dydem_private.fs_check_start(subject,changed_window.starts,today);
   end if;
  end loop;
  check_own:=(prior->'after',prior#>'{fieldPlan,rules}',prior#>'{fieldPlan,natural}',prior->'revisedEnd',prior->'additionalEnds')
     is distinct from (d->'after',d#>'{fieldPlan,rules}',d#>'{fieldPlan,natural}',d->'revisedEnd',d->'additionalEnds');
  if nullif(d->>'before','') ~ '^[0-9]+$' and d->>'before' is distinct from prior->>'before' then targets:=array_append(targets,(d->>'before')::bigint);end if;
  if dydem_private.fs_finish(d,today) is distinct from dydem_private.fs_finish(prior,today) or tg_op='INSERT' or (tg_op='UPDATE' and old.deleted_at is distinct from new.deleted_at) then
   targets:=targets||array(select e.child from dydem_private.fs_edges e where e.parent=subject);
  end if;
 end if;
 if check_own then targets:=array_append(targets,subject);end if;
 for child in select a.id,w.starts from public.activities a
  cross join lateral (select starts,ends from dydem_private.fs_windows(a.data) order by num desc limit 1) w
  where a.deleted_at is null and (all_children or a.id=any(targets)) and (w.ends is null or w.ends>=today)
    and a.data->'steps'->>6 is distinct from 'true' and a.data->'steps'->>3 is distinct from 'true'
    and coalesce(nullif(a.data->>'progress','')::numeric,0)<100 and coalesce(nullif(a.data->>'workCompletedDate','')::date>today,true)
 loop perform dydem_private.fs_check_start(child.id,child.starts,today);end loop;
 return null;
end $$;
revoke all on function dydem_private.fs_windows(jsonb),dydem_private.fs_finish(jsonb,date),
 dydem_private.fs_release(date,integer,boolean,jsonb),dydem_private.fs_check_start(bigint,date,date),
 dydem_private.check_fs_dates() from public,anon,authenticated;
create constraint trigger check_fs_activity after insert or update on public.activities deferrable initially deferred for each row execute function dydem_private.check_fs_dates();
create constraint trigger check_fs_links after insert or update or delete on public.dydem_critical_config deferrable initially deferred for each row execute function dydem_private.check_fs_dates();
create constraint trigger check_fs_calendar after insert or update or delete on public.dydem_plan_records deferrable initially deferred for each row execute function dydem_private.check_fs_dates();
