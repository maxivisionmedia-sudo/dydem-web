-- Un único espacio de obra; los rubros gobiernan la navegación.
lock table public.activities, public.projects, public.annex_counters, public.activity_comments, public.activity_upload_intents, public.proposal_upload_intents in share row exclusive mode;
do $$ begin
 if exists(select 1 from public.projects where deletion_started_at is not null) or
 exists(select 1 from storage.objects where bucket_id='activity-attachments' and split_part(name,'/',1)<>'00000000-0000-4000-8000-00000000d1de') or
 exists(select 1 from public.activity_upload_intents where project_id<>'00000000-0000-4000-8000-00000000d1de') or
 exists(select 1 from public.proposal_upload_intents where project_id<>'00000000-0000-4000-8000-00000000d1de')
 then raise exception 'Revisar archivos antes de unificar la obra'; end if;
end $$;
create table public.work_categories(name text primary key check(length(trim(name)) between 3 and 120 and name=btrim(name) and lower(name)<>'sin rubro asignado'),description text not null default '' check(length(description)<=3000),sort_order bigint generated always as identity);
create unique index work_categories_name_ci on public.work_categories(lower(name));
alter table public.work_categories enable row level security;
revoke all on public.work_categories from public,anon,authenticated;
grant select,insert,delete on public.work_categories to authenticated;
create policy categories_read on public.work_categories for select to authenticated using(public.is_active_user());
create policy categories_add on public.work_categories for insert to authenticated with check(public.is_dydem_admin());
create policy categories_remove on public.work_categories for delete to authenticated using(public.is_dydem_admin());
insert into public.work_categories(name) values ('Preliminares, desmontajes y demoliciones'),('Albañilería y cortes en concreto'),('Estructura metálica y herrería'),('Estructura de poste metálico (−3)'),('Instalación de tablaroca (−4)'),('Encintado y acabado de juntas (−5)'),('Ductería HVAC'),('Instalación eléctrica de fuerza, contactos y alumbrado'),('Bajo voltaje y comunicaciones'),('Tubería de chiller y enfriamiento de proceso'),('Aire comprimido'),('Tótems, soportes y pasamuros'),('Maquinaria y termorreguladores'),('Acabado sanitario de muros y plafones'),('Pisos y acabado epóxico sanitario');
insert into public.work_categories(name) select distinct data->>'workCategory' from public.activities where nullif(data->>'workCategory','') is not null on conflict(name) do nothing;
alter table public.activities add column work_category text generated always as (nullif(data->>'workCategory','')) stored references public.work_categories(name);
create index activities_by_rubro on public.activities(work_category) where deleted_at is null;
-- Conservar los anexos históricos, incluso si dos actividades tienen el mismo número.
alter table public.activities add column annex_series uuid not null default '00000000-0000-4000-8000-00000000d1de';
update public.activities set annex_series=project_id where project_id<>'00000000-0000-4000-8000-00000000d1de';
alter table public.activities drop constraint annex_unique, add constraint annex_unique unique(annex_series,annex);
insert into public.annex_counters(week_code,last_used) select regexp_replace(week_code,'^.*:',''),max(last_used) from public.annex_counters group by 1 on conflict(week_code) do update set last_used=greatest(annex_counters.last_used,excluded.last_used);
update public.activities set project_id='00000000-0000-4000-8000-00000000d1de',revision=revision+1,updated_at=now() where project_id<>'00000000-0000-4000-8000-00000000d1de';
update public.activity_comments set project_id='00000000-0000-4000-8000-00000000d1de' where project_id<>'00000000-0000-4000-8000-00000000d1de';
delete from public.dydem_project_members;
delete from public.projects where id<>'00000000-0000-4000-8000-00000000d1de';
update public.projects set name='DYDEM',description='' where id='00000000-0000-4000-8000-00000000d1de';
create or replace function public.dydem_has_project_access(pid uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select pid='00000000-0000-4000-8000-00000000d1de'::uuid and public.is_active_user() $$;
CREATE OR REPLACE FUNCTION public.set_activity_responsibles(p_id bigint, p_stage integer, p_users uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r public.activities%rowtype; d jsonb; k text; valid_users integer;assigned jsonb; n integer;
begin
 if not (public.dydem_has_activity_access(p_id)) then raise exception 'Acceso restringido a usuarios activos' using errcode='42501';end if;
 if auth.uid() is null or not public.is_active_user() then raise exception 'Sesión requerida' using errcode='42501';end if;
 if p_stage not in (1,2,4) then raise exception 'Etapa de aprobación no válida';end if;
 if not public.is_dydem_admin() then raise exception 'Solo el Administrador puede asignar o modificar los responsables' using errcode='42501';end if;
 if p_users is null or array_length(p_users,1)>50 then raise exception 'Selección inválida de usuarios';end if;
 if p_stage=2 and coalesce(array_length(p_users,1),0)=0 then
  raise exception 'Autorizado requiere al menos un usuario responsable; no puedes dejar la asignación vacía' using errcode='23514';
 end if;
 if exists(select 1 from unnest(p_users) u where u is null) then raise exception 'Usuario inválido';end if;
 if (select count(*) from unnest(p_users)) is distinct from (select count(distinct u) from unnest(p_users) u) then
  raise exception 'No se permiten responsables duplicados';
 end if;
 if exists(select 1 from unnest(p_users) u where not exists(
    select 1 from public.profiles p where p.id=u and p.active
  )) then
  raise exception 'Solo puedes asignar usuarios activos de DYDEM';
 end if;
 k:=case p_stage when 1 then 'review' when 2 then 'authorization' else 'verification' end;
 select * into r from public.activities where id=p_id and deleted_at is null for update;
 if not found then raise exception 'Actividad no disponible';end if;

 select coalesce(jsonb_agg(u::text order by u::text),'[]'::jsonb) into assigned from unnest(p_users) u;
 if r.data->'responsibles'->k = assigned then
  return jsonb_build_object('id',p_id,'revision',r.revision,'data',r.data);
 end if;
 d:=jsonb_set(r.data,array['responsibles',k],assigned,false);
 d:=jsonb_set(d,array['approvals',k],'[]'::jsonb,false);
 d:=jsonb_set(d,array['manualApprovals',k],'false'::jsonb,true);
 d:=public.dydem_recompute_stages(d);
 perform public.validate_activity(d,p_id,r.annex);
 n:=r.revision+1;
 update public.activities set data=d,revision=n,updated_at=now(),updated_by=auth.uid() where id=p_id;
 insert into public.activity_history(activity_id,changed_by,action,old_data,new_data) values(p_id,auth.uid(),'update',r.data,d);
 return jsonb_build_object('id',p_id,'revision',n,'data',d);
end $function$
;
CREATE OR REPLACE FUNCTION public.list_dydem_responsibles()
 RETURNS TABLE(id uuid, display_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select p.id,
  coalesce(nullif(btrim(p.display_name),''),split_part(p.email,'@',1))::text
 from public.profiles p
 where public.is_active_user()
  and (p.active or exists(
   select 1 from public.activities a
   where a.deleted_at is null and
    (coalesce(a.data->'responsibles'->'review','[]'::jsonb) @> jsonb_build_array(p.id::text)
      or coalesce(a.data->'responsibles'->'authorization','[]'::jsonb) @> jsonb_build_array(p.id::text)
      or coalesce(a.data->'responsibles'->'verification','[]'::jsonb) @> jsonb_build_array(p.id::text))
  ))
 union all
 select old.id,old.display_name from public.dydem_departed_users old
 where public.is_active_user()
   and exists(
    select 1 from public.activities a where a.deleted_at is null and public.dydem_has_project_access(a.project_id)
      and (coalesce(a.data->'responsibles'->'review','[]'::jsonb) @> jsonb_build_array(old.id::text)
       or coalesce(a.data->'responsibles'->'authorization','[]'::jsonb) @> jsonb_build_array(old.id::text)
       or coalesce(a.data->'responsibles'->'verification','[]'::jsonb) @> jsonb_build_array(old.id::text))
   )
 order by 2,1;
$function$
;
CREATE OR REPLACE FUNCTION public.create_category_activity(p_title text, p_work_category text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 p_project_id constant uuid:='00000000-0000-4000-8000-00000000d1de'; v_project uuid;v_counter_key text;v_start date; v_week int; v_code text; v_seq int; v_annex text; v_id bigint; v_data jsonb;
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
 v_counter_key:=case when v_project='00000000-0000-4000-8000-00000000d1de'::uuid then v_code else v_project::text||':'||v_code end;
 insert into public.annex_counters(week_code,last_used) values(v_counter_key,1)
 on conflict(week_code) do update set last_used=public.annex_counters.last_used+1
 returning last_used into v_seq;
 v_annex:=v_week::text||'_'||v_seq::text;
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
end $function$
;
revoke all on function public.create_category_activity(text,text) from public,anon;
grant execute on function public.create_category_activity(text,text) to authenticated;
do $$ declare f regprocedure; begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in ('dydem_create_project','dydem_begin_project_delete','dydem_project_delete_preview','dydem_project_delete_step','dydem_set_project_users','dydem_list_project_stage_responsibles') loop
 execute format('revoke execute on function %s from public,anon,authenticated,service_role',f);
 end loop;
end $$;
notify pgrst,'reload schema';