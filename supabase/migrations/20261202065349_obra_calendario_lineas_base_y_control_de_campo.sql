create table public.dydem_plan_records(
 kind text not null check(kind in ('calendar','baseline','budget','drawing')),
 key text not null check(length(key) between 1 and 320),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 version uuid not null default gen_random_uuid(),
 changed_at timestamptz not null default clock_timestamp(),
 primary key(kind,key)
);
alter table public.dydem_plan_records enable row level security;
revoke all on public.dydem_plan_records from public,anon,authenticated;
grant select,insert,update on public.dydem_plan_records to authenticated;
create policy plan_read on public.dydem_plan_records for select to authenticated using (
 public.dydem_has_project_access('00000000-0000-4000-8000-00000000d1de') and (kind not in ('budget','baseline') or public.is_dydem_admin()));
create policy plan_add on public.dydem_plan_records for insert to authenticated with check(public.is_dydem_admin());
create policy plan_edit on public.dydem_plan_records for update to authenticated using(public.is_dydem_admin() and kind in ('calendar','budget'))
 with check(public.is_dydem_admin() and kind in ('calendar','budget'));

create function dydem_private.validate_plan_record() returns trigger
language plpgsql set search_path='' as $$
declare p jsonb:=new.payload; v text; 
begin
 if tg_op='UPDATE' and (new.kind,new.key) is distinct from (old.kind,old.key) then raise exception 'La clave es permanente.'; end if;
 if new.kind='calendar' then
  if new.key<>'obra' or not (p ?& array['week','closed']) or jsonb_typeof(p->'week')<>'array'
    or jsonb_array_length(p->'week') not between 1 and 7 or jsonb_typeof(p->'closed')<>'array' or jsonb_array_length(p->'closed')>1000
    or exists(select 1 from jsonb_array_elements(p->'week') w where jsonb_typeof(w)<>'number' or w::text !~ '^[0-6]$')
    or exists(select 1 from jsonb_array_elements(p->'week') w group by w having count(*)>1)
    or exists(select 1 from jsonb_array_elements(p->'closed') d group by d having count(*)>1)
   then raise exception 'Revisa las jornadas y los cierres de planta.'; end if;
  for v in select jsonb_array_elements_text(p->'closed') loop
   if v is null or v !~ '^\d{4}-\d{2}-\d{2}$' or to_char(v::date,'YYYY-MM-DD')<>v then raise exception 'Fecha de cierre inválida.'; end if;
  end loop;
 elsif new.kind='budget' then
  foreach v in array array['approved','committed','final'] loop
   if jsonb_typeof(p->v) is distinct from 'number' or (p->>v)::numeric not between 0 and 999999999999.99 then
    raise exception 'Importe fuera de rango.'; end if;
  end loop;
 elsif new.kind='drawing' then
  if not (p ?& array['name','revision','path']) or coalesce(length(trim(p->>'name')),0) not between 1 and 160
    or coalesce(length(trim(p->>'revision')),0) not between 1 and 100
    or coalesce(p->>'path','') !~ '^00000000-0000-4000-8000-00000000d1de/[a-fA-F0-9-]{36}\.(png|jpg|jpeg|webp)$'
   then raise exception 'Plano o revisión inválidos.'; end if;
  if not exists(select 1 from storage.objects where bucket_id='dydem-drawings' and name=(p->>'path')) then raise exception 'Sube el archivo antes de registrar la revisión.'; end if;
 elsif new.kind='baseline' then
  if coalesce(length(trim(p->>'name')),0) not between 1 and 160 or jsonb_typeof(p->'rows') is distinct from 'object'
   then raise exception 'Línea base inválida.';end if;
 end if;
 new.version:=gen_random_uuid();new.changed_at:=clock_timestamp();return new;
end $$;
create trigger validate_plan_record before insert or update on public.dydem_plan_records for each row execute function dydem_private.validate_plan_record();

