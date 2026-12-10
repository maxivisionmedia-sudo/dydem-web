-- Integration test in a migrated database. All fixture writes are rolled back.
begin;
insert into public.activities(id,annex,data)
select id,annex,jsonb_build_object('id',id,'annex',annex,'weekCode','2099-S48',
  'title','Prueba de predecesoras','progress',0,'start',case when id>970002102 then '2099-12-02' else '2099-11-30' end,
  'end',case when id>970002102 then '2099-12-02' else '2099-11-30' end)
from (values(970002101,'2099-48-901'),(970002102,'2099-48-902'),
  (970002103,'2099-48-903'),(970002104,'2099-48-904')) as a(id,annex);
insert into public.dydem_critical_config(activity_id,included,predecessors)
values(970002103,true,array[970002101,970002102]::bigint[]),(970002104,false,array[970002101]::bigint[]);
set constraints all immediate;
set constraints all deferred;
create temporary table expected_plans on commit drop as
  select id,revision,data from public.activities where id in (970002102,970002103,970002104);
update public.activities set deleted_at=now() where id=970002101;
set constraints all immediate;
do $$begin
 if (select predecessors from public.dydem_critical_config where activity_id=970002103) is distinct from array[970002102]::bigint[]
    or not exists(select from public.dydem_critical_config where activity_id=970002104 and not included and predecessors='{}'::bigint[]) then
   raise exception 'No se conservaron las predecesoras vigentes y la configuración'; end if;
 if exists(select * from expected_plans except select id,revision,data from public.activities) then
   raise exception 'Se alteró la programación al retirar la predecesora'; end if;
end $$;
rollback;
