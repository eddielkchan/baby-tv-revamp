-- All identities and data are synthetic. Run only in the temporary CI database.
insert into public.household(id) values(2);
insert into public.household_members values(2,'22222222-2222-2222-2222-222222222222');
insert into public.videos(household_id,youtube_id,cat,name,position) values(2,'jVeYnCehEFE','Private','Private video',0);

set role anon;
do $$ begin
  if public.read_shared_v2(1)->'videos'->0->>'name' is distinct from 'Original' then raise exception 'Anonymous household 1 read failed'; end if;
  if public.read_shared_v2(2) is not null then raise exception 'Anonymous private household exposure'; end if;
  if (select count(*) from public.videos)<>1 then raise exception 'Anonymous video scope failed'; end if;
  if has_function_privilege(current_user,'public.save_shared_v2(bigint,jsonb,jsonb,integer)','execute') or has_function_privilege(current_user,'public.restore_shared_v2(bigint,integer)','execute') then raise exception 'Anonymous RPC execution granted'; end if;
  begin
    perform public.save_shared_v2(0,'[]','{}');
    raise exception 'Anonymous write was allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
do $$ begin
  if public.read_shared_v2(2)->'videos'->0->>'name' is distinct from 'Private video' then raise exception 'Member read failed'; end if;
  begin
    perform public.save_shared_v2(0,'[]','{}',1);
    raise exception 'Cross-household write was allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.videos set name='Tampered';
    raise exception 'Direct update was allowed';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
do $$
declare
  v bigint;
  settings jsonb := '{"limit_wd":20,"limit_we":30,"bed_on":true,"bed_start":"20:00","bed_end":"07:00","locked_cats":[],"sound":true}';
  catalog jsonb := '[{"youtube_id":"jVeYnCehEFE","cat":"Test","name":"Updated"}]';
begin
  if public.read_shared_v2(2) is not null then raise exception 'Other household read allowed'; end if;
  v:=public.save_shared_v2(0,catalog,settings);
  if v<>1 or public.read_shared_v2()->'videos'->0->>'name' is distinct from 'Updated' then raise exception 'Save failed'; end if;
  if (public.read_shared_v2()->'house'->>'limit_wd')::int<>20 then raise exception 'Settings update failed'; end if;
  begin
    perform public.save_shared_v2(0,catalog,settings);
    raise exception 'Stale version was not rejected';
  exception when sqlstate 'PT409' then null; end;
  begin
    perform public.save_shared_v2(1,catalog||catalog,settings);
    raise exception 'Duplicate catalog was not rejected';
  exception when unique_violation then null; end;
  if (public.read_shared_v2()->>'version')::bigint<>1 or public.read_shared_v2()->'videos'->0->>'name' is distinct from 'Updated' then raise exception 'Failed update was not atomic'; end if;
  v:=public.restore_shared_v2(1);
  if v<>2 or public.read_shared_v2()->'videos'->0->>'name' is distinct from 'Original' then raise exception 'Restore failed'; end if;
  if (public.read_shared_v2()->'house'->>'limit_wd')::int<>0 then raise exception 'Settings restore failed'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.household_history where household_id=1)<>2 then raise exception 'History incomplete'; end if;
  if (select name from public.videos where household_id=2) is distinct from 'Private video' then raise exception 'Other household modified'; end if;
end $$;
select 'Database migration, membership, RLS, conflict, atomicity, and restore passed' as result;