create function public.dydem_put_plan_record(p_kind text,p_key text,p_payload jsonb,p_version uuid) returns public.dydem_plan_records
language plpgsql security invoker set search_path='' as $$
declare r public.dydem_plan_records;
begin
 if not public.is_dydem_admin() then raise exception 'Solo el administrador puede hacer este cambio.';end if;
 if p_version is null then
  insert into public.dydem_plan_records(kind,key,payload) values(p_kind,p_key,p_payload) on conflict do nothing returning * into r;
 else
  update public.dydem_plan_records set payload=p_payload where kind=p_kind and key=p_key and version=p_version returning * into r;
 end if;
 if r.key is null then raise exception 'Otra persona cambió este registro. Vuelve a abrirlo antes de guardar.';end if;
 return r;
end $$;
revoke all on function public.dydem_put_plan_record(text,text,jsonb,uuid) from public,anon;
grant execute on function public.dydem_put_plan_record(text,text,jsonb,uuid) to authenticated;

-- Compare the inputs used for the displayed schedule before approving an immutable snapshot.
create function public.dydem_freeze_plan(p_key text,p_name text,p_rows jsonb,p_revisions jsonb,p_links jsonb,p_calendar uuid)
returns public.dydem_plan_records language plpgsql security definer set search_path='' as $$
declare actual_rows jsonb; links jsonb; current_calendar uuid; r public.dydem_plan_records;
begin
 if not public.is_dydem_admin() or not public.dydem_has_project_access('00000000-0000-4000-8000-00000000d1de') then raise exception 'Se requiere acceso de administrador.';end if;
 lock table public.activities,public.dydem_critical_config,public.dydem_plan_records in share row exclusive mode nowait;
 select coalesce(jsonb_object_agg(id::text,revision),'{}') into actual_rows from public.activities where deleted_at is null and public.dydem_has_project_access(project_id);
 select coalesce(jsonb_object_agg(c.activity_id::text,jsonb_build_array(c.included,c.predecessors)),'{}') into links
  from public.dydem_critical_config c where actual_rows ? c.activity_id::text;
 select version into current_calendar from public.dydem_plan_records where kind='calendar' and key='obra';
 if current_calendar is distinct from p_calendar or actual_rows is distinct from p_revisions or links is distinct from p_links
  or (select array_agg(k order by k) from jsonb_object_keys(p_rows) k) is distinct from
     (select array_agg(k order by k) from jsonb_object_keys(actual_rows) k) then
  raise exception 'El programa cambió. Actualiza el Gantt antes de aprobar la línea base.';end if;
 select * into r from public.dydem_put_plan_record('baseline',p_key,jsonb_build_object('name',p_name,'rows',p_rows,'approvedBy',auth.uid()),null);
 return r;
end $$;
revoke all on function public.dydem_freeze_plan(text,text,jsonb,jsonb,jsonb,uuid) from public,anon;
grant execute on function public.dydem_freeze_plan(text,text,jsonb,jsonb,jsonb,uuid) to authenticated;

