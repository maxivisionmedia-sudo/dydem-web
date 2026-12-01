-- Preserve the first missed commitment when the history documents a subsequent extension.
lock table public.activities in share row exclusive mode;
with extensions as (
 select distinct on (h.activity_id) h.activity_id, h.old_data->>'end' original_end
 from public.activity_history h
 where h.old_data->>'end' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
   and h.new_data->>'end' > h.old_data->>'end'
   and h.old_data->>'end' < to_char(h.occurred_at at time zone 'America/Mexico_City','YYYY-MM-DD')
   and coalesce((h.old_data->>'progress')::numeric,0)<100
   and not coalesce((h.old_data->'steps'->>3)::boolean,false)
   and not coalesce((h.old_data->'steps'->>6)::boolean,false)
   and coalesce(h.old_data->>'workCompletedDate','')=''
 order by h.activity_id,h.occurred_at,h.id
), originals as (
 select a.id,a.data,e.original_end
 from public.activities a join extensions e on e.activity_id=a.id
 where a.deleted_at is null and not a.data?'revisedEnd' and a.data->>'end'>e.original_end
   and a.data->>'start'<=e.original_end
), restored as (
 update public.activities a set data=a.data||jsonb_build_object('end',o.original_end,'revisedEnd',a.data->>'end'),
  revision=a.revision+1, updated_at=now()
 from originals o where a.id=o.id returning a.id,o.data old_data,a.data new_data
)
insert into public.activity_history(activity_id,action,old_data,new_data) select id,'update',old_data,new_data from restored;

create function dydem_private.guard_activity_deadline() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare
 today_text text:=to_char(statement_timestamp() at time zone 'America/Mexico_City','YYYY-MM-DD');
 original text:=nullif(new.data->>'end','');
 revised text:=nullif(new.data->>'revisedEnd','');
 prior jsonb:=case when tg_op='UPDATE' then old.data else new.data end;
 prior_end text:=nullif(prior->>'end','');
 prior_revised text:=case when tg_op='UPDATE' then nullif(old.data->>'revisedEnd','') end;
begin
 if tg_op='UPDATE' and prior_end is not distinct from original and prior_revised is not distinct from revised then return new; end if;
 if tg_op='UPDATE' and prior_end is distinct from original and (prior_revised is not null or
    (prior_end<today_text and coalesce((prior->>'progress')::numeric,0)<100
     and not coalesce((prior->'steps'->>3)::boolean,false) and not coalesce((prior->'steps'->>6)::boolean,false)
     and coalesce(nullif(prior->>'workCompletedDate',''),'9999-12-31')>today_text)) then
  raise exception 'La fecha original vencida se conserva. Captura la segunda fecha de terminación.' using errcode='23514';
 end if;
 if revised is distinct from prior_revised then
  if original is null or original>=today_text or prior_end is distinct from original
     -- Full inserts restore saved activities during the admin-only initial import.
     -- Regular activity creation inserts an empty record, then updates it.
     or (tg_op='UPDATE' and (coalesce((new.data->>'progress')::numeric,0)>=100
         or new.data->'steps'->>3='true' or new.data->'steps'->>6='true'
         or coalesce(nullif(new.data->>'workCompletedDate',''),'9999-12-31')<=today_text)) then
   raise exception 'La segunda propuesta solo se edita cuando vence la original y la obra sigue pendiente.' using errcode='23514';
  end if;
  if revised is not null and (jsonb_typeof(new.data->'revisedEnd')<>'string' or revised !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or revised<=original) then
   raise exception 'La segunda fecha debe ser posterior a la original.' using errcode='23514';
  end if;
  if revised is not null then perform revised::date; end if;
 end if;
 return new;
end $$;
revoke all on function dydem_private.guard_activity_deadline() from public,anon,authenticated;
create trigger guard_activity_deadline before insert or update of data on public.activities
for each row execute function dydem_private.guard_activity_deadline();
