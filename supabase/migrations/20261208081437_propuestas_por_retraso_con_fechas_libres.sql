-- Free dates apply only to an explicitly registered delay proposal.
create or replace function dydem_private.is_free_proposal(d jsonb, num integer)
returns boolean language sql immutable set search_path to '' as $$
 select coalesce(num >= 2 and jsonb_typeof(d->'proposalStarts'->(num-2))='string'
  and jsonb_typeof(d->'freeProposalDates'->(num-2))='array'
  and d->'freeProposalDates'->(num-2)=jsonb_build_array(d->'proposalStarts'->(num-2),
    case when num=2 then d->'revisedEnd' else d->'additionalEnds'->(num-3) end), false)
$$;
revoke all on function dydem_private.is_free_proposal(jsonb,integer) from public, anon;
grant execute on function dydem_private.is_free_proposal(jsonb,integer) to authenticated,service_role;

CREATE OR REPLACE FUNCTION dydem_private.guard_activity_deadline()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
 today date:=(statement_timestamp() at time zone 'America/Mexico_City')::date;
 original text:=nullif(new.data->>'end','');
 revised text:=nullif(new.data->>'revisedEnd','');
 extra jsonb:=coalesce(new.data->'additionalEnds','[]'::jsonb);
 prior jsonb:=case when tg_op='UPDATE' then old.data else '{}'::jsonb end;
 prior_end text:=nullif(prior->>'end','');
 prior_revised text:=nullif(prior->>'revisedEnd','');
 prior_extra jsonb:=coalesce(prior->'additionalEnds','[]'::jsonb);
 dates jsonb;
 previous_dates jsonb;
 new_count integer;
 old_count integer;
 first_change integer;
 item jsonb;
 changed_dates jsonb:='[]'::jsonb;
 proposed text;
 free_interval boolean;
begin
 if public.dydem_restoring_planning_change() then return new; end if; if pg_trigger_depth()>1 and exists(select 1 from dydem_private.flex_write where xid=txid_current() and activity_id=new.id and payload=new.data) then return new; end if;
 if tg_op='UPDATE' and original is not distinct from prior_end and revised is not distinct from prior_revised
    and extra=prior_extra then return new; end if;
 if tg_op='UPDATE' and original is distinct from prior_end and (prior_revised is not null or
    (prior_end<today::text and not dydem_private.waiting_diagram_edit(new.id,prior,new.data,today) and coalesce((prior->>'progress')::numeric,0)<100
     and not coalesce((prior->'steps'->>3)::boolean,false) and not coalesce((prior->'steps'->>6)::boolean,false)
     and coalesce(nullif(prior->>'workCompletedDate',''),'9999-12-31')>today::text)) then
  raise exception 'Se conserva la fecha original vencida. Añade una propuesta por retraso.' using errcode='23514';
 end if;
 if jsonb_typeof(extra)<>'array' or (revised is null and extra<>'[]'::jsonb) then
  raise exception 'La primera propuesta por retraso debe ser la número dos.' using errcode='23514';
 end if;
 dates:=(case when revised is null then '[]'::jsonb else jsonb_build_array(new.data->'revisedEnd') end)||extra;
 previous_dates:=(case when prior_revised is null then '[]'::jsonb else jsonb_build_array(prior_revised) end)||prior_extra;
 if dates=previous_dates then return new; end if;
 if not public.is_dydem_admin() then
  raise exception 'Solo el administrador puede gestionar propuestas por retraso.' using errcode='42501';
 end if;
 new_count:=jsonb_array_length(dates);
 old_count:=jsonb_array_length(previous_dates);
 if new_count=0 then return new; end if;
 if original is null or original>=today::text then
  raise exception 'La fecha de terminación original debe haber vencido.' using errcode='23514';
 end if;
 if tg_op='INSERT' then
  -- Initial administrative restore can carry existing history, including past dates.
  changed_dates:=dates;
 else
  if original is distinct from prior_end then
   raise exception 'La terminación original se conserva.' using errcode='23514';
  end if;
  if new_count=old_count+1 and dates - old_count=previous_dates then
   if coalesce(previous_dates->>-1,original)>=today::text then
    raise exception 'La propuesta vigente todavía no vence.' using errcode='23514';
   end if;
   foreach item in array array[prior,new.data] loop
    if coalesce((item->>'progress')::numeric,0)>=100 or item->'steps'->>3='true' or item->'steps'->>6='true'
       or coalesce(nullif(item->>'workCompletedDate',''),'9999-12-31')<=today::text then
     raise exception 'La actividad debe estar pendiente para añadir una propuesta.' using errcode='23514';
    end if;
   end loop;
   changed_dates:=jsonb_build_array(dates->-1);
  else
   select min(i) into first_change from generate_series(0,old_count-1) i
    where previous_dates->i is distinct from dates->i;
   if new_count=old_count-1 and previous_dates - first_change=dates then
    return new;
   elsif new_count=old_count and previous_dates - first_change=dates - first_change then
    changed_dates:=jsonb_build_array(dates->first_change);
   else
    raise exception 'Modifica una propuesta a la vez o elimina todas.' using errcode='23514';
   end if;
  end if;
 end if;
 for item in select value from jsonb_array_elements(changed_dates) loop
  free_interval:=tg_op='UPDATE' and dydem_private.is_free_proposal(new.data,case when new_count=old_count+1 then new_count+1 else first_change+2 end);
  proposed:=item#>>'{}';
  if jsonb_typeof(item)<>'string' or proposed !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or (not free_interval and proposed<=original) then
   raise exception 'Fecha propuesta inválida o anterior al fin original.' using errcode='23514';
  end if;
  if tg_op='UPDATE' and not free_interval and proposed::date<today then
   raise exception 'Elige una fecha propuesta a partir de hoy.' using errcode='23514';
  end if;
  perform proposed::date;
 end loop;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION dydem_private.guard_proposal_intervals()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
 prior jsonb:=case when tg_op='UPDATE' then old.data else '{}'::jsonb end;
 starts jsonb:=coalesce(new.data->'proposalStarts','[]');
 prior_starts jsonb:=coalesce(prior->'proposalStarts','[]');
 ends jsonb; prior_ends jsonb; periods jsonb; prior_periods jsonb;
 n integer; m integer; i integer; edits integer:=0;
 first_day text; last_day text;
 today date:=(statement_timestamp() at time zone 'America/Mexico_City')::date;
