-- The rubro screens need links between visible activities, not Gantt administration.
create or replace function public.dydem_activity_predecessor_links()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with visible as materialized (
    select a.id from public.activities a
    where a.deleted_at is null and public.dydem_has_project_access(a.project_id)
  )
  select coalesce(jsonb_object_agg(c.activity_id::text,
    jsonb_build_object('included', c.included, 'ids', links.ids, 'unavailable', links.unavailable)), '{}'::jsonb)
  from public.dydem_critical_config c
  join visible owner_activity on owner_activity.id = c.activity_id
  cross join lateral (
    select coalesce(jsonb_agg(v.id order by p.seq) filter (where v.id is not null), '[]'::jsonb) as ids,
           coalesce(bool_or(v.id is null), false) as unavailable
    from unnest(c.predecessors) with ordinality p(id,seq)
    left join visible v on v.id = p.id
  ) links
$$;
revoke all on function public.dydem_activity_predecessor_links() from public, anon;
grant execute on function public.dydem_activity_predecessor_links() to authenticated;
-- Validate the calendar inputs on existing write paths, including administrative imports.
create function dydem_private.check_field_plan() returns trigger language plpgsql set search_path='' as $$
declare f jsonb:=new.data->'fieldPlan'; v text; obj jsonb; item record;
begin
 if f is null or (tg_op='UPDATE' and f is not distinct from old.data->'fieldPlan') then return new;end if;
 if jsonb_typeof(f)<>'object' then raise exception 'Programación de campo inválida.';end if;
 foreach v in array array['remaining','plannedDays'] loop
  if f ? v and f->v<>'null' and (jsonb_typeof(f->v)<>'number' or (f->>v) !~ '^[0-9]{1,4}$' or (f->>v)::numeric not between 1 and 3650) then raise exception 'Revisa la duración en jornadas.';end if;
 end loop;
 foreach v in array array['milestone','natural'] loop
  if f ? v and jsonb_typeof(f->v)<>'boolean' then raise exception 'Indicador inválido.';end if;
 end loop;
 if length(f->>'crew')>100 then raise exception 'Nombre de cuadrilla demasiado largo.';end if;
 if nullif(f->>'target','') is not null and ((f->>'target') !~ '^\d{4}-\d{2}-\d{2}$' or to_char((f->>'target')::date,'YYYY-MM-DD')<>f->>'target') then raise exception 'Fecha objetivo inválida.';end if;
 if f ? 'pins' then
  if jsonb_typeof(f->'pins')<>'array' then raise exception 'Ubicaciones inválidas.';end if;
  for obj in select jsonb_array_elements(f->'pins') loop
   if jsonb_typeof(obj->'x') is distinct from 'number' or jsonb_typeof(obj->'y') is distinct from 'number'
    or (obj->>'x')::numeric not between 0 and 1 or (obj->>'y')::numeric not between 0 and 1
    or not exists(select 1 from public.dydem_plan_records r where r.kind='drawing' and r.key=obj->>'drawing') then
    raise exception 'El punto debe pertenecer a una revisión disponible del plano.';end if;
  end loop;
 end if;
 if f ? 'rules' then
  for item in select * from jsonb_each(f->'rules') loop
   if item.key !~ '^[0-9]+$' or coalesce(item.value->>'type','') not in ('FS','SS','FF','SF') or jsonb_typeof(item.value->'lag') is distinct from 'number'
    or (item.value->>'lag') !~ '^-?[0-9]{1,3}$' then raise exception 'Tipo de dependencia o desfase inválido.';end if;
  end loop;
 end if;
 return new;
end $$;
revoke all on function dydem_private.check_field_plan() from public,anon,authenticated;
create trigger check_field_plan before insert or update of data on public.activities for each row execute function dydem_private.check_field_plan();
alter table public.dydem_plan_records add constraint drawing_revision_number check(kind<>'drawing' or
 (jsonb_typeof(payload->'revision') in ('number','string') and (payload->>'revision') ~ '^[1-9][0-9]{0,5}$'));
