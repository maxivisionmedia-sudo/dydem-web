-- A dependency edit can move the child and then its descendants. Only the first
-- derived write should launch the existing graph traversal.
alter table dydem_private.flex_write
  add column propagate boolean not null default false;
do $$
declare
  old_guard constant text := 'and activity_id=new.id and payload=new.data) then return null;';
  def text := pg_get_functiondef('dydem_private.flex_cascade()'::regprocedure);
begin
  if strpos(def,old_guard)=0 then raise exception 'No se reconoce el disparador de fechas flexibles.'; end if;
  execute replace(def,old_guard,'and activity_id=new.id and payload=new.data and not propagate) then return null;');
end $$;

create function dydem_private.align_linked_proposal() returns trigger
language plpgsql security definer set search_path='' set jit=off as $$
declare
  today date := (statement_timestamp() at time zone 'America/Mexico_City')::date;
  child public.activities%rowtype;
  active record;
  cal jsonb;
  first_day date;
  shifted jsonb;
begin
  if public.dydem_restoring_planning_change() then return null; end if;
  perform pg_advisory_xact_lock(7112026,42);
  select * into child from public.activities where id=new.activity_id and deleted_at is null for update;
  if not found or dydem_private.flex_started(child.data) then return null; end if;

  select * into active from dydem_private.fs_windows(child.data) order by num desc limit 1;
  if active.starts is null or active.ends is null or active.ends<today
     or dydem_private.is_free_proposal(child.data,active.num) then return null; end if;
  if not coalesce((child.data#>>'{fieldPlan,natural}')::boolean,false) then
    select payload into cal from public.dydem_plan_records where kind='calendar' order by key limit 1;
  end if;

  -- Read the final graph and rule types, including edits made after the config upsert.
  select max(dydem_private.fs_release(dydem_private.fs_finish(p.data,today),e.lag,cal is null,cal))
    into first_day from dydem_private.fs_edges e join public.activities p on p.id=e.parent
    where e.child=child.id;
  if first_day is null or active.starts>=first_day then return null; end if;

  -- A newly binding constraint only moves the interval as far as needed.
  shifted:=dydem_private.flex_shift(child.data-'diagramBasis',null,first_day,cal,today);
  insert into dydem_private.flex_write(xid,activity_id,payload,propagate)
    values(txid_current(),child.id,shifted,true);
  update public.activities set data=shifted,revision=revision+1,updated_at=now(),updated_by=auth.uid()
    where id=child.id;
  insert into public.activity_history(activity_id,changed_by,action,old_data,new_data)
    values(child.id,auth.uid(),'update',child.data,shifted);
  delete from dydem_private.flex_write where xid=txid_current() and activity_id=child.id;
  return null;
end $$;
revoke all on function dydem_private.align_linked_proposal() from public,anon,authenticated;

-- PostgreSQL queues same-event triggers by name. Align first, then let the
-- existing check_fs_links validate the final graph in this same transaction.
create constraint trigger align_fs_links after insert or update of predecessors on public.dydem_critical_config
  deferrable initially deferred for each row
  when (not public.dydem_restoring_planning_change())
  execute function dydem_private.align_linked_proposal();
