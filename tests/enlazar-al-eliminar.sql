-- Run in a migrated test database. Only synthetic activities are used.
begin;
insert into public.activities(id,annex,data)
select 970005100+i,'2099-44-'||(800+i)::text,jsonb_build_object(
  'id',970005100+i,'annex','2099-44-'||(800+i)::text,'weekCode','2099-S44',
  'title','Prueba de cadena','start',date '2099-11-01'+i*8,'end',date '2099-11-01'+i*8,'progress',0
) || case i
 when 3 then '{"fieldPlan":{"rules":{"970005102":{"type":"SS","lag":2}}}}'
 when 5 then '{"fieldPlan":{"rules":{"970005103":{"type":"FF","lag":1},"970005101":{"type":"SS","lag":4}}}}'
 when 8 then '{"after":"970005107"}'
 when 9 then '{"after":"970005108"}'
 else '{}' end::jsonb
from generate_series(1,9) i;
insert into public.dydem_critical_config(activity_id,included,predecessors) values
 (970005103,true,array[970005101,970005102]),(970005104,false,array[970005103]),
 (970005105,true,array[970005101,970005103,970005104]),(970005106,true,array[970005104]);
set constraints all immediate;
set constraints all deferred;
create temporary table initial_dates on commit drop as select id,data->'start' as s,data->'end' as e from public.activities where id between 970005101 and 970005109;

update public.activities set deleted_at=now() where id=970005103;
set constraints all immediate;
do $$begin
 if not exists(select from public.dydem_critical_config where activity_id=970005104 and not included
               and predecessors=array[970005101,970005102]::bigint[]) then
   raise exception 'Error al conectar dos predecesoras con la primera sucesora'; end if;
 if not exists(select from public.dydem_critical_config where activity_id=970005105
               and predecessors=array[970005101,970005104,970005102]::bigint[]) then
   raise exception 'Se perdió o duplicó una relación'; end if;
 if (select data#>'{fieldPlan,rules}' from public.activities where id=970005105) is distinct from
    '{"970005101":{"type":"SS","lag":4},"970005102":{"type":"SF","lag":3}}'::jsonb then
   raise exception 'No se conservaron la regla explícita y el desfase heredado'; end if;
 if (select data#>'{fieldPlan,rules}' from public.activities where id=970005104) is distinct from
    '{"970005102":{"type":"SS","lag":2}}'::jsonb then raise exception 'Regla de inicio incorrecta'; end if;
 if exists(select id,s,e from initial_dates except select id,data->'start',data->'end' from public.activities)
   then raise exception 'Las fechas compatibles cambiaron'; end if;
end $$;

set constraints all deferred;
update public.activities set deleted_at=now() where id=970005104;
update public.activities set deleted_at=now() where id=970005108;
set constraints all immediate;
do $$begin
 if not exists(select from public.dydem_critical_config where activity_id=970005106
               and predecessors=array[970005101,970005102]::bigint[]) then raise exception 'Se rompió la cadena al eliminar dos intermedias'; end if;
 if not exists(select from dydem_private.flex_edges where child=970005109 and parent=970005107 and relation='FS') then
   raise exception 'No se reconstruyó el vínculo antiguo'; end if;
 if exists(select from dydem_private.flex_edges where child between 970005101 and 970005109
           and (parent=child or parent in(970005103,970005104,970005108))) then raise exception 'Quedó un vínculo inválido'; end if;
end $$;
rollback;