create function public.dydem_save_plan_links(p_id bigint,p_included boolean,p_deps bigint[],p_rules jsonb,p_old jsonb,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb; a public.activities; result jsonb; entry record; rules jsonb:=coalesce(p_rules,'{}');
begin
 if not public.is_dydem_admin() or not public.dydem_has_activity_access(p_id) then raise exception 'Se requiere acceso de administrador.';end if;
 perform pg_advisory_xact_lock(7112026,42);
 select * into strict a from public.activities where id=p_id and deleted_at is null for update;
 select jsonb_build_array(included,predecessors) into prior from public.dydem_critical_config where activity_id=p_id;
 if a.revision<>p_revision or prior is distinct from nullif(p_old,'null') then raise exception 'La actividad o sus dependencias cambiaron. Actualiza el Gantt.';end if;
 for entry in select * from jsonb_each(rules) loop
  if not(entry.key::bigint=any(p_deps)) or coalesce(entry.value->>'type','') not in ('FS','SS','FF','SF')
   or coalesce(entry.value->>'lag','') !~ '^-?[0-9]{1,3}$' then raise exception 'Relación o desfase inválido.'; end if;
 end loop;
 result:=public.dydem_set_critical_activity(p_id,p_included,p_deps);
 if coalesce(a.data->'fieldPlan'->'rules','{}')<>rules then
  perform public.update_activity(p_id,a.revision,jsonb_set(a.data,'{fieldPlan}',coalesce(a.data->'fieldPlan','{}')||jsonb_build_object('rules',rules)));
 end if;
 if exists(
  with recursive live as materialized(select id,data from public.activities where deleted_at is null),
  edges(child,parent) as materialized(
   select c.activity_id,unnest(c.predecessors) from public.dydem_critical_config c join live l on l.id=c.activity_id
   union select l.id,p.id from live l join live p on p.id<>l.id and (l.data->>'after'=p.id::text or p.data->>'before'=l.id::text)
    where not exists(select 1 from public.dydem_critical_config c where c.activity_id=l.id)
  ), ancestors(id) as(select parent from edges where child=p_id union select parent from edges join ancestors on child=ancestors.id)
  select 1 from ancestors where id=p_id) then raise exception 'La relación formaría un ciclo.'; end if;
 return result;
end $$;
revoke all on function public.dydem_save_plan_links(bigint,boolean,bigint[],jsonb,jsonb,integer) from public,anon;
grant execute on function public.dydem_save_plan_links(bigint,boolean,bigint[],jsonb,jsonb,integer) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('dydem-drawings','dydem-drawings',false,26214400,array['image/png','image/jpeg','image/webp']);
create policy drawing_read on storage.objects for select to authenticated using(bucket_id='dydem-drawings'
 and public.dydem_has_project_access('00000000-0000-4000-8000-00000000d1de')
 and (public.is_dydem_admin() or exists(select 1 from public.dydem_plan_records d where d.kind='drawing' and d.payload->>'path'=storage.objects.name)));
create policy drawing_upload on storage.objects for insert to authenticated with check(bucket_id='dydem-drawings' and public.is_dydem_admin()
 and name ~ '^00000000-0000-4000-8000-00000000d1de/[a-fA-F0-9-]{36}\.(png|jpg|jpeg|webp)$');
create policy drawing_cleanup on storage.objects for delete to authenticated using(bucket_id='dydem-drawings' and public.is_dydem_admin()
 and not exists(select 1 from public.dydem_plan_records d where d.kind='drawing' and d.payload->>'path'=storage.objects.name));
create unique index dydem_plan_drawing_revision on public.dydem_plan_records(lower(trim(payload->>'name')),lower(trim(payload->>'revision'))) where kind='drawing';
create function public.dydem_write_blocker(p_id bigint,p_revision int,p_item jsonb,p_remove boolean default false) returns boolean
language plpgsql security definer set search_path='' as $$
declare a public.activities; f jsonb; issues jsonb; prior jsonb; item jsonb; ident uuid:=(p_item->>'id')::uuid;
 actor uuid:=auth.uid(); responsible uuid; payload jsonb;
begin
 if actor is null or not public.dydem_has_activity_access(p_id) then raise exception 'Acceso restringido.';end if;
 select * into strict a from public.activities where id=p_id and deleted_at is null for update;
 if a.revision<>p_revision then raise exception 'La actividad cambió. Ábrela de nuevo antes de guardar.';end if;
 f:=coalesce(a.data->'fieldPlan','{}');issues:=coalesce(f->'blockers','[]'); 
 select x into prior from jsonb_array_elements(issues) x where x->>'id'=ident::text;
 if ident is null or (p_remove and prior is null) then raise exception 'Bloqueo no disponible.';end if;
 if not public.is_dydem_admin() and (not public.dydem_can('comment') or p_remove or (prior is not null and actor::text is distinct from prior->>'owner' and actor::text is distinct from prior->>'createdBy')) then
  raise exception 'Permisos insuficientes para editar el bloqueo.';end if;
 if p_remove then item:=null;
 else
  responsible:=(p_item->>'owner')::uuid;
  if not exists(select 1 from public.profiles where id=responsible and active) or coalesce(length(trim(p_item->>'title')),0) not between 1 and 600
   or coalesce(p_item->>'status','') not in ('open','working','closed') or coalesce(p_item->>'due','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Indica descripción, responsable, fecha y estado.'; end if;
  perform (p_item->>'due')::date;
  item:=jsonb_build_object('id',ident,'title',trim(p_item->>'title'),'owner',responsible,'due',p_item->>'due','status',p_item->>'status',
   'createdBy',coalesce(prior->>'createdBy',actor::text));
 end if;
 select coalesce(jsonb_agg(x order by pos),'[]') into issues from jsonb_array_elements(issues) with ordinality z(x,pos) where x->>'id'<>ident::text;
 if item is not null then issues:=issues||jsonb_build_array(item);end if;
 payload:=jsonb_set(a.data,'{fieldPlan}',f||jsonb_build_object('blockers',issues));
 update public.activities set data=payload,revision=revision+1,updated_at=now(),updated_by=actor where id=a.id;
 insert into public.activity_history(activity_id,changed_by,action,old_data,new_data) values(a.id,actor,'update',a.data,payload);
 return true;
end $$;
revoke all on function public.dydem_write_blocker(bigint,int,jsonb,boolean) from public,anon;
grant execute on function public.dydem_write_blocker(bigint,int,jsonb,boolean) to authenticated;

create or replace function dydem_private.capture_planning_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid := auth.uid();
 prior jsonb := to_jsonb(old); result jsonb := to_jsonb(new);
 item jsonb := coalesce(result,prior); entry text; label_text text;
 profile_state jsonb; head dydem_private.planning_undo%rowtype;
 can_restore boolean := true; original jsonb; pid uuid;
begin
 if actor_id is null then return null; end if;
 if tg_table_name='activities' then
  pid:=(item->>'project_id')::uuid;
  if tg_op='UPDATE' and prior->'data'=result->'data' and prior->'deleted_at'=result->'deleted_at' then return null; end if;
  entry:='activity:'||(item->>'id');
  if tg_op='DELETE' then can_restore:=false; label_text:='eliminación definitiva';
  elsif tg_op='INSERT' then label_text:='creación de actividad';
  elsif prior->'deleted_at' is distinct from result->'deleted_at' then label_text:='eliminación de actividad';
  elsif exists(select 1 from unnest(array['attachments','proposalAttachments','reviewAttachments']) k
       where coalesce(prior->'data'->k,'[]')<>coalesce(result->'data'->k,'[]')) then
   label_text:='cambio de archivos'; can_restore:=false;
  elsif exists(select 1 from unnest(array['start','end','revisedEnd','additionalEnds']) k
       where prior->'data'->k is distinct from result->'data'->k) then label_text:='cambio de fechas';
  elsif prior->'data'->'workCategory' is distinct from result->'data'->'workCategory' then label_text:='cambio de rubro';
  else label_text:='edición de actividad'; end if;
  label_text:=label_text||coalesce(' · '||nullif(item->>'annex',''),'');
 elsif tg_table_name='dydem_critical_config' then
  if tg_op='UPDATE' and prior->'included'=result->'included' and prior->'predecessors'=result->'predecessors' then return null; end if;
  entry:='gantt:'||(item->>'activity_id'); label_text:='cambio en el Gantt';
  select project_id into pid from public.activities where id=(item->>'activity_id')::bigint;
 elsif tg_table_name='activity_comments' then
  pid:=(item->>'project_id')::uuid;
  entry:='comment:'||(item->>'id');
  label_text:=case when tg_op='DELETE' then 'eliminación de comentario' else 'comentario añadido' end;
 elsif tg_table_name='dydem_plan_records' then
  entry:='plan:'||(item->>'kind')||':'||(item->>'key');
  label_text:=case item->>'kind' when 'calendar' then 'calendario laboral' when 'baseline' then 'aprobación de línea base' when 'drawing' then 'registro de plano' else 'presupuesto de rubro' end;
 else
  if tg_op='UPDATE' and prior=result then return null; end if;
  entry:='category:'||(item->>'name');
  label_text:=(case tg_op when 'INSERT' then 'creación de rubro' when 'DELETE' then 'eliminación de rubro' else 'edición de rubro' end)||' · '||(item->>'name');
 end if;
 if pid is not null and not public.dydem_has_project_access(pid) then return null; end if;
 select jsonb_build_array(p.role,p.permissions) into profile_state from public.profiles p where p.id=actor_id and p.active;
 if not found then return null; end if;
 insert into dydem_private.planning_undo(actor,transaction_id,permissions,label)
 values(actor_id,txid_current(),profile_state,label_text) on conflict(actor) do nothing;
 select * into strict head from dydem_private.planning_undo where actor=actor_id for update;
 if head.applying then return null; end if;
 if head.transaction_id<>txid_current() then
  head.changes:='{}'; head.label:=label_text; head.available:=true; head.token:=gen_random_uuid();
 end if;
 original:=case when head.changes ? entry then head.changes->entry->'before' else prior end;
 update dydem_private.planning_undo set token=head.token, transaction_id=txid_current(), permissions=profile_state,
  label=case when can_restore then head.label else label_text end, available=head.available and can_restore,
  changes=jsonb_set(head.changes,array[entry],jsonb_build_object('before',original,'after',result))
 where actor=actor_id;
 return null;
end $$;
create or replace function public.dydem_undo_planning_change(p_token uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
 h dydem_private.planning_undo%rowtype; profile_state jsonb; part record;
 prev jsonb; post jsonb; actual jsonb; item jsonb; kind text; aid bigint;
 pid uuid; cat text; deps bigint[]; cyclic boolean;
 conflict_msg constant text:='Este cambio ya no se puede deshacer porque los datos relacionados cambiaron.';
begin
 select jsonb_build_array(p.role,p.permissions) into profile_state from public.profiles p where p.id=auth.uid() and p.active for share;
 if not found then raise exception 'Se requiere una cuenta activa.'; end if;
 -- Prevent a new reference between validation and restoration, including currently absent rows.
 -- NOWAIT leaves a concurrent editor free to finish and makes retry safe.
 lock table public.activities,public.activity_comments,public.dydem_critical_config,public.work_categories,public.dydem_plan_records
 in share row exclusive mode nowait;
 select * into h from dydem_private.planning_undo where actor=auth.uid() for update;
 if not found or h.token is distinct from p_token or h.permissions<>profile_state or not h.available then
  raise exception 'El último cambio disponible ha cambiado. Revisa el botón Deshacer.'; end if;
 update dydem_private.planning_undo set applying=true,transaction_id=txid_current() where actor=h.actor;
 for part in select key,value from jsonb_each(h.changes) loop
  kind:=split_part(part.key,':',1); prev:=nullif(part.value->'before','null'); post:=nullif(part.value->'after','null');
  item:=coalesce(post,prev); aid:=coalesce(item->>'activity_id',item->>'id')::bigint; pid:=null; actual:=null;
  if kind='activity' then
   select to_jsonb(a) into actual from public.activities a where a.id=aid;
   pid:=(item->>'project_id')::uuid;
   if prev is null and (
    exists(select 1 from public.activity_comments where activity_id=aid) or
    exists(select 1 from public.dydem_critical_config where activity_id=aid or aid=any(predecessors)) or
    exists(select 1 from public.activities where id<>aid and deleted_at is null and aid::text in (data->>'before',data->>'after'))
   ) then raise exception using message=conflict_msg; end if;
   cat:=prev->'data'->>'workCategory';
   if nullif(cat,'') is not null and (cat is distinct from post->'data'->>'workCategory' or post->>'deleted_at' is not null)
    and not exists(select 1 from public.work_categories where name=cat) then raise exception using message=conflict_msg; end if;
   if prev is not null and exists(
    select 1 from unnest(array['before','after']) f where (prev->'data'->>f) ~ '^[0-9]+$' and
     (prev->'data'->>f is distinct from post->'data'->>f or post->>'deleted_at' is not null)
     and not exists(select 1 from public.activities a where id::text=prev->'data'->>f and deleted_at is null)
     and not exists(select 1 from jsonb_each(h.changes) x where x.key='activity:'||(prev->'data'->>f)
       and x.value->'before'->>'deleted_at' is null and x.value->'before'<>'null')
   ) then raise exception using message=conflict_msg; end if;
  elsif kind='gantt' then
   if not public.is_dydem_admin() then raise exception 'Se requiere acceso de administrador.'; end if;
   select to_jsonb(c) into actual from public.dydem_critical_config c where activity_id=aid;
   select project_id into strict pid from public.activities where id=aid and deleted_at is null;
  elsif kind='comment' then
   select to_jsonb(c) into actual from public.activity_comments c where id=(item->>'id')::bigint;
   select project_id into strict pid from public.activities where id=aid and deleted_at is null;
  elsif kind='plan' then
   if not public.is_dydem_admin() then raise exception 'Se requiere acceso de administrador.';end if;
   select to_jsonb(r) into actual from public.dydem_plan_records r where r.kind=item->>'kind' and r.key=item->>'key';
   if prev is null and item->>'kind'='drawing' and exists(select 1 from public.activities a
    cross join lateral jsonb_array_elements(coalesce(a.data->'fieldPlan'->'pins','[]')) pin where pin->>'drawing'=item->>'key' and a.deleted_at is null)
    then raise exception using message=conflict_msg; end if;
  else
   if not public.is_dydem_admin() then raise exception 'Se requiere acceso de administrador.'; end if;
   select to_jsonb(c) into actual from public.work_categories c where name=item->>'name';
   if prev is null and exists(select 1 from public.activities where deleted_at is null and work_category=item->>'name')
    then raise exception using message=conflict_msg; end if;
  end if;
  if pid is not null and not public.dydem_has_project_access(pid) then raise exception 'Acceso revocado.'; end if;
  if actual is distinct from post then raise exception using message=conflict_msg; end if;
 end loop;
 for part in select key,value from jsonb_each(h.changes) loop
  kind:=split_part(part.key,':',1); prev:=nullif(part.value->'before','null'); post:=nullif(part.value->'after','null');
  item:=coalesce(post,prev); aid:=coalesce(item->>'activity_id',item->>'id')::bigint;
  case kind when 'activity' then
   update public.activities set data=coalesce(prev->'data',data),
    deleted_at=case when prev is null then now() else (prev->>'deleted_at')::timestamptz end,
    revision=revision+1,updated_by=h.actor,updated_at=now() where id=aid;
   insert into public.activity_history(activity_id,changed_by,action,old_data,new_data)
    values(aid,h.actor,case when prev is null then 'delete' else 'update' end,post->'data',prev->'data');
  when 'gantt' then
   if prev is null then delete from public.dydem_critical_config where activity_id=aid;
   else
    select array(select jsonb_array_elements_text(prev->'predecessors')::bigint) into deps;
    perform public.dydem_set_critical_activity(aid,(prev->>'included')::boolean,deps);
   end if;
   -- Include the default Propuesta links when restoring or removing an explicit Gantt override.
   with recursive live as materialized (
    select a.id,a.data->>'after' pred,a.data->>'before' succ from public.activities a where a.deleted_at is null
   ), edges(child,parent) as materialized (
    select c.activity_id,unnest(c.predecessors) from public.dydem_critical_config c join live l on l.id=c.activity_id
    union
    select l.id,p.id from live l join live p on (p.id::text=l.pred or p.succ=l.id::text) and p.id<>l.id
     where not exists(select 1 from public.dydem_critical_config c where c.activity_id=l.id)
   ), ancestors(id) as (
    select parent from edges where child=aid union select e.parent from edges e join ancestors a on a.id=e.child
   ) select exists(select 1 from ancestors where id=aid) into cyclic;
   if cyclic then raise exception 'Las dependencias actuales formarían un ciclo al deshacer.'; end if;
  when 'comment' then
   if prev is null then delete from public.activity_comments where id=(post->>'id')::bigint;
   else insert into public.activity_comments overriding system value
    select (jsonb_populate_record(null::public.activity_comments,prev)).*; end if;
  when 'plan' then
   if prev is null then delete from public.dydem_plan_records z where z.kind=post->>'kind' and key=post->>'key';
   elsif post is null then insert into public.dydem_plan_records(kind,key,payload) values(prev->>'kind',prev->>'key',prev->'payload');
   else update public.dydem_plan_records set payload=prev->'payload' where dydem_plan_records.kind=prev->>'kind' and key=prev->>'key';end if;
  when 'category' then
   if prev is null then delete from public.work_categories where name=post->>'name';
   elsif post is null then insert into public.work_categories(name,description,sort_order) overriding system value
    values(prev->>'name',prev->>'description',(prev->>'sort_order')::bigint);
   else update public.work_categories set description=prev->>'description' where name=post->>'name'; end if;
  end case;
 end loop;
 delete from dydem_private.planning_undo where actor=h.actor;
 return true;
exception when lock_not_available then raise exception 'Hay un guardado en curso. Vuelve a pulsar Deshacer.';
 when no_data_found then raise exception using message=conflict_msg;
end $$;
create trigger capture_planning_change after insert or update or delete on public.dydem_plan_records for each row execute function dydem_private.capture_planning_change();
