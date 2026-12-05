-- Restore the previous scheduling behavior while keeping subsequently entered activity data.
begin;
drop trigger cf_flex_cascade on public.activities;
drop trigger flex_check_work_start on public.activities;
drop trigger check_fs_activity on public.activities;
do $$
declare f record;
begin
 if (select count(*) from dydem_private.pre_flex_d09711d where kind='function')<>3 then
  raise exception 'Faltan definiciones de la versión respaldada.';
 end if;
 for f in select snapshot from dydem_private.pre_flex_d09711d where kind='function' loop
  execute (f.snapshot#>>'{}');
 end loop;
end $$;
create constraint trigger check_fs_activity after insert or update on public.activities deferrable initially deferred
 for each row execute function dydem_private.check_fs_dates();
drop function dydem_private.flex_check_work_start(),dydem_private.flex_cascade(),dydem_private.flex_derived(bigint,jsonb),
 dydem_private.flex_shift(jsonb,date,date,jsonb,date),dydem_private.flex_release(text,integer,date,date,integer,jsonb),
 dydem_private.flex_move(date,integer,jsonb),dydem_private.flex_work_count(date,date,jsonb),dydem_private.flex_start(jsonb),dydem_private.flex_started(jsonb);
drop view dydem_private.flex_edges;
drop table dydem_private.flex_write;
commit;
