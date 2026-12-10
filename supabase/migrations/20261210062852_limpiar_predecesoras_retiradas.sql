-- A soft delete must detach incoming edges in the same transaction as the activity.
-- Keep the configuration row, even when the last predecessor is removed: an empty
-- configuration takes precedence over legacy links.
create function dydem_private.detach_deleted_predecessor() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(7112026,42);
  update public.dydem_critical_config
     set predecessors=array_remove(predecessors,new.id),updated_at=now(),updated_by=auth.uid()
   where new.id=any(predecessors);
  return null;
end $$;
revoke all on function dydem_private.detach_deleted_predecessor() from public,anon,authenticated;

create trigger detach_deleted_predecessor after update of deleted_at on public.activities
for each row when (old.deleted_at is null and new.deleted_at is not null
  and not public.dydem_restoring_planning_change())
execute function dydem_private.detach_deleted_predecessor();

-- Serialize delete and link creation before taking row locks or checking which
-- activities still exist. Both RPCs keep their authorization and revision checks.
do $$
declare
  lock_sql constant text := 'perform pg_advisory_xact_lock(7112026,42);';
  ref regprocedure; old_ddl text; marker text;
begin
  ref:='public.delete_activity(bigint,integer)'::regprocedure;
  old_ddl:=pg_get_functiondef(ref);
  marker:='select * into v_record from public.activities';
  if strpos(old_ddl,marker)=0 then raise exception 'No se reconoce la función de eliminación'; end if;
  execute replace(old_ddl,marker,lock_sql||chr(10)||' '||marker);

  ref:='public.dydem_set_critical_activity(bigint,boolean,bigint[])'::regprocedure;
  old_ddl:=pg_get_functiondef(ref);
  marker:='if not exists(select 1 from public.activities where id=p_activity_id';
  if strpos(old_ddl,marker)=0 or strpos(old_ddl,lock_sql)=0 then raise exception 'No se reconoce la función de dependencias'; end if;
  execute replace(replace(old_ddl,lock_sql,''),marker,lock_sql||chr(10)||' '||marker);
end $$;

-- Repair earlier deletions without rebuilding or reordering the surviving links.
select pg_advisory_xact_lock(7112026,42);
update public.dydem_critical_config c
   set predecessors=array(select p.id from unnest(c.predecessors) with ordinality p(id,seq)
       join public.activities a on a.id=p.id and a.deleted_at is null order by p.seq),
       updated_at=now(),updated_by=auth.uid()
 where exists(select from unnest(c.predecessors) p(id) where not exists(
       select from public.activities a where a.id=p.id and a.deleted_at is null));
