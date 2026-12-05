-- One exact, transaction-local target per derived update. Only the trigger owner can authorize it.
create table dydem_private.flex_write (
 xid bigint not null, activity_id bigint not null, payload jsonb not null,
 primary key (xid,activity_id)
);
revoke all on dydem_private.flex_write from public,anon,authenticated;

create function dydem_private.flex_started(d jsonb) returns boolean language sql immutable set search_path='' as $$
 select coalesce(nullif(d->>'progress','')::numeric,0)>0 or coalesce(d->'steps'->>3='true',false)
 or coalesce(d->'steps'->>6='true',false) or nullif(d->>'workCompletedDate','') is not null
$$;
create function dydem_private.flex_work_count(first_day date,last_day date,cal jsonb) returns integer
language plpgsql immutable set search_path='' as $$
declare n integer; remainder integer;
begin
 if last_day<first_day then return 0;end if;
 n:=last_day-first_day+1;
 if cal is null then return n;end if;
 remainder:=n%7;
 return (n/7)*jsonb_array_length(cal->'week')
   +(select count(*) from generate_series(0,remainder-1) x where cal->'week' @> jsonb_build_array(extract(dow from first_day+x)::int))
   -(select count(*) from jsonb_array_elements_text(cal->'closed') c(d) where c.d::date between first_day and last_day and cal->'week' @> jsonb_build_array(extract(dow from c.d::date)::int));
end $$;

