-- Run with a test administrator on a migrated database. All rows are synthetic.
begin;
do $$
declare
  d date:=(statement_timestamp() at time zone 'America/Mexico_City')::date;
  first_id constant bigint:=970006100;
  item jsonb;
begin
  if not public.is_dydem_admin() then raise exception 'Se requiere una sesión de prueba de administrador.';end if;
  for i in 0..2 loop
    item:=jsonb_build_object('id',first_id+i,'annex','2099-43-'||(900+i)::text,'weekCode','2099-S43',
      'title','Prueba de propuesta original','progress',0,'fieldPlan',jsonb_build_object('natural',true),
      'start',d-30,'end',d-25);
    if i=0 then
      item:=item||jsonb_build_object('start',d+1,'end',d+3);
    elsif i=1 then
      item:=item||jsonb_build_object('revisedEnd',d-12,'additionalEnds',jsonb_build_array(d+8),
        'proposalStarts',jsonb_build_array(null,d+4));
    end if;
    insert into public.activities(id,annex,data) values(first_id+i,item->>'annex',item);
  end loop;
end $$;
set constraints all immediate;
insert into public.dydem_critical_config(activity_id,included,predecessors)
values(970006101,true,array[970006100]::bigint[]);
do $$
declare
  d date:=(statement_timestamp() at time zone 'America/Mexico_City')::date;
  prior jsonb;
  patch jsonb:=jsonb_build_object('start',d-21,'end',d-21);
begin
  select data into strict prior from public.activities where id=970006101;
  update public.activities set data=data||patch where id=970006101;
  if (select data from public.activities where id=970006101) is distinct from prior||patch then
    raise exception 'La corrección alteró el historial de las propuestas posteriores.';
  end if;
  begin
    update public.activities set data=data||jsonb_build_object('end',d-12) where id=970006101;
    raise exception 'Se permitió ocultar la propuesta 2.';
  exception when check_violation then null;
  end;
  update public.activities set data=data||patch where id=970006102;
  if exists(select from public.activities where id=970006102 and (data ? 'revisedEnd' or not data @> patch)) then
    raise exception 'La corrección de una propuesta vencida debe conservar el número 1.';
  end if;
end $$;
rollback;
