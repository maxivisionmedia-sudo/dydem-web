-- The counter belongs to the ISO week across all categories. Soft-deleted rows participate.
select pg_advisory_xact_lock(7112026);
lock table public.activities in access exclusive mode;
lock table dydem_private.planning_undo in share row exclusive mode;

create table dydem_private.activity_annex_crosswalk (
  activity_id bigint primary key,
  previous_annex text not null,
  new_annex text not null unique
);
alter table dydem_private.activity_annex_crosswalk enable row level security;
revoke all on dydem_private.activity_annex_crosswalk from public, anon, authenticated;

create function dydem_private.format_activity_annex(week_code text, ordinal integer)
returns text language plpgsql immutable strict set search_path = '' as $$
begin
  if week_code !~ '^[0-9]{4}-S(0[1-9]|[1-4][0-9]|5[0-3])$' or ordinal < 1 then
    raise exception 'Semana de alta o consecutivo de anexo inválido.';
  end if;
  return replace(week_code, '-S', '-') || '-' || lpad(ordinal::text, greatest(3,length(ordinal::text)), '0');
end;
$$;
create function dydem_private.next_activity_annex(p_week_code text)
returns text language sql volatile strict set search_path = '' as $$
  insert into public.annex_counters(week_code,last_used) values(p_week_code,1)
  on conflict(week_code) do update set last_used = public.annex_counters.last_used + 1
  returning dydem_private.format_activity_annex(week_code,last_used);
$$;
revoke all on function dydem_private.format_activity_annex(text,integer), dydem_private.next_activity_annex(text) from public, anon, authenticated;

insert into dydem_private.activity_annex_crosswalk(activity_id,previous_annex,new_annex)
select id,annex,dydem_private.format_activity_annex(data->>'weekCode',
  (row_number() over(partition by data->>'weekCode' order by created_at,id))::integer)
from public.activities;

-- Seed the high-water mark before issuing any new code. Keep older counter reservations.
insert into public.annex_counters(week_code,last_used)
select data->>'weekCode',count(*)::integer from public.activities group by data->>'weekCode'
on conflict(week_code) do update set last_used=greatest(public.annex_counters.last_used,excluded.last_used);

update public.activities a
set annex=m.new_annex,data=jsonb_set(a.data,'{annex}',to_jsonb(m.new_annex))
from dydem_private.activity_annex_crosswalk m where m.activity_id=a.id;
set constraints all immediate;
alter table public.activities add constraint activity_annex_global_unique unique(annex),
  add constraint activity_annex_shape check (
    annex ~ '^[0-9]{4}-(0[1-9]|[1-4][0-9]|5[0-3])-([0-9]{3}|[1-9][0-9]{3,})$'
    and right(annex,4) <> '-000'
    and (data='{}'::jsonb or ((data->>'annex') is not distinct from annex
      and (replace(data->>'weekCode','-S','-')) is not distinct from left(annex,7)))
  );

create function dydem_private.keep_activity_annex() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception 'El código de anexo se asigna al dar de alta la actividad y es permanente.' using errcode='23514';
end;
$$;
revoke all on function dydem_private.keep_activity_annex() from public, anon, authenticated;
create trigger keep_activity_annex before update of annex on public.activities
for each row when (new.annex is distinct from old.annex) execute function dydem_private.keep_activity_annex();

-- Undo compares complete rows. Translate its before/after copies by activity ID as well.
do $$
declare
  h record; entry record; side text; path text[]; snap jsonb; mapped record;
  v_changes jsonb; v_label text; label_matches integer; label_code text;
