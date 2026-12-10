-- Capture the effective edges while the activity is still visible to flex_edges.
-- The existing AFTER trigger still detaches references to an endpoint or archived child.
create function dydem_private.bridge_deleted_activity() returns trigger
language plpgsql security definer set search_path='' set jit=off as $$
declare
  outgoing record;
  incoming record;
  deps bigint[];
  rules jsonb;
  patched jsonb;
  kind text;
  delay integer;
begin
  perform pg_advisory_xact_lock(7112026,42);
  if not exists(select from dydem_private.flex_edges where child=old.id) then return new; end if;

  for outgoing in
    select e.child,e.relation,e.lag,a.data,a.annex,a.project_id,c.included,c.predecessors
      from dydem_private.flex_edges e join public.activities a on a.id=e.child
      left join public.dydem_critical_config c on c.activity_id=a.id
      where e.parent=old.id and e.child<>old.id order by e.child for update of a
  loop
    -- A legacy child may have other effective parents without a Gantt configuration.
    deps:=array_remove(coalesce(outgoing.predecessors,array(
      select e.parent from dydem_private.flex_edges e where e.child=outgoing.child order by e.parent
    )),old.id);
    rules:=coalesce(outgoing.data#>'{fieldPlan,rules}','{}'::jsonb)-old.id::text;

    for incoming in
      with recursive descendants(id) as (
        select outgoing.child
        union select e.child from dydem_private.flex_edges e join descendants d on e.parent=d.id
          where e.child<>old.id and e.parent<>old.id
      )
      select e.parent,e.relation,e.lag,a.annex,a.project_id,
             exists(select from descendants where id=e.parent) as cyclic
        from dydem_private.flex_edges e
        join public.activities a on a.id=e.parent where e.child=old.id order by e.parent
    loop
      if incoming.parent in (old.id,outgoing.child) or incoming.parent=any(deps) then continue; end if;
      if old.project_id<>outgoing.project_id or old.project_id<>incoming.project_id then
        raise exception 'Las actividades de la cadena pertenecen a espacios de obra distintos.';
      end if;
      -- Contraction of an acyclic graph is safe. Protect imported graphs containing a cycle.
      if incoming.cyclic then
        raise exception 'El vínculo de % a % formaría un ciclo. Revisa sus dependencias.',incoming.annex,outgoing.annex;
      end if;
      kind:=left(incoming.relation,1)||right(outgoing.relation,1);
      delay:=incoming.lag+outgoing.lag;
      if kind='FS' then delay:=greatest(0,delay); end if;
      if abs(delay)>999 then
        raise exception 'El desfase de % a % supera 999 jornadas. Ajusta los desfases antes de eliminar.',incoming.annex,outgoing.annex;
      end if;
      deps:=array_append(deps,incoming.parent);
      if kind='FS' and delay=0 then rules:=rules-incoming.parent::text;
      else rules:=rules||jsonb_build_object(incoming.parent::text,jsonb_build_object('type',kind,'lag',delay)); end if;
    end loop;

    if cardinality(deps)>120 then
      raise exception 'La actividad % superaría el máximo de 120 predecesoras. Revisa sus vínculos antes de eliminar.',outgoing.annex;
    end if;
    insert into public.dydem_critical_config(activity_id,included,predecessors,updated_at,updated_by)
      values(outgoing.child,coalesce(outgoing.included,true),deps,now(),auth.uid())
      on conflict(activity_id) do update set predecessors=excluded.predecessors,
        updated_at=excluded.updated_at,updated_by=excluded.updated_by;
    if rules<>coalesce(outgoing.data#>'{fieldPlan,rules}','{}'::jsonb) then
      patched:=jsonb_set(outgoing.data,'{fieldPlan}',coalesce(outgoing.data->'fieldPlan','{}'::jsonb)
        ||jsonb_build_object('rules',rules));
      update public.activities set data=patched,revision=revision+1,updated_at=now(),updated_by=auth.uid()
        where id=outgoing.child;
      insert into public.activity_history(activity_id,changed_by,action,old_data,new_data)
        values(outgoing.child,auth.uid(),'update',outgoing.data,patched);
    end if;
  end loop;
  return new;
end $$;
revoke all on function dydem_private.bridge_deleted_activity() from public,anon,authenticated;
create trigger bridge_deleted_activity before update of deleted_at on public.activities
for each row when(old.deleted_at is null and new.deleted_at is not null and not public.dydem_restoring_planning_change())
execute function dydem_private.bridge_deleted_activity();

-- Undo validates the entire snapshot first. Restore deleted activities before
-- asking the existing link setter to restore edges referring to them.
do $$
declare
  def text:=pg_get_functiondef('public.dydem_undo_planning_change(uuid)'::regprocedure);
  marker constant text:=E'end loop;\n for part in select key,value from jsonb_each(h.changes) loop';
begin
  if strpos(def,marker)=0 then raise exception 'No se reconoce el orden de restauración.'; end if;
  execute replace(def,marker,$body$end loop;
 for part in select key,value from jsonb_each(h.changes) with ordinality e(key,value,seq)
   order by case when key like 'activity:%' and value->'before'->>'deleted_at' is null
     and value->'after'->>'deleted_at' is not null then 0 else 1 end, seq loop$body$);
end $$;
