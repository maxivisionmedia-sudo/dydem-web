-- Link the saved separation to the exact proposal edited on the diagram.
create function dydem_private.diagram_basis(d jsonb) returns date
language sql immutable set search_path='' as $$
 select case when d->'diagramBasis'->>'start'=w.starts::text
  and d->'diagramBasis'->>'end'=w.ends::text and d->'diagramBasis'->>'number'=w.num::text
  and d->'diagramBasis'->>'release' ~ '^\d{4}-\d{2}-\d{2}$' then (d->'diagramBasis'->>'release')::date end
 from dydem_private.fs_windows(d) w order by w.num desc limit 1
$$;
revoke all on function dydem_private.diagram_basis(jsonb) from public,anon,authenticated;

create function dydem_private.check_diagram_basis() returns trigger language plpgsql set search_path='' as $$
begin
 if public.dydem_restoring_planning_change() or not (new.data ? 'diagramBasis') then return new;end if;
 if dydem_private.diagram_basis(new.data) is null then
  if tg_op='UPDATE' and old.data->'diagramBasis'=new.data->'diagramBasis' then
   new.data:=new.data-'diagramBasis';
  else raise exception 'El intervalo del diagrama cambió. Selecciona la actividad y vuelve a ajustar sus fechas.' using errcode='23514';
  end if;
 end if;
 return new;
end $$;
revoke all on function dydem_private.check_diagram_basis() from public,anon,authenticated;
create trigger check_diagram_basis before insert or update of data on public.activities for each row
 when (new.data ? 'diagramBasis') execute function dydem_private.check_diagram_basis();

-- A pending FS successor is allowed to correct its active window when an old
-- registered end has expired. Work-start, revision and proposal-history guards still apply.
create function dydem_private.waiting_diagram_edit(activity bigint,prior jsonb,edited jsonb,today date)
returns boolean language sql stable set search_path='' as $$
 select public.is_dydem_admin() and not dydem_private.flex_started(prior) and not dydem_private.flex_started(edited)
 and nullif(edited->>'revisedEnd','') is null and dydem_private.diagram_basis(edited) is not null
 and (edited->>'start')::date>=today and (edited->>'end')::date>=(edited->>'start')::date
 and (select count(*)>0 and bool_and((edited->>'start')::date>=dydem_private.fs_release(
    greatest(today,dydem_private.fs_finish(p.data,today)),e.lag,coalesce((edited#>>'{fieldPlan,natural}')::boolean,false),
    (select payload from public.dydem_plan_records where kind='calendar' order by key limit 1)))
  from dydem_private.fs_edges e join public.activities p on p.id=e.parent
  where e.child=activity and not (coalesce(nullif(p.data->>'progress','')::numeric,0)>=100 or
   coalesce(p.data->'steps'->>3='true',false) or coalesce(p.data->'steps'->>6='true',false)
   or coalesce(nullif(p.data->>'workCompletedDate','')::date<=today,false)))
$$;
revoke all on function dydem_private.waiting_diagram_edit(bigint,jsonb,jsonb,date) from public,anon,authenticated;

do $$
declare
 guard_def text:=pg_get_functiondef('dydem_private.guard_activity_deadline()'::regprocedure);
 shift_def text:=pg_get_functiondef('dydem_private.flex_shift(jsonb,date,date,jsonb,date)'::regprocedure);
 guard_marker text:='prior_end<today::text and coalesce';
 gap_marker text:='gap:=case when old_release is null';
 result_marker text:='result jsonb:=d;';
begin
 if strpos(guard_def,guard_marker)=0 or strpos(shift_def,gap_marker)=0 or strpos(shift_def,result_marker)=0 then
  raise exception 'La definición de programación cambió antes de instalar el ajuste del diagrama.';
 end if;
 execute replace(guard_def,guard_marker,'prior_end<today::text and not dydem_private.waiting_diagram_edit(new.id,prior,new.data,today) and coalesce');
 shift_def:=replace(shift_def,gap_marker,'old_release:=coalesce(dydem_private.diagram_basis(d),old_release); '||gap_marker);
 execute replace(shift_def,result_marker,'result jsonb:=d-''diagramBasis'';');
end $$;