begin
 if public.dydem_restoring_planning_change() then return new; end if; if pg_trigger_depth()>1 and exists(select 1 from dydem_private.flex_write where xid=txid_current() and activity_id=new.id and payload=new.data) then return new; end if;
 if new.data->'freeProposalDates' is distinct from prior->'freeProposalDates' and not public.is_dydem_admin() then
  raise exception 'Solo el administrador puede registrar fechas libres.' using errcode='42501';
 end if;
 -- Drop obsolete signatures after an ordinary edit or the removal of a revision.
 if new.data ? 'freeProposalDates' then
  if jsonb_typeof(new.data->'freeProposalDates')<>'array' then
   raise exception 'El registro de propuestas libres es inválido.' using errcode='23514';
  end if;
  select jsonb_agg(case when dydem_private.is_free_proposal(new.data,g.idx+2) then new.data->'freeProposalDates'->g.idx else 'null'::jsonb end order by g.idx)
   into periods from generate_series(0,case when nullif(new.data->>'revisedEnd','') is null then -1 else jsonb_array_length(coalesce(new.data->'additionalEnds','[]')) end) as g(idx);
  if periods is null or not exists(select from jsonb_array_elements(periods) e where e <> 'null'::jsonb) then
   new.data:=new.data-'freeProposalDates';
  else new.data:=jsonb_set(new.data,'{freeProposalDates}',periods);end if;
 end if;
 if tg_op='UPDATE' and (nullif(prior->>'revisedEnd','') is not null or nullif(new.data->>'revisedEnd','') is not null)
    and new.data->>'start' is distinct from prior->>'start' then
  raise exception 'Se conserva el inicio original. Ajusta el inicio de la propuesta.' using errcode='23514';
 end if;
 if starts='[]' and prior_starts='[]' then return new; end if;
 if starts=prior_starts and new.data->'revisedEnd' is not distinct from prior->'revisedEnd'
    and new.data->'additionalEnds' is not distinct from prior->'additionalEnds' then return new; end if;
 if not public.is_dydem_admin() then raise exception 'Solo el administrador puede gestionar los intervalos.' using errcode='42501';end if;
 ends:=(case when nullif(new.data->>'revisedEnd','') is null then '[]'::jsonb else jsonb_build_array(new.data->'revisedEnd') end)||coalesce(new.data->'additionalEnds','[]');
 prior_ends:=(case when nullif(prior->>'revisedEnd','') is null then '[]'::jsonb else jsonb_build_array(prior->'revisedEnd') end)||coalesce(prior->'additionalEnds','[]');
 n:=jsonb_array_length(ends);m:=jsonb_array_length(prior_ends);
 if jsonb_typeof(starts)<>'array' or (starts<>'[]' and jsonb_array_length(starts)<>n) then
  raise exception 'Cada propuesta debe corresponder a su propio intervalo.' using errcode='23514';
 end if;
 if n=0 then return new;end if;
 select jsonb_agg(jsonb_build_array(starts->g.idx,ends->g.idx) order by g.idx) into periods from generate_series(0,n-1) g(idx);
 select coalesce(jsonb_agg(jsonb_build_array(prior_starts->g.idx,prior_ends->g.idx) order by g.idx),'[]') into prior_periods from generate_series(0,m-1) g(idx);
 if tg_op='UPDATE' and n=m-1 then
  if not exists(select from generate_series(0,m-1) g(idx) where prior_periods-idx=periods) then
   raise exception 'Elimina el intervalo completo de una sola propuesta.' using errcode='23514';
  end if;
  return new;
 end if;
 if tg_op='UPDATE' and (n not in(m,m+1) or (n=m+1 and periods-m<>prior_periods)) then
  raise exception 'Modifica una propuesta a la vez.' using errcode='23514';
 end if;
 for i in 0..n-1 loop
  if periods->i is not distinct from prior_periods->i then continue;end if;
  edits:=edits+1;first_day:=starts->>i;last_day:=ends->>i;
  if first_day is null then
   if prior_starts->>i is not null then raise exception 'Indica el inicio de la propuesta.' using errcode='23514';end if;
   continue;
  end if;
  if jsonb_typeof(starts->i)<>'string' or first_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or first_day::date>last_day::date
    or (not dydem_private.is_free_proposal(new.data,i+2) and
        (first_day::date<=(new.data->>'end')::date or (tg_op='UPDATE' and first_day is distinct from prior_starts->>i and first_day::date<today))) then
   raise exception 'Elige una fecha de inicio a partir de hoy y que sea igual o anterior al fin.' using errcode='23514';
  end if;
 end loop;
 if tg_op='UPDATE' and edits>1 then raise exception 'Edita un solo intervalo a la vez.' using errcode='23514';end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION dydem_private.check_fs_dates()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if (changed_window.starts,changed_window.ends) is not distinct from (nullif(d->>'start','')::date,nullif(d->>'end','')::date)
        and (prior->'start',prior->'end') is distinct from (d->'start',d->'end')
       or not exists(select from dydem_private.fs_windows(d) w where w.starts=changed_window.starts and w.ends=changed_window.ends and dydem_private.is_free_proposal(d,w.num)) then
     perform dydem_private.fs_check_start(subject,changed_window.starts,today);
    end if;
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
  cross join lateral (select num,starts,ends from dydem_private.fs_windows(a.data) order by num desc limit 1) w
  where a.deleted_at is null and (all_children or a.id=any(targets)) and (a.id=subject and check_own or not dydem_private.flex_started(a.data)) and (w.ends is null or w.ends>=today)
    and not dydem_private.is_free_proposal(a.data,w.num)
    and a.data->'steps'->>6 is distinct from 'true' and a.data->'steps'->>3 is distinct from 'true'
    and coalesce(nullif(a.data->>'progress','')::numeric,0)<100 and coalesce(nullif(a.data->>'workCompletedDate','')::date>today,true)
 loop perform dydem_private.fs_check_start(child.id,child.starts,today);end loop;
 return null;
end $function$
;

CREATE OR REPLACE FUNCTION dydem_private.flex_shift(d jsonb, old_release date, new_release date, cal jsonb, today date)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare w record; a date; b date; gap integer; duration integer; refs jsonb; ref jsonb; result jsonb:=d-'diagramBasis'; starts jsonb;
begin
 if new_release is null or new_release is not distinct from old_release or dydem_private.flex_started(d) then return d;end if;
 select * into w from dydem_private.fs_windows(d) order by num desc limit 1;
 if dydem_private.is_free_proposal(d,w.num) then return d;end if;
 if d#>>'{fieldPlan,milestone}'='true' then
  w.starts:=coalesce(w.starts,nullif(d#>>'{fieldPlan,target}','')::date,w.ends);w.ends:=w.starts;
 end if;
 if w.starts is null or w.ends is null or w.ends<w.starts then return d;end if;
 if old_release is null and w.starts>=new_release then return d;end if;
 old_release:=coalesce(dydem_private.diagram_basis(d),old_release); gap:=case when old_release is null then 0 else dydem_private.flex_work_count(old_release,w.starts-1,cal) end;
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
end $function$
;
