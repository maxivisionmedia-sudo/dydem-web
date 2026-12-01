-- Keep only the latest committed planning action per account. Snapshots never leave the database.
create table dydem_private.planning_undo (
 actor uuid primary key references auth.users(id) on delete cascade,
 token uuid not null default gen_random_uuid(),
 transaction_id bigint not null,
 permissions jsonb not null,
 label text not null,
 available boolean not null default true,
 applying boolean not null default false,
 changes jsonb not null default '{}'
);
revoke all on dydem_private.planning_undo from public, anon, authenticated;

create function dydem_private.capture_planning_change() returns trigger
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
revoke all on function dydem_private.capture_planning_change() from public, anon, authenticated;

create trigger capture_planning_change after insert or update or delete on public.activities
 for each row execute function dydem_private.capture_planning_change();
create trigger capture_planning_change after insert or update or delete on public.dydem_critical_config
 for each row execute function dydem_private.capture_planning_change();
create trigger capture_planning_change after insert or delete on public.activity_comments
 for each row execute function dydem_private.capture_planning_change();
create trigger capture_planning_change after insert or update or delete on public.work_categories
 for each row execute function dydem_private.capture_planning_change();

-- A caller cannot set this flag. It is visible only inside an authorized undo transaction.
create function public.dydem_restoring_planning_change() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from dydem_private.planning_undo where actor=auth.uid() and applying and transaction_id=txid_current())
$$;
revoke all on function public.dydem_restoring_planning_change() from public,anon;
grant execute on function public.dydem_restoring_planning_change() to authenticated,service_role;

create function public.dydem_last_planning_change() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('token',h.token,'label',h.label,'available',h.available)
 from dydem_private.planning_undo h join public.profiles p on p.id=h.actor
 where p.id=auth.uid() and p.active and h.permissions=jsonb_build_array(p.role,p.permissions)
$$;

create function public.dydem_undo_planning_change(p_token uuid) returns boolean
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
 lock table public.activities,public.activity_comments,public.dydem_critical_config,public.work_categories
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
revoke all on function public.dydem_last_planning_change(),public.dydem_undo_planning_change(uuid) from public,anon;
grant execute on function public.dydem_last_planning_change(),public.dydem_undo_planning_change(uuid) to authenticated;
CREATE OR REPLACE FUNCTION dydem_private.guard_activity_deadline()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
 if public.dydem_restoring_planning_change() then return new; end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.dydem_prepare_comment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_author text; v_data jsonb; v_refs jsonb;v_project uuid;
begin
 if auth.uid() is null or not public.is_active_user() then
  raise exception 'Se requiere una cuenta activa de DYDEM' using errcode='42501';
 end if;
 if new.body is null or char_length(btrim(new.body)) not between 1 and 2000 then
  raise exception 'El comentario debe contener entre 1 y 2000 caracteres';
 end if;
 if not exists (
   select 1 from public.activities a
   where a.id=new.activity_id
   and a.deleted_at is null
 ) then
  raise exception 'La actividad ya no está disponible para comentarios';
 end if;
 select a.data,a.project_id into v_data,v_project from public.activities a
 where a.id=new.activity_id and a.deleted_at is null for share;
 if not public.dydem_has_project_access(v_project) then
  raise exception 'No tienes acceso a este proyecto' using errcode='42501';end if;
 if new.thread='dudas' and coalesce((v_data->'steps'->>1)::boolean,false)
    and not public.is_dydem_admin() then
   raise exception 'La Revisión terminó: no puedes publicar nuevas dudas' using errcode='42501';
 end if;
 if new.thread='dudas' then
   if jsonb_typeof(coalesce(new.attachment_refs,'[]'::jsonb))<>'array'
    or jsonb_array_length(coalesce(new.attachment_refs,'[]'::jsonb))>15 then
      raise exception 'Selecciona como máximo 15 archivos de Revisión';end if;
   if exists(select 1 from jsonb_array_elements_text(coalesce(new.attachment_refs,'[]'::jsonb)) q(id)
     where not exists(select 1 from jsonb_array_elements(coalesce(v_data->'reviewAttachments','[]'::jsonb)) f(meta)
       where f.meta->>'id'=q.id)) then
      raise exception 'Una referencia de Dudas no corresponde a un archivo de esta Revisión';end if;
   new.attachment_refs:=coalesce(new.attachment_refs,'[]'::jsonb);
 else
   if coalesce(new.attachment_refs,'[]'::jsonb)<>'[]'::jsonb then
    raise exception 'Las referencias de archivo solo se permiten en Dudas';end if;
   new.attachment_refs:='[]'::jsonb;
 end if;
 select coalesce(nullif(p.display_name,''),nullif(p.email,''),'Usuario') into v_author
 from public.profiles p where p.id=auth.uid() and p.active;
 if v_author is null then
  raise exception 'No se encontró el usuario activo' using errcode='42501';
 end if;
 new.project_id := v_project;
 if public.dydem_restoring_planning_change() then return new; end if;
 new.author_id := auth.uid();
 new.author_name := v_author;
 new.body := btrim(new.body);
 new.created_at := now();
 return new;
end $function$
;