-- The authoritative dependency configuration supersedes both legacy activity links.
create view dydem_private.flex_edges as
 with live as (select id,data from public.activities where deleted_at is null),
 edges as (
  select c.activity_id child,p.id parent from public.dydem_critical_config c cross join lateral unnest(c.predecessors) p(id)
  union select a.id,b.id from live a join live b on a.id<>b.id and (a.data->>'after'=b.id::text or b.data->>'before'=a.id::text)
   where not exists(select from public.dydem_critical_config c where c.activity_id=a.id)
 )
 select e.child,e.parent,coalesce(a.data#>>array['fieldPlan','rules',e.parent::text,'type'],'FS') relation,coalesce((a.data#>>array['fieldPlan','rules',e.parent::text,'lag'])::integer,0) lag
 from edges e join live a on a.id=e.child join live b on b.id=e.parent
;
revoke all on dydem_private.flex_edges from public,anon,authenticated;

create function dydem_private.flex_start(d jsonb) returns date language sql immutable set search_path='' as $$
 select case when d#>>'{fieldPlan,milestone}'='true' then coalesce(starts,nullif(d#>>'{fieldPlan,target}','')::date,ends) else starts end
 from dydem_private.fs_windows(d) order by num desc limit 1
$$;
create function dydem_private.flex_move(day date,amount integer,cal jsonb) returns date language plpgsql immutable set search_path='' as $$
declare remain integer:=abs(amount); step integer:=sign(amount);
begin
 if day is null or cal is null then return day+amount;end if;
 while remain>0 loop
  day:=day+step;
  if cal->'week' @> jsonb_build_array(extract(dow from day)::int) and not (cal->'closed' ? day::text) then remain:=remain-1;end if;
 end loop;
 return day;
end $$;
create function dydem_private.flex_release(relation text,lag integer,anchor_start date,anchor_end date,duration integer,cal jsonb) returns date language plpgsql immutable set search_path='' as $$
declare day date;
begin
 if relation='FS' then return dydem_private.fs_release(anchor_end,lag,cal is null,cal);end if;
 day:=case when left(relation,1)='S' then anchor_start else anchor_end end;
 if day is null then return null;end if;
 if cal is not null and dydem_private.flex_work_count(day,day,cal)=0 then day:=dydem_private.flex_move(day,1,cal);end if;
 day:=dydem_private.flex_move(day,lag,cal);
 return case when right(relation,1)='F' then dydem_private.flex_move(day,1-duration,cal) else day end;
end $$;
revoke all on function dydem_private.flex_start(jsonb),dydem_private.flex_move(date,integer,jsonb),dydem_private.flex_release(text,integer,date,date,integer,jsonb) from public,anon,authenticated;

-- Move the active interval, retaining the registered references and all earlier proposal numbers.
create function dydem_private.flex_shift(d jsonb,old_release date,new_release date,cal jsonb,today date)
returns jsonb language plpgsql immutable set search_path='' as $$
declare w record; a date; b date; gap integer; duration integer; refs jsonb; ref jsonb; result jsonb:=d; starts jsonb;
begin
 if new_release is null or new_release is not distinct from old_release or dydem_private.flex_started(d) then return d;end if;
 select * into w from dydem_private.fs_windows(d) order by num desc limit 1;
 if d#>>'{fieldPlan,milestone}'='true' then
  w.starts:=coalesce(w.starts,nullif(d#>>'{fieldPlan,target}','')::date,w.ends);w.ends:=w.starts;
 end if;
 if w.starts is null or w.ends is null or w.ends<w.starts then return d;end if;
 if old_release is null and w.starts>=new_release then return d;end if;
 gap:=case when old_release is null then 0 else dydem_private.flex_work_count(old_release,w.starts-1,cal) end;
 a:=case when gap=0 then new_release else dydem_private.fs_release(new_release,gap-1,cal is null,cal) end;
 if w.num>1 then a:=greatest(a,dydem_private.fs_release((d->>'end')::date,0,cal is null,cal),dydem_private.flex_release('SS',0,today,null,1,cal));end if;
 duration:=case when d#>>'{fieldPlan,milestone}'='true' then 1
  else greatest(1,dydem_private.flex_work_count(w.starts,w.ends,cal)) end;
 b:=case when duration=1 then a else dydem_private.fs_release(a,duration-2,cal is null,cal) end;
 if (a,b)=(w.starts,w.ends) then return d;end if;
 refs:=coalesce(d->'flexReferences','[]');
 if not exists(select from jsonb_array_elements(refs) refrow where (refrow->>'number')::int=w.num
      and refrow->>'lastStart'=w.starts::text and refrow->>'lastEnd'=w.ends::text) then
  ref:=jsonb_build_object('number',w.num,'start',w.starts,'end',w.ends);
  refs:=refs||jsonb_build_array(ref);
 end if;
 -- The active reference may precede archived revisions that were removed manually.
 select jsonb_agg(case when r.i=(select max(r2.i) from jsonb_array_elements(refs) with ordinality r2(v,i)
   where (r2.v->>'number')::int=w.num) then r.v||jsonb_build_object('lastStart',a,'lastEnd',b) else r.v end order by r.i)
 into refs from jsonb_array_elements(refs) with ordinality r(v,i);
 result:=jsonb_set(result,'{flexReferences}',refs);
 if w.num=1 then return result||jsonb_build_object('start',a,'end',b);end if;
 select jsonb_agg(case when i=w.num-2 then to_jsonb(a) else d->'proposalStarts'->i end order by i) into starts from generate_series(0,w.num-2) i;
 result:=jsonb_set(result,'{proposalStarts}',starts);
 if w.num=2 then return jsonb_set(result,'{revisedEnd}',to_jsonb(b));end if;
 return jsonb_set(result,array['additionalEnds',(w.num-3)::text],to_jsonb(b));
end $$;
revoke all on function dydem_private.flex_started(jsonb),dydem_private.flex_work_count(date,date,jsonb),dydem_private.flex_shift(jsonb,date,date,jsonb,date) from public,anon,authenticated;

create function dydem_private.flex_derived(id bigint,d jsonb) returns boolean
language sql volatile security definer set search_path='' as $$
 select exists(select from dydem_private.flex_write w where w.xid=txid_current() and w.activity_id=id and w.payload=d)
$$;
revoke all on function dydem_private.flex_derived(bigint,jsonb) from public,anon,authenticated;

-- Preserve the guard bodies. Permit only the exact derived payload being installed by the graph traversal.
do $$
declare f regprocedure; def text; mark text:='if public.dydem_restoring_planning_change() then return new; end if;';
begin
 foreach f in array array['dydem_private.guard_activity_deadline()'::regprocedure,'dydem_private.guard_proposal_intervals()'::regprocedure] loop
  def:=pg_get_functiondef(f);
  if strpos(def,mark)=0 then raise exception 'No se reconoce el validador %',f;end if;
  execute replace(def,mark,mark||' if pg_trigger_depth()>1 and exists(select 1 from dydem_private.flex_write where xid=txid_current() and activity_id=new.id and payload=new.data) then return new; end if;');
 end loop;
end $$;

create function dydem_private.flex_cascade() returns trigger language plpgsql security definer set search_path='' set jit=off as $$
declare today date:=(statement_timestamp() at time zone 'America/Mexico_City')::date;
 old_finish date; new_finish date; old_start date; new_start date; previous jsonb; edges jsonb; duration integer; pending bigint[]; child_id bigint; r public.activities%rowtype;
 base_cal jsonb; cal jsonb; old_release date; new_release date; shifted jsonb;
begin
 if public.dydem_restoring_planning_change() or new.deleted_at is not null then return null;end if;
 if pg_trigger_depth()>1 and exists(select from dydem_private.flex_write where xid=txid_current() and activity_id=new.id and payload=new.data) then return null;end if;
 old_finish:=dydem_private.fs_finish(old.data,today);new_finish:=dydem_private.fs_finish(new.data,today);
 old_start:=dydem_private.flex_start(old.data);new_start:=dydem_private.flex_start(new.data);
 if (old_finish,old_start) is not distinct from (new_finish,new_start) then return null;end if;
 perform pg_advisory_xact_lock(7112026,42);
 select payload into base_cal from public.dydem_plan_records where kind='calendar' order by key limit 1;
 select coalesce(jsonb_agg(to_jsonb(edge)),'[]') into edges from dydem_private.flex_edges edge;
 with recursive edge as materialized (select * from jsonb_to_recordset(edges) as e(child bigint,parent bigint)),descendants(id) as (
  select e.child from edge e where e.parent=new.id
  union select e.child from descendants a join edge e on e.parent=a.id
 ) select coalesce(array_agg(id),'{}') into pending from descendants;
 if new.id=any(pending) then raise exception 'Hay un ciclo en las dependencias.' using errcode='23514';end if;
 previous:=jsonb_build_object(new.id::text,jsonb_build_array(old_start,old_finish));
 while cardinality(pending)>0 loop
  select candidate into child_id from unnest(pending) candidate where not exists(
    select from jsonb_to_recordset(edges) as e(child bigint,parent bigint) where e.child=candidate and e.parent=any(pending)) order by candidate limit 1;
  if child_id is null then raise exception 'Hay un ciclo en las dependencias.' using errcode='23514';end if;
  pending:=array_remove(pending,child_id);
  select * into strict r from public.activities where id=child_id and deleted_at is null for update;
  if r.project_id<>new.project_id then raise exception 'La actividad dependiente pertenece a otro espacio de obra.';end if;
  if dydem_private.flex_started(r.data) then continue;end if;
  cal:=case when coalesce((r.data#>>'{fieldPlan,natural}')::boolean,false) then null else base_cal end;
  select greatest(1,dydem_private.flex_work_count(starts,ends,cal)) into duration from dydem_private.fs_windows(r.data) order by num desc limit 1;
  if r.data#>>'{fieldPlan,milestone}'='true' then duration:=1;end if;
  select case when count(before_day)=count(*) then max(before_day) end,
         case when count(after_day)=count(*) then max(after_day) end into old_release,new_release
  from (select dydem_private.flex_release(e.relation,e.lag,
         case when previous ? p.id::text then (previous->(p.id::text)->>0)::date else dydem_private.flex_start(p.data) end,
         case when previous ? p.id::text then (previous->(p.id::text)->>1)::date else dydem_private.fs_finish(p.data,today) end,duration,cal) before_day,
         dydem_private.flex_release(e.relation,e.lag,dydem_private.flex_start(p.data),dydem_private.fs_finish(p.data,today),duration,cal) after_day
    from jsonb_to_recordset(edges) e(child bigint,parent bigint,relation text,lag integer) join public.activities p on p.id=e.parent where e.child=child_id) parents;
  shifted:=dydem_private.flex_shift(r.data,old_release,new_release,cal,today);
  if shifted=r.data then continue;end if;
  previous:=previous||jsonb_build_object(r.id::text,jsonb_build_array(dydem_private.flex_start(r.data),dydem_private.fs_finish(r.data,today)));
  insert into dydem_private.flex_write values(txid_current(),r.id,shifted);
  update public.activities set data=shifted, revision=revision+1,updated_at=now(),updated_by=auth.uid() where id=r.id;
  insert into public.activity_history(activity_id,changed_by,action,old_data,new_data) values(r.id,auth.uid(),'update',r.data,shifted);
  delete from dydem_private.flex_write where xid=txid_current() and activity_id=r.id;
 end loop;
 return null;
end $$;
revoke all on function dydem_private.flex_cascade() from public,anon,authenticated;
create trigger cf_flex_cascade after update of data on public.activities for each row when (old.data is distinct from new.data) execute function dydem_private.flex_cascade();

-- A work start is validated against the final dependency graph of the transaction.
create function dydem_private.flex_check_work_start() returns trigger language plpgsql security definer set search_path='' set jit=off as $$
declare today date:=(statement_timestamp() at time zone 'America/Mexico_City')::date; blockers text;
begin
 if tg_op='UPDATE' and dydem_private.flex_started(old.data) then return null;end if;
 if not exists(select from public.activities a where a.id=new.id and a.deleted_at is null and dydem_private.flex_started(a.data)) then return null;end if;
 perform pg_advisory_xact_lock(7112026,42);
  select string_agg(coalesce(nullif(p.data->>'annex',''),'#'||p.id)||' · '||coalesce(nullif(p.data->>'title',''),'Sin título'),', ' order by p.id)
   into blockers from dydem_private.fs_edges e join public.activities p on p.id=e.parent
   where e.child=new.id and not (coalesce((p.data->>'progress')::numeric,0)>=100 or coalesce(p.data->'steps'->>3='true',false)
    or coalesce(p.data->'steps'->>6='true',false) or coalesce(nullif(p.data->>'workCompletedDate','')::date<=today,false));
  if blockers is not null then raise exception 'Primero debe terminar la obra de: %.',blockers using errcode='23514';end if;
 return null;
end $$;
revoke all on function dydem_private.flex_check_work_start() from public,anon,authenticated;
create constraint trigger flex_check_work_start after insert or update on public.activities deferrable initially deferred for each row
 when (not public.dydem_restoring_planning_change() and dydem_private.flex_started(new.data)) execute function dydem_private.flex_check_work_start();

-- An undo restores the complete original graph, including overdue pre-existing intervals.
drop trigger check_fs_activity on public.activities;
create constraint trigger check_fs_activity after insert or update on public.activities deferrable initially deferred for each row
 when (not public.dydem_restoring_planning_change() and not dydem_private.flex_derived(new.id,new.data)) execute function dydem_private.check_fs_dates();

-- Existing progress is historical. A later parent change must not move or invalidate work already underway.
do $$
declare def text:=pg_get_functiondef('dydem_private.check_fs_dates()'::regprocedure);
 mark text:='(all_children or a.id=any(targets))';
begin
 if strpos(def,mark)=0 then raise exception 'No se reconoce la comprobación de sucesoras';end if;
 execute replace(def,mark,mark||' and (a.id=subject and check_own or not dydem_private.flex_started(a.data))');
end $$;
