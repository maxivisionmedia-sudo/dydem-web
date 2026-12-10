-- Run as a test administrator in a migrated test database. All fixtures are rolled back.
begin;
do $$
declare
  d date := (statement_timestamp() at time zone 'America/Mexico_City')::date;
  parent constant bigint := 970000100;
  id_base constant text := '2099-51-';
  item jsonb;
  i integer;
begin
  for i in 0..6 loop
    item:=jsonb_build_object('id',parent+i,'annex',id_base||(800+i)::text,'weekCode','2099-S51','title','Prueba de vinculación',
      'progress',0,'start',d+1,'end',d+6,'fieldPlan',jsonb_build_object('natural',true));
    case i
      when 1 then item:=item||jsonb_build_object('start',d-20,'end',d-20,'revisedEnd',d+11,'proposalStarts',jsonb_build_array(d+6));
      when 2 then item:=item||jsonb_build_object('start',d+13,'end',d+14);
      when 3 then item:=item||jsonb_build_object('start',d-10,'end',d-9);
      when 4 then item:=item||jsonb_build_object('fieldPlan',jsonb_build_object('natural',true,'rules',jsonb_build_object(parent::text,jsonb_build_object('type','SS','lag',0))));
      when 5 then item:=item||jsonb_build_object('start',d-15,'end',d-14,'revisedEnd',d+8,'proposalStarts',jsonb_build_array(d+4),'freeProposalDates',jsonb_build_array(jsonb_build_array(d+4,d+8)));
      when 6 then item:=item||jsonb_build_object('start',d+20,'end',d+22);
      else null;
    end case;
    insert into public.activities(id,annex,data) values(parent+i,item->>'annex',item);
  end loop;
end $$;
insert into public.dydem_critical_config(activity_id,included,predecessors)
values(970000102,true,array[970000101]::bigint[]);
set constraints all immediate;
set constraints all deferred;
insert into public.dydem_critical_config(activity_id,included,predecessors)
select i,true,array[970000100]::bigint[] from unnest(array[970000101,970000103,970000104,970000105,970000106]) i;
set constraints all immediate;
do $$
declare
  d date := (statement_timestamp() at time zone 'America/Mexico_City')::date;
  a jsonb;
begin
  select data into strict a from public.activities where id=970000101;
  if (a->>'start',a->>'end',a#>>'{proposalStarts,0}',a->>'revisedEnd') is distinct from
    ((d-20)::text,(d-20)::text,(d+7)::text,(d+12)::text) or a ? 'additionalEnds'
    or (a#>>'{flexReferences,0,start}',a#>>'{flexReferences,0,end}') is distinct from ((d+6)::text,(d+11)::text)
  then raise exception 'La propuesta vigente no conservó duración, número e historial'; end if;
  select data into strict a from public.activities where id=970000102;
  if (a->>'start',a->>'end') is distinct from ((d+14)::text,(d+15)::text)
  then raise exception 'La descendiente no conservó su separación'; end if;
  if exists(select from public.activities where id between 970000103 and 970000106 and revision<>1)
  then raise exception 'Se movió una fecha histórica, libre, compatible o con relación SS'; end if;
  if exists(select from dydem_private.flex_write where xid=txid_current())
  then raise exception 'Quedaron escrituras derivadas pendientes'; end if;
end $$;
rollback;
