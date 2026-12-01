-- The stored list follows proposal number, so correcting a previous target does
-- not change the number or target of any other proposal. Deletion closes the gap.
create or replace function dydem_private.guard_activity_deadline() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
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
begin
 if tg_op='UPDATE' and original is not distinct from prior_end and revised is not distinct from prior_revised
    and extra=prior_extra then return new; end if;
 if tg_op='UPDATE' and original is distinct from prior_end and (prior_revised is not null or
    (prior_end<today::text and coalesce((prior->>'progress')::numeric,0)<100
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
  proposed:=item#>>'{}';
  if jsonb_typeof(item)<>'string' or proposed !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or proposed<=original then
   raise exception 'Fecha propuesta inválida o anterior al fin original.' using errcode='23514';
  end if;
  if tg_op='UPDATE' and proposed::date<=today then
   raise exception 'Elige una fecha propuesta a partir de mañana.' using errcode='23514';
  end if;
  perform proposed::date;
 end loop;
 return new;
end $$;
