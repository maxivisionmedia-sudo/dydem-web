-- The existing deadline guard owns permissions, closure and when another proposal can be added.
-- Pair both dates by registration order. Older proposals may have only an end.
create function dydem_private.guard_proposal_intervals() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare
 prior jsonb:=case when tg_op='UPDATE' then old.data else '{}'::jsonb end;
 starts jsonb:=coalesce(new.data->'proposalStarts','[]');
 prior_starts jsonb:=coalesce(prior->'proposalStarts','[]');
 ends jsonb; prior_ends jsonb; periods jsonb; prior_periods jsonb;
 n integer; m integer; i integer; edits integer:=0;
 first_day text; last_day text;
 today date:=(statement_timestamp() at time zone 'America/Mexico_City')::date;
begin
 if public.dydem_restoring_planning_change() then return new; end if;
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
    or first_day::date<=(new.data->>'end')::date or (tg_op='UPDATE' and first_day is distinct from prior_starts->>i and first_day::date<=today) then
   raise exception 'Selecciona un inicio posterior a hoy y no posterior al fin.' using errcode='23514';
  end if;
 end loop;
 if tg_op='UPDATE' and edits>1 then raise exception 'Edita un solo intervalo a la vez.' using errcode='23514';end if;
 return new;
end $$;
revoke all on function dydem_private.guard_proposal_intervals() from public,anon,authenticated;
create trigger guard_proposal_intervals before insert or update of data on public.activities
for each row execute function dydem_private.guard_proposal_intervals();
