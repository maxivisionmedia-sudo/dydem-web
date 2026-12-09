-- Display order is shared and independent of the construction schedule.
create table public.dydem_gantt_order (
 category text primary key,
 activity_ids bigint[] not null,
 version uuid not null default gen_random_uuid()
);
alter table public.dydem_gantt_order enable row level security;
revoke all on public.dydem_gantt_order from public,anon,authenticated;
grant select,insert,update on public.dydem_gantt_order to authenticated;
create policy order_read on public.dydem_gantt_order for select to authenticated using (public.is_active_user());
create policy order_add on public.dydem_gantt_order for insert to authenticated with check (public.is_dydem_admin());
create policy order_edit on public.dydem_gantt_order for update to authenticated using (public.is_dydem_admin()) with check (public.is_dydem_admin());

create function public.dydem_save_gantt_order(p_category text,p_ids bigint[],p_version uuid)
returns public.dydem_gantt_order language plpgsql security invoker set search_path='' as $$
declare saved public.dydem_gantt_order;
begin
 if not public.is_dydem_admin() then raise exception 'Solo un administrador puede ordenar actividades.'; end if;
 if p_ids is null or not exists(select from public.activities where deleted_at is null and coalesce(data->>'workCategory','')=p_category)
 or (select array_agg(id order by id) from public.activities where deleted_at is null and coalesce(data->>'workCategory','')=p_category)
 is distinct from (select array_agg(id order by id) from unnest(p_ids) as s(id)) then
  raise exception 'Las actividades del rubro cambiaron. Actualiza el Gantt y vuelve a ordenar.';
 end if;
 if p_version is null then
  insert into public.dydem_gantt_order(category,activity_ids) values (p_category,p_ids) on conflict do nothing returning * into saved;
 else
  update public.dydem_gantt_order set activity_ids=p_ids,version=gen_random_uuid()
  where category=p_category and version=p_version returning * into saved;
 end if;
 if saved.version is null then raise exception 'Otra persona cambió el orden. Actualiza el Gantt y revisa su cambio.'; end if;
 return saved;
end $$;
revoke all on function public.dydem_save_gantt_order(text,bigint[],uuid) from public,anon;
grant execute on function public.dydem_save_gantt_order(text,bigint[],uuid) to authenticated;

create table dydem_private.activity_creation_requests (
 account_id uuid not null,request_id uuid not null,activity_id bigint not null,arguments jsonb not null,
 primary key(account_id,request_id)
);
alter table dydem_private.activity_creation_requests enable row level security;
revoke all on dydem_private.activity_creation_requests from public,anon,authenticated;
grant select,insert on dydem_private.activity_creation_requests to authenticated;
create policy creation_own_read on dydem_private.activity_creation_requests for select to authenticated
 using (account_id=(select auth.uid()) and public.dydem_has_activity_access(activity_id));
create policy creation_own_add on dydem_private.activity_creation_requests for insert to authenticated
 with check (account_id=(select auth.uid()) and public.dydem_can('add') and public.dydem_has_activity_access(activity_id));
create function public.dydem_create_planned_activity(p_request uuid,p_title text,p_category text,p_start date,p_end date,p_predecessor bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare item jsonb; patched jsonb; activity bigint; previous dydem_private.activity_creation_requests;
 args jsonb:=jsonb_build_array(p_title,p_category,p_start,p_end,p_predecessor);
begin
 if auth.uid() is null or not public.dydem_can('add') or not public.dydem_has_project_access('00000000-0000-4000-8000-00000000d1de') then raise exception 'No tienes permiso para agregar actividades.'; end if;
 if p_request is null then raise exception 'Falta la referencia de captura.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
 select * into previous from dydem_private.activity_creation_requests where account_id=auth.uid() and request_id=p_request;
 if found then
  if args is distinct from previous.arguments then raise exception 'Esta captura ya fue guardada con otros datos. Vuelve a abrir el formulario.'; end if;
  select jsonb_build_object('id',id,'data',data,'revision',revision) into strict item from public.activities where id=previous.activity_id and deleted_at is null;
  return item;
 end if;
 if (p_start is null)<>(p_end is null) or p_end<p_start then raise exception 'Indica inicio y fin, con el fin igual o posterior al inicio.'; end if;
 item:=public.create_category_activity(p_title,p_category); activity:=(item->>'id')::bigint;
 if p_start is not null then
  patched:=(item->'data')||jsonb_build_object('start',p_start,'end',p_end);
  if public.is_dydem_admin() then item:=public.update_activity(activity,(item->>'revision')::integer,patched);
  else item:=public.update_activity_custom(activity,(item->>'revision')::integer,patched); end if;
 end if;
 if p_predecessor is not null then
  perform public.dydem_save_plan_links(activity,true,array[p_predecessor],'{}',null,(item->>'revision')::integer);
 end if;
 insert into dydem_private.activity_creation_requests values(auth.uid(),p_request,activity,args);
 return item;
end $$;
revoke all on function public.dydem_create_planned_activity(uuid,text,text,date,date,bigint) from public,anon;
grant execute on function public.dydem_create_planned_activity(uuid,text,text,date,date,bigint) to authenticated;

-- Extend the existing per-account undo receipt to cover display ordering.
do $migration$
declare capture text:=pg_get_functiondef('dydem_private.capture_planning_change()'::regprocedure);
 undo_fn text:=pg_get_functiondef('public.dydem_undo_planning_change(uuid)'::regprocedure);
 gate text:='exists(select 1 from public.dydem_critical_config where activity_id=aid or aid=any(predecessors))';
begin
 if strpos(capture,'elsif tg_table_name=''dydem_critical_config'' then')=0
 or strpos(undo_fn,'elsif kind=''gantt'' then')=0 or strpos(undo_fn,'when ''gantt'' then')=0
 or strpos(undo_fn,gate)=0 then raise exception 'La versión del historial cambió.';end if;
 execute replace(capture,'elsif tg_table_name=''dydem_critical_config'' then',$new$
 elsif tg_table_name='dydem_gantt_order' then
  entry:='order:'||(item->>'category');label_text:='orden de filas · '||coalesce(nullif(item->>'category',''),'Sin rubro asignado');
 elsif tg_table_name='dydem_critical_config' then$new$);
 undo_fn:=replace(undo_fn,'public.work_categories,public.dydem_plan_records','public.work_categories,public.dydem_gantt_order,public.dydem_plan_records');
 undo_fn:=replace(undo_fn,'elsif kind=''gantt'' then',$new$
 elsif kind='order' then
  if not public.is_dydem_admin() then raise exception 'Se requiere acceso de administrador.'; end if;
  select to_jsonb(o) into actual from public.dydem_gantt_order o where category=item->>'category' for update;
 elsif kind='gantt' then$new$);
 undo_fn:=replace(undo_fn,'when ''gantt'' then',$new$
 when 'order' then
  if prev is null then delete from public.dydem_gantt_order where category=item->>'category';
  else update public.dydem_gantt_order set activity_ids=array(select jsonb_array_elements_text(prev->'activity_ids')::bigint),version=gen_random_uuid()
   where category=item->>'category';end if;
 when 'gantt' then$new$);
 -- A relation created by the same capture is undone in the same transaction.
 execute replace(undo_fn,gate,$new$exists(select 1 from public.dydem_critical_config c where aid=any(c.predecessors)
 or c.activity_id=aid and (h.changes->('gantt:'||aid)->'before') is distinct from 'null'::jsonb)$new$);
end $migration$;
create trigger capture_planning_change after insert or update or delete on public.dydem_gantt_order
 for each row execute function dydem_private.capture_planning_change();
