-- The second date keeps its existing key. Dates from proposal 3 onward form an
-- ordered array. Only the current, unexpired commitment may be resized in place.
create or replace function dydem_private.guard_activity_deadline() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare
 today_text text:=to_char(statement_timestamp() at time zone 'America/Mexico_City','YYYY-MM-DD');
 original text:=nullif(new.data->>'end','');
 revised text:=nullif(new.data->>'revisedEnd','');
 extra jsonb:=coalesce(new.data->'additionalEnds','[]'::jsonb);
 prior jsonb:=case when tg_op='UPDATE' then old.data else '{}'::jsonb end;
 prior_end text:=nullif(prior->>'end','');
 prior_revised text:=nullif(prior->>'revisedEnd','');
 prior_extra jsonb:=coalesce(prior->'additionalEnds','[]'::jsonb);
 dates jsonb;
 previous_dates jsonb;
 previous_date text;
 item jsonb;
 proposed text;
 last_index integer;
begin
 if tg_op='UPDATE' and original is not distinct from prior_end and revised is not distinct from prior_revised
    and extra=prior_extra then return new; end if;

 if tg_op='UPDATE' and original is distinct from prior_end and (prior_revised is not null or
    (prior_end<today_text and coalesce((prior->>'progress')::numeric,0)<100
     and not coalesce((prior->'steps'->>3)::boolean,false) and not coalesce((prior->'steps'->>6)::boolean,false)
     and coalesce(nullif(prior->>'workCompletedDate',''),'9999-12-31')>today_text)) then
  raise exception 'Se conserva la fecha original vencida. Añade una nueva propuesta.' using errcode='23514';
 end if;
 if jsonb_typeof(extra)<>'array' or (revised is null and extra<>'[]'::jsonb) then
  raise exception 'El historial requiere propuestas consecutivas a partir de la segunda.' using errcode='23514';
 end if;
 dates:=(case when revised is null then '[]'::jsonb else jsonb_build_array(new.data->'revisedEnd') end)||extra;
 previous_dates:=(case when prior_revised is null then '[]'::jsonb else jsonb_build_array(prior_revised) end)||prior_extra;
 if dates=previous_dates then return new; end if;
 if original is null or original>=today_text then
  raise exception 'La fecha original aún no ha vencido.' using errcode='23514';
 end if;
 if tg_op='UPDATE' then
  last_index:=jsonb_array_length(previous_dates)-1;
  if original is distinct from prior_end then
   raise exception 'La terminación original se conserva.' using errcode='23514';
  end if;
  if jsonb_array_length(dates)=last_index+2 and (dates - (last_index+1))=previous_dates then
   previous_date:=coalesce(previous_dates->>-1,original);
  elsif last_index>=0 and jsonb_array_length(dates)=last_index+1
    and (dates - last_index)=(previous_dates - last_index) and previous_dates->>-1>=today_text then
   previous_date:=coalesce(previous_dates->>-2,original);
  else
   raise exception 'Solo se ajusta el plazo vigente. Si venció, añade la siguiente propuesta.' using errcode='23514';
  end if;
  foreach item in array array[prior,new.data] loop
   if coalesce((item->>'progress')::numeric,0)>=100 or item->'steps'->>3='true' or item->'steps'->>6='true'
      or coalesce(nullif(item->>'workCompletedDate',''),'9999-12-31')<=today_text then
    raise exception 'Solo se añaden propuestas mientras la obra siga pendiente.' using errcode='23514';
   end if;
  end loop;
  dates:=jsonb_build_array(dates->-1);
 else
  -- The admin-only initial import may restore the full history of a closed job.
  previous_date:=original;
 end if;
 for item in select value from jsonb_array_elements(dates) loop
  proposed:=item#>>'{}';
  if previous_date>=today_text or jsonb_typeof(item)<>'string' or proposed !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or proposed<=previous_date then
   raise exception 'El plazo vigente debe haber vencido y la nueva fecha debe ser posterior.' using errcode='23514';
  end if;
  perform proposed::date;
  previous_date:=proposed;
 end loop;
 return new;
end $$;
