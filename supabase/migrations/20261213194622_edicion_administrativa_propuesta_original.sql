-- Both the list and the Gantt save through update_activity with an expected revision.
-- Validate the original independently of the rules for adding a new proposal.
create function dydem_private.validate_original_edit(prior jsonb, edited jsonb, today date)
returns void language plpgsql set search_path='' as $$
declare
  first_day text:=nullif(edited->>'start','');
  last_day text:=nullif(edited->>'end','');
  later record;
begin
  if not public.is_dydem_admin() then
    raise exception 'Solo un administrador puede editar la propuesta original.' using errcode='42501';
  end if;
  if (prior->'revisedEnd',prior->'additionalEnds',prior->'proposalStarts',prior->'freeProposalDates')
     is distinct from (edited->'revisedEnd',edited->'additionalEnds',edited->'proposalStarts',edited->'freeProposalDates') then
    raise exception 'Guarda la propuesta original y las posteriores por separado.' using errcode='23514';
  end if;
  if nullif(prior->>'revisedEnd','') is null and
     (nullif(prior->>'start','') is null or nullif(prior->>'end','') is null) then
    return; -- Initial entry can be saved one field at a time.
  end if;
  if first_day is null or last_day is null or first_day !~ '^\d{4}-\d{2}-\d{2}$'
      or last_day !~ '^\d{4}-\d{2}-\d{2}$' or first_day::date>last_day::date then
    raise exception 'Indica el inicio y el fin de la propuesta original en orden cronológico.' using errcode='23514';
  end if;
  if nullif(prior->>'revisedEnd','') is null then return; end if;
  if last_day::date>=today then
    raise exception 'Ya hay propuestas por retraso. El fin original debe ser anterior a hoy.' using errcode='23514';
  end if;
  -- Older end-only proposals inherit a display start. Only dates actually recorded
  -- for those proposals constrain the historical correction.
  select num,coalesce(nullif(prior->'proposalStarts'->>(num-2),'')::date,ends) as boundary
    into later from dydem_private.fs_windows(prior)
    where num>1 and not dydem_private.is_free_proposal(prior,num)
    order by boundary,num limit 1;
  if found and last_day::date>=later.boundary then
    raise exception 'El fin original debe ser anterior al % por la propuesta %.',
      to_char(later.boundary,'DD/MM/YYYY'),later.num using errcode='23514';
  end if;
end $$;
revoke all on function dydem_private.validate_original_edit(jsonb,jsonb,date) from public,anon,authenticated;

-- Retain the existing undo and derived-write exemptions and all revision checks.
do $migration$
declare
  deadline text:=pg_get_functiondef('dydem_private.guard_activity_deadline()'::regprocedure);
  intervals text:=pg_get_functiondef('dydem_private.guard_proposal_intervals()'::regprocedure);
  dependencies text:=pg_get_functiondef('dydem_private.check_fs_dates()'::regprocedure);
  first_guard text:=$part$ if tg_op='UPDATE' and original is not distinct from prior_end$part$;
  next_guard text:=$part$ if jsonb_typeof(extra)<>'array'$part$;
  start_guard text:=$part$ and new.data->>'start' is distinct from prior->>'start' then$part$;
  window_guard text:=$part$   if not (changed_window.ends<today and public.dydem_restoring_planning_change())$part$;
begin
  if strpos(deadline,first_guard)=0 or strpos(deadline,next_guard)<=strpos(deadline,first_guard)
    or strpos(intervals,start_guard)=0 or strpos(dependencies,window_guard)=0 then
    raise exception 'Cambió la definición de las reglas de fechas.';
  end if;
  deadline:=left(deadline,strpos(deadline,first_guard)-1)||$part$
 if tg_op='UPDATE' and (nullif(prior->>'start',''),prior_end)
    is distinct from (nullif(new.data->>'start',''),original)
    and (nullif(prior->>'start','') is not null or prior_end is not null or prior_revised is not null) then
  perform dydem_private.validate_original_edit(prior,new.data,today);
 end if;
 if tg_op='UPDATE' and revised is not distinct from prior_revised and extra=prior_extra then return new; end if;
$part$||substr(deadline,strpos(deadline,next_guard));
  execute deadline;
  execute replace(intervals,start_guard,$part$ and new.data->>'start' is distinct from prior->>'start'
    and not public.is_dydem_admin() then$part$);
  -- A correction can also change the computed start of an old end-only interval.
  -- Check the predecessor release for the current interval, not archived intervals.
  execute replace(dependencies,window_guard,$part$
   if nullif(prior->>'revisedEnd','') is not null
     and (prior->'start',prior->'end') is distinct from (d->'start',d->'end')
     and (prior->'revisedEnd',prior->'additionalEnds',prior->'proposalStarts',prior->'freeProposalDates')
       is not distinct from (d->'revisedEnd',d->'additionalEnds',d->'proposalStarts',d->'freeProposalDates')
     and public.is_dydem_admin()
     and not exists(select from (select starts,ends from dydem_private.fs_windows(d) order by num desc limit 1) latest
       where (latest.starts,latest.ends) is not distinct from (changed_window.starts,changed_window.ends)) then
    continue;
   end if;
$part$||window_guard);
end $migration$;
