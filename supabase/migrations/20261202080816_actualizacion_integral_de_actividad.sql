-- A field visit is one edit. Delegate validation, revision checks and undo to the existing writers.
create function public.dydem_save_field_update(
 p_id bigint, p_revision integer, p_progress integer, p_remaining integer, p_blocker jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 a public.activities%rowtype;
 payload jsonb;
 field jsonb;
 saved jsonb;
begin
 if auth.uid() is null or not public.dydem_has_activity_access(p_id) then
  raise exception 'No tienes acceso a esta actividad.' using errcode='42501';
 end if;
 select * into strict a from public.activities where id=p_id and deleted_at is null;
 if a.revision is distinct from p_revision then
  raise exception 'La actividad cambió. Recarga la ficha para revisar los cambios.' using errcode='40001';
 end if;
 if a.data#>'{steps,6}'='true'::jsonb then raise exception 'Esta actividad ya está finalizada.'; end if;
 if p_progress is null then
  if p_remaining is not null or p_blocker is null then raise exception 'Falta la actualización de campo.'; end if;
 else
  if not public.is_dydem_admin() then raise exception 'Solo un administrador puede actualizar el avance.' using errcode='42501'; end if;
  if p_progress not between 0 and 100 or (p_remaining is not null and p_remaining not between 1 and 3650) then
   raise exception 'Revisa el avance y la duración restante.';
  end if;
  field:=coalesce(a.data->'fieldPlan','{}'::jsonb);
  payload:=a.data;
  if (a.data->>'progress')::numeric is distinct from p_progress then
   payload:=jsonb_set(payload,'{progress}',to_jsonb(p_progress));
  end if;
  if (field->>'remaining')::integer is distinct from p_remaining then
   payload:=jsonb_set(payload,'{fieldPlan}',field||jsonb_build_object('remaining',p_remaining));
  end if;
  if payload is distinct from a.data then
   saved:=public.update_activity(p_id,p_revision,payload);
   a.revision:=(saved->>'revision')::integer;
   a.data:=saved->'data';
  end if;
 end if;
 if p_blocker is not null then
  if p_blocker->>'status' is distinct from 'open' or exists (
   select 1 from jsonb_array_elements(coalesce(a.data#>'{fieldPlan,blockers}','[]'::jsonb)) b
   where b->>'id'=p_blocker->>'id'
  ) then raise exception 'Este bloqueo ya existe o su estado es inválido.'; end if;
  perform public.dydem_write_blocker(p_id,a.revision,p_blocker,false);
  select * into strict a from public.activities where id=p_id and deleted_at is null;
 end if;
 return jsonb_build_object('id',a.id,'data',a.data,'revision',a.revision);
end $$;
revoke all on function public.dydem_save_field_update(bigint,integer,integer,integer,jsonb) from public, anon;
grant execute on function public.dydem_save_field_update(bigint,integer,integer,integer,jsonb) to authenticated;