begin
  for h in select * from dydem_private.planning_undo loop
    v_changes:=h.changes; v_label:=h.label; label_matches:=0;
    for entry in select * from jsonb_each(h.changes) where key like 'activity:%' loop
      select * into mapped from dydem_private.activity_annex_crosswalk
        where activity_id=split_part(entry.key,':',2)::bigint;
      if not found then continue; end if;
      if right(h.label,length(' · '||mapped.previous_annex))=' · '||mapped.previous_annex then
        label_matches:=label_matches+1; label_code:=mapped.new_annex;
      end if;
      foreach side in array array['before','after'] loop
        path:=array[entry.key,side]; snap:=v_changes#>path;
        if jsonb_typeof(snap)='object' then
          snap:=jsonb_set(snap,'{annex}',to_jsonb(mapped.new_annex));
          if snap->'data' ? 'annex' then
            snap:=jsonb_set(snap,'{data,annex}',to_jsonb(mapped.new_annex));
          end if;
          v_changes:=jsonb_set(v_changes,path,snap);
        end if;
      end loop;
    end loop;
    if label_matches>0 then
      v_label:=regexp_replace(v_label,' · [^·]+$','');
      if label_matches=1 then v_label:=v_label||' · '||label_code; end if;
    end if;
    if (h.changes,h.label) is distinct from (v_changes,v_label) then
      update dydem_private.planning_undo u set changes=v_changes,label=v_label where u.actor=h.actor;
    end if;
  end loop;
end;
$$;

CREATE OR REPLACE FUNCTION public.create_activity(p_title text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 v_start date; v_week int; v_code text; v_annex text; v_id bigint; v_data jsonb;
begin
 if not (public.dydem_has_project_access('00000000-0000-4000-8000-00000000d1de'::uuid)) then raise exception 'Acceso restringido a usuarios de este proyecto' using errcode='42501';end if;
 if not public.dydem_can('add') then raise exception 'Acceso denegado' using errcode='42501'; end if;
 if trim(coalesce(p_title,''))='' or length(p_title)>1000 then raise exception 'Descripción no válida'; end if;
 perform pg_advisory_xact_lock(7112026);
 v_start:=date_trunc('week',now() at time zone 'America/Mexico_City')::date;
 v_week:=to_char(v_start,'IW')::integer;
 v_code:=to_char(v_start,'IYYY')||'-S'||to_char(v_start,'IW');
 v_annex:=dydem_private.next_activity_annex(v_code);
 insert into public.activities(data,annex,updated_by) values('{}'::jsonb,v_annex,auth.uid()) returning id into v_id;
 v_data:=jsonb_build_object('id',v_id,'title',trim(p_title),'annex',v_annex,
   'weekCode',v_code,'weekNumber',v_week,'weekStart',to_char(v_start,'YYYY-MM-DD'),
   'weekEnd',to_char(v_start+6,'YYYY-MM-DD'),'start','','end','','before','','after','',
   'reviewers','','reviewAnnex','','authorizer','','progress',0,'evidenceProgress',0,'verification',0,
   'attachments','[]'::jsonb,'proposalAttachments','[]'::jsonb,'reviewAttachments','[]'::jsonb,'manualApprovals','{"review":false,"authorization":false,"verification":false}'::jsonb,'proposalDescription','','completedDate','','workCompletedDate','','responsibles','{"review":[],"authorization":[],"verification":[]}'::jsonb,'approvals','{"review":[],"authorization":[],"verification":[]}'::jsonb,'steps','[false,false,false,false,false,false,false]'::jsonb);
 perform public.validate_activity(v_data,v_id,v_annex);
 update public.activities set data=v_data where id=v_id;
 insert into public.activity_history(activity_id,changed_by,action,new_data)
 values(v_id,auth.uid(),'create',v_data);
 return jsonb_build_object('id',v_id,'data',v_data,'revision',1);
end $function$;

CREATE OR REPLACE FUNCTION public.create_activity(p_title text, p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 v_project uuid;v_start date; v_week int; v_code text; v_annex text; v_id bigint; v_data jsonb;
begin
 if not (public.dydem_has_project_access(p_project_id)) then raise exception 'Acceso restringido a usuarios de este proyecto' using errcode='42501';end if;
 if not public.dydem_can('add') then raise exception 'Acceso denegado' using errcode='42501'; end if;
 if trim(coalesce(p_title,''))='' or length(p_title)>1000 then raise exception 'Descripción no válida'; end if;
 select id into v_project from public.projects where id=p_project_id;
 if not found then raise exception 'Proyecto no disponible';end if;
 perform pg_advisory_xact_lock(7112026);
 v_start:=date_trunc('week',now() at time zone 'America/Mexico_City')::date;
 v_week:=to_char(v_start,'IW')::integer;
 v_code:=to_char(v_start,'IYYY')||'-S'||to_char(v_start,'IW');
 v_annex:=dydem_private.next_activity_annex(v_code);
 insert into public.activities(project_id,data,annex,updated_by) values(v_project,'{}'::jsonb,v_annex,auth.uid()) returning id into v_id;
 v_data:=jsonb_build_object('id',v_id,'title',trim(p_title),'annex',v_annex,
   'weekCode',v_code,'weekNumber',v_week,'weekStart',to_char(v_start,'YYYY-MM-DD'),
   'weekEnd',to_char(v_start+6,'YYYY-MM-DD'),'start','','end','','before','','after','',
   'reviewers','','reviewAnnex','','authorizer','','progress',0,'evidenceProgress',0,'verification',0,
   'attachments','[]'::jsonb,'proposalAttachments','[]'::jsonb,'reviewAttachments','[]'::jsonb,'manualApprovals','{"review":false,"authorization":false,"verification":false}'::jsonb,'proposalDescription','','completedDate','','workCompletedDate','','responsibles','{"review":[],"authorization":[],"verification":[]}'::jsonb,'approvals','{"review":[],"authorization":[],"verification":[]}'::jsonb,'steps','[false,false,false,false,false,false,false]'::jsonb);
 perform public.validate_activity(v_data,v_id,v_annex);
 update public.activities set data=v_data where id=v_id;
 insert into public.activity_history(activity_id,changed_by,action,new_data)
 values(v_id,auth.uid(),'create',v_data);
 return jsonb_build_object('id',v_id,'data',v_data,'revision',1);
end $function$;

CREATE OR REPLACE FUNCTION public.create_activity(p_title text, p_project_id uuid, p_work_category text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 v_project uuid;v_start date; v_week int; v_code text; v_annex text; v_id bigint; v_data jsonb;
begin
 if not (public.dydem_has_project_access(p_project_id)) then raise exception 'Acceso restringido a usuarios de este proyecto' using errcode='42501';end if;
 if not public.dydem_can('add') then raise exception 'Acceso denegado' using errcode='42501'; end if;
 if coalesce(p_work_category,'') <> '' and p_work_category <> all(array['Preliminares, desmontajes y demoliciones','Albañilería y cortes en concreto','Estructura metálica y herrería','Estructura de poste metálico (−3)','Instalación de tablaroca (−4)','Encintado y acabado de juntas (−5)','Ductería HVAC','Instalación eléctrica de fuerza, contactos y alumbrado','Bajo voltaje y comunicaciones','Tubería de chiller y enfriamiento de proceso','Aire comprimido','Tótems, soportes y pasamuros','Maquinaria y termorreguladores','Acabado sanitario de muros y plafones','Pisos y acabado epóxico sanitario']) then raise exception 'Rubro no válido'; end if;
 if trim(coalesce(p_title,''))='' or length(p_title)>1000 then raise exception 'Descripción no válida'; end if;
 select id into v_project from public.projects where id=p_project_id;
 if not found then raise exception 'Proyecto no disponible';end if;
 perform pg_advisory_xact_lock(7112026);
 v_start:=date_trunc('week',now() at time zone 'America/Mexico_City')::date;
 v_week:=to_char(v_start,'IW')::integer;
 v_code:=to_char(v_start,'IYYY')||'-S'||to_char(v_start,'IW');
 v_annex:=dydem_private.next_activity_annex(v_code);
 insert into public.activities(project_id,data,annex,updated_by) values(v_project,'{}'::jsonb,v_annex,auth.uid()) returning id into v_id;
 v_data:=jsonb_build_object('id',v_id,'title',trim(p_title),'workCategory',coalesce(p_work_category,''),'annex',v_annex,
   'weekCode',v_code,'weekNumber',v_week,'weekStart',to_char(v_start,'YYYY-MM-DD'),
   'weekEnd',to_char(v_start+6,'YYYY-MM-DD'),'start','','end','','before','','after','',
   'reviewers','','reviewAnnex','','authorizer','','progress',0,'evidenceProgress',0,'verification',0,
   'attachments','[]'::jsonb,'proposalAttachments','[]'::jsonb,'reviewAttachments','[]'::jsonb,'manualApprovals','{"review":false,"authorization":false,"verification":false}'::jsonb,'proposalDescription','','completedDate','','workCompletedDate','','responsibles','{"review":[],"authorization":[],"verification":[]}'::jsonb,'approvals','{"review":[],"authorization":[],"verification":[]}'::jsonb,'steps','[false,false,false,false,false,false,false]'::jsonb);
 perform public.validate_activity(v_data,v_id,v_annex);
 update public.activities set data=v_data where id=v_id;
 insert into public.activity_history(activity_id,changed_by,action,new_data)
 values(v_id,auth.uid(),'create',v_data);
 return jsonb_build_object('id',v_id,'data',v_data,'revision',1);
end $function$;

CREATE OR REPLACE FUNCTION public.create_category_activity(p_title text, p_work_category text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 p_project_id constant uuid:='00000000-0000-4000-8000-00000000d1de'; v_project uuid;v_start date; v_week int; v_code text; v_annex text; v_id bigint; v_data jsonb;
begin
 if not (public.dydem_has_project_access(p_project_id)) then raise exception 'Acceso restringido a usuarios activos' using errcode='42501';end if;
 if not public.dydem_can('add') then raise exception 'Acceso denegado' using errcode='42501'; end if;
 if coalesce(p_work_category,'')<>'' and not exists(select 1 from public.work_categories where name=p_work_category) then raise exception 'Rubro no válido'; end if;
 if trim(coalesce(p_title,''))='' or length(p_title)>1000 then raise exception 'Descripción no válida'; end if;
 select id into v_project from public.projects where id=p_project_id;
 if not found then raise exception 'Obra no disponible';end if;
 perform pg_advisory_xact_lock(7112026);
 v_start:=date_trunc('week',now() at time zone 'America/Mexico_City')::date;
 v_week:=to_char(v_start,'IW')::integer;
 v_code:=to_char(v_start,'IYYY')||'-S'||to_char(v_start,'IW');
 v_annex:=dydem_private.next_activity_annex(v_code);
 insert into public.activities(project_id,data,annex,updated_by) values(v_project,'{}'::jsonb,v_annex,auth.uid()) returning id into v_id;
 v_data:=jsonb_build_object('id',v_id,'title',trim(p_title),'workCategory',coalesce(p_work_category,''),'annex',v_annex,
   'weekCode',v_code,'weekNumber',v_week,'weekStart',to_char(v_start,'YYYY-MM-DD'),
   'weekEnd',to_char(v_start+6,'YYYY-MM-DD'),'start','','end','','before','','after','',
   'reviewers','','reviewAnnex','','authorizer','','progress',0,'evidenceProgress',0,'verification',0,
   'attachments','[]'::jsonb,'proposalAttachments','[]'::jsonb,'reviewAttachments','[]'::jsonb,'manualApprovals','{"review":false,"authorization":false,"verification":false}'::jsonb,'proposalDescription','','completedDate','','workCompletedDate','','responsibles','{"review":[],"authorization":[],"verification":[]}'::jsonb,'approvals','{"review":[],"authorization":[],"verification":[]}'::jsonb,'steps','[false,false,false,false,false,false,false]'::jsonb);
 perform public.validate_activity(v_data,v_id,v_annex);
 update public.activities set data=v_data where id=v_id;
 insert into public.activity_history(activity_id,changed_by,action,new_data)
 values(v_id,auth.uid(),'create',v_data);
 return jsonb_build_object('id',v_id,'data',v_data,'revision',1);
end $function$;

-- Existing exports can carry either format. Reserve canonical codes first, in numeric
-- order, so a mixed or re-ordered import cannot allocate one of them to a legacy row.
create or replace function public.import_initial_activities(p_activities jsonb)
returns integer language plpgsql security definer set search_path='public','pg_temp' as $$
declare
  item jsonb; payload jsonb; aid bigint; imported integer:=0; seq integer;
  code text; wk text; original text;
begin
  if not public.is_dydem_admin() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if jsonb_typeof(p_activities) is distinct from 'array' or jsonb_array_length(p_activities)>1000 then
    raise exception 'El archivo debe contener una lista de 0 a 1000 actividades';
  end if;
  perform pg_advisory_xact_lock(7112026);
  if exists(select from public.activities) then
    raise exception 'La importación inicial solo se permite cuando no existen actividades en el servidor';
  end if;
  for item in select value from jsonb_array_elements(p_activities)
    order by value->>'weekCode',
      case when (value->>'annex') ~ '^[0-9]{4}-[0-9]{2}-[0-9]+$'
           then split_part(value->>'annex','-',3)::integer end nulls last,
      (value->>'id')::bigint loop
    aid:=(item->>'id')::bigint; original:=item->>'annex'; wk:=item->>'weekCode';
    if aid is null or aid<=0 or wk is null or original is null then raise exception 'ID, semana o anexo inválido'; end if;
    if original ~ '^[0-9]{4}-[0-9]{2}-[0-9]+$' then
      seq:=split_part(original,'-',3)::integer;
      code:=dydem_private.format_activity_annex(wk,seq);
      if code<>original then raise exception 'El anexo % no corresponde a su semana de alta.',original; end if;
      insert into public.annex_counters(week_code,last_used) values(wk,seq)
      on conflict(week_code) do update set last_used=excluded.last_used
        where public.annex_counters.last_used<excluded.last_used;
      if not found then raise exception 'El anexo % ya está asignado o reservado.',code; end if;
    elsif original ~ '^[0-9]{1,2}_[0-9]+$' and split_part(original,'_',1)::integer=right(wk,2)::integer then
      code:=dydem_private.next_activity_annex(wk);
    else raise exception 'Formato de anexo o semana de alta inválidos para la actividad %.',aid;
    end if;
    payload:=item||jsonb_build_object('annex',code,'attachments','[]'::jsonb);
    perform public.validate_activity(payload,aid,code);
    insert into public.activities(id,data,annex,updated_by) values(aid,payload,code,auth.uid());
    insert into public.activity_history(activity_id,changed_by,action,new_data) values(aid,auth.uid(),'import',payload);
    imported:=imported+1;
  end loop;
  if imported>0 then
    perform setval(pg_get_serial_sequence('public.activities','id'),(select max(id) from public.activities),true);
  end if;
  return imported;
end;
$$;

CREATE OR REPLACE FUNCTION public.update_activity(p_id bigint, p_expected_revision integer, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_record public.activities%rowtype; v_next int; i int; v_norm jsonb;
begin
 if not (public.dydem_has_activity_access(p_id)) then raise exception 'Acceso restringido a usuarios de este proyecto' using errcode='42501';end if;
 if not public.is_dydem_admin() then raise exception 'Acceso denegado' using errcode='42501'; end if;
 select * into v_record from public.activities where id=p_id and deleted_at is null for update;
 if not found then raise exception 'Actividad no encontrada'; end if;
 if v_record.revision<>p_expected_revision then
   raise exception 'CONFLICTO_DE_VERSION: otro usuario modificó esta actividad. Actualiza antes de guardar.' using errcode='40001';
 end if;
 -- An editor opened before renumbering can finish saving its other changes.
 if p_data->>'annex' is distinct from v_record.annex and exists(
   select from dydem_private.activity_annex_crosswalk m
   where m.activity_id=p_id and m.previous_annex=p_data->>'annex' and m.new_annex=v_record.annex
 ) then p_data:=jsonb_set(p_data,'{annex}',to_jsonb(v_record.annex)); end if;
 if p_data->'manualApprovals' is distinct from v_record.data->'manualApprovals' then
  raise exception 'Las aprobaciones administrativas se gestionan desde su control exclusivo' using errcode='42501';
 end if;
 if p_data->'responsibles' is distinct from v_record.data->'responsibles'
 or p_data->'approvals' is distinct from v_record.data->'approvals'
 or p_data->>'reviewers' is distinct from v_record.data->>'reviewers'
 or p_data->>'reviewAnnex' is distinct from v_record.data->>'reviewAnnex'
 or p_data->>'authorizer' is distinct from v_record.data->>'authorizer'
 or p_data->>'verification' is distinct from v_record.data->>'verification' then
 raise exception 'Las aprobaciones se gestionan únicamente desde los controles de responsables' using errcode='42501';
end if;
for i in select * from unnest(array[1,2,4,5]) loop
 if p_data->'steps'->i is distinct from v_record.data->'steps'->i then
  raise exception 'Las etapas de aprobación y Evidencia se completan automáticamente' using errcode='42501';
 end if;
end loop;
v_norm:=public.dydem_recompute_stages(p_data);
perform public.validate_activity(v_norm,p_id,v_record.annex);
 -- Never let a stale activity update overwrite links to files already registered.
 -- Only attach_activity_file and remove_activity_file can alter attachment metadata.
 if p_data->'reviewAttachments' is distinct from v_record.data->'reviewAttachments' then
   raise exception 'ARCHIVOS_REVISION_PROTEGIDOS: gestiona los archivos desde Revisión' using errcode='23514';
 end if;
 if p_data->'proposalAttachments' is distinct from v_record.data->'proposalAttachments' then
    raise exception 'PROPUESTA_PROTEGIDA: los archivos de Propuesta solo se gestionan por separado' using errcode='23514';
 end if;
 if p_data->'attachments' is distinct from v_record.data->'attachments' then
   raise exception 'DOCUMENTADO_PROTEGIDO: los anexos deben modificarse mediante el registro individual de archivos.' using errcode='23514';
 end if;
 -- El ID, anexo, semana de alta y contador son inmutables desde el navegador.
 if p_data->>'weekCode' is distinct from v_record.data->>'weekCode'
    or p_data->>'weekStart' is distinct from v_record.data->>'weekStart'
    or p_data->>'weekEnd' is distinct from v_record.data->>'weekEnd'
    or p_data->>'weekNumber' is distinct from v_record.data->>'weekNumber' then
   raise exception 'La semana original de alta no puede modificarse';
 end if;
 v_next:=v_record.revision+1;
 update public.activities set data=v_norm,revision=v_next,updated_at=now(),updated_by=auth.uid() where id=p_id;
 insert into public.activity_history(activity_id,changed_by,action,old_data,new_data)
 values(p_id,auth.uid(),'update',v_record.data,v_norm);
 return jsonb_build_object('id',p_id,'data',v_norm,'revision',v_next);
end $function$;

CREATE OR REPLACE FUNCTION public.update_activity_custom(p_id bigint, p_expected_revision integer, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 v_record public.activities%rowtype;
 v_key text; v_stage text; v_n int; v_rev int; i int; v_norm jsonb;
begin
 if not (public.dydem_has_activity_access(p_id)) then raise exception 'Acceso restringido a usuarios de este proyecto' using errcode='42501';end if;
 if not exists(select 1 from public.profiles where id=auth.uid() and active and role='custom') then
  raise exception 'Solo un usuario personalizado activo puede usar esta operación' using errcode='42501';
 end if;
 select * into v_record from public.activities where id=p_id and deleted_at is null for update;
 if not found then raise exception 'Actividad no encontrada'; end if;
 if v_record.revision<>p_expected_revision then
  raise exception 'CONFLICTO_DE_VERSION: actualiza antes de guardar' using errcode='40001';
 end if;
 -- An editor opened before renumbering can finish saving its other changes.
 if p_data->>'annex' is distinct from v_record.annex and exists(
   select from dydem_private.activity_annex_crosswalk m
   where m.activity_id=p_id and m.previous_annex=p_data->>'annex' and m.new_annex=v_record.annex
 ) then p_data:=jsonb_set(p_data,'{annex}',to_jsonb(v_record.annex)); end if;
 if p_data->'manualApprovals' is distinct from v_record.data->'manualApprovals' then
  raise exception 'Las aprobaciones administrativas solo se gestionan por el servidor' using errcode='42501';
 end if;
 if p_data->'responsibles' is distinct from v_record.data->'responsibles'
 or p_data->'approvals' is distinct from v_record.data->'approvals'
 or p_data->'evidenceProgress' is distinct from v_record.data->'evidenceProgress'
 or p_data->'proposalDescription' is distinct from v_record.data->'proposalDescription'
 or p_data->>'reviewers' is distinct from v_record.data->>'reviewers'
 or p_data->>'reviewAnnex' is distinct from v_record.data->>'reviewAnnex'
 or p_data->>'authorizer' is distinct from v_record.data->>'authorizer'
 or p_data->>'verification' is distinct from v_record.data->>'verification' then
 raise exception 'Las aprobaciones se gestionan únicamente desde los controles de responsables' using errcode='42501';
end if;
for i in select * from unnest(array[1,2,4,5]) loop
 if p_data->'steps'->i is distinct from v_record.data->'steps'->i then
  raise exception 'Las etapas de aprobación y Evidencia se completan automáticamente' using errcode='42501';
 end if;
end loop;
v_norm:=public.dydem_recompute_stages(p_data);
perform public.validate_activity(v_norm,p_id,v_record.annex);
 -- Never let a stale activity update overwrite links to files already registered.
 -- Only attach_activity_file and remove_activity_file can alter attachment metadata.
 if p_data->'reviewAttachments' is distinct from v_record.data->'reviewAttachments' then
   raise exception 'ARCHIVOS_REVISION_PROTEGIDOS: gestiona los archivos desde Revisión' using errcode='23514';
 end if;
 if p_data->'proposalAttachments' is distinct from v_record.data->'proposalAttachments' then
    raise exception 'PROPUESTA_PROTEGIDA: los archivos de Propuesta solo se gestionan por separado' using errcode='23514';
 end if;
 if p_data->'attachments' is distinct from v_record.data->'attachments' then
   raise exception 'DOCUMENTADO_PROTEGIDO: los anexos deben modificarse mediante el registro individual de archivos.' using errcode='23514';
 end if;
 if v_norm = v_record.data then
  return jsonb_build_object('id',p_id,'data',v_record.data,'revision',v_record.revision);
 end if;
 for v_key in
   select k from
    (select jsonb_object_keys(v_record.data) as k
     union select jsonb_object_keys(p_data) as k) joined
   where (v_record.data->k) is distinct from (p_data->k)
 loop
  if v_key='steps' then
   for v_n in 0..6 loop
    if (p_data->'steps'->v_n) is distinct from (v_record.data->'steps'->v_n) then
      if v_n=5 then
       raise exception 'El estado de Documentado se administra al añadir o eliminar archivos' using errcode='42501';
      end if;
      if not public.dydem_can('step'||v_n::text) then
       raise exception 'No tienes permiso para cambiar la etapa %',v_n+1 using errcode='42501';
      end if;
    end if;
   end loop;
  else
   v_stage := case
    when v_key in ('title','start','end','before','after') then 'step0'
    when v_key in ('reviewers','reviewAnnex') then 'step1'
    when v_key='authorizer' then 'step2'
    when v_key='progress' then 'step3'
    when v_key='workCompletedDate' then 'step3'
    when v_key='attachments' then 'step5'
    when v_key='completedDate' then 'step6'
    else null end;
   if v_key in ('responsibles','approvals','reviewers','reviewAnnex','authorizer','verification') or v_stage is null or not public.dydem_can(v_stage) then
    raise exception 'No tienes permiso para cambiar el campo %',v_key using errcode='42501';
   end if;
  end if;
 end loop;
 v_rev:=v_record.revision+1;
 update public.activities set data=v_norm,revision=v_rev,updated_at=now(),updated_by=auth.uid()
 where id=p_id;
 insert into public.activity_history(activity_id,changed_by,action,old_data,new_data)
 values (p_id,auth.uid(),'update',v_record.data,v_norm);
 return jsonb_build_object('id',p_id,'data',v_norm,'revision',v_rev);
end $function$;
