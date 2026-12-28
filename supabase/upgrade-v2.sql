-- Run in Supabase SQL Editor after backing up the live database.
-- Replace the UUID below with the *verified existing parent Auth user ID*.
-- This is intentionally a manual, fail-closed migration. Do not run unchanged.
begin;

create table public.household_members (
  household_id integer not null references public.household(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (household_id,user_id)
);
alter table public.household_members enable row level security;
revoke all on public.household_members from anon, authenticated;
do $$
declare parent_id uuid := '00000000-0000-0000-0000-000000000000';
begin
  if parent_id = '00000000-0000-0000-0000-000000000000' or not exists(select 1 from auth.users where id=parent_id) then
    raise exception 'Set the verified parent Auth user UUID before applying migration';
  end if;
  insert into public.household_members(household_id,user_id) values(1,parent_id);
end $$;

alter table public.household drop constraint household_id_check;
alter table public.household add column revision bigint not null default 0;
alter table public.videos add column household_id integer not null default 1 references public.household(id);
alter table public.videos drop constraint videos_pkey;
alter table public.videos add primary key(household_id,youtube_id);
create index videos_household_position on public.videos(household_id,position);

create table public.household_history (
  household_id integer not null references public.household(id),
  revision bigint not null,
  snapshot jsonb not null,
  saved_at timestamptz not null default now(),
  primary key(household_id,revision)
);
alter table public.household_history enable row level security;
revoke all on public.household_history from anon, authenticated;

create function public.is_household_parent(target integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.household_members m where m.household_id=target and m.user_id=auth.uid());
$$;
revoke all on function public.is_household_parent(integer) from public, anon;
grant execute on function public.is_household_parent(integer) to authenticated;

drop policy anyone_read_household on public.household;
drop policy anyone_read_videos on public.videos;
drop policy parent_write_household on public.household;
drop policy parent_write_videos on public.videos;
-- Household 1 is intentionally public-read for the existing child UI.
create policy public_child_household on public.household for select to anon,authenticated using(id=1);
create policy public_child_videos on public.videos for select to anon,authenticated using(household_id=1);
create policy member_read_household on public.household for select to authenticated using(public.is_household_parent(id));
create policy member_read_videos on public.videos for select to authenticated using(public.is_household_parent(household_id));
revoke insert,update,delete on public.household,public.videos from anon,authenticated;
revoke execute on function public.replace_catalog(jsonb) from public,anon,authenticated;

-- Single-statement consistent snapshot, including the entire catalog in one response.
create function public.read_shared_v2(target integer default 1) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('version',h.revision,'house',to_jsonb(h)-'id'-'revision',
    'videos',coalesce((select jsonb_agg(jsonb_build_object('youtube_id',v.youtube_id,'cat',v.cat,'name',v.name) order by v.position,v.youtube_id)
      from public.videos v where v.household_id=h.id),'[]'::jsonb))
  from public.household h where h.id=target;
$$;
revoke all on function public.read_shared_v2(integer) from public;
grant execute on function public.read_shared_v2(integer) to anon,authenticated;

-- Explicit membership check, row lock and revision check; the entire write is atomic.
create function public.save_shared_v2(expected_version bigint,catalog jsonb,settings jsonb,target integer default 1) returns bigint
language plpgsql security definer set search_path = '' as $$
declare current_version bigint;
begin
  if not public.is_household_parent(target) then raise insufficient_privilege using message='Parent membership required'; end if;
  select revision into current_version from public.household where id=target for update;
  if not found then raise exception 'Unknown household'; end if;
  if expected_version is distinct from current_version then
    raise sqlstate 'PT409' using message='Cloud revision conflict';
  end if;
  if catalog is null or jsonb_typeof(catalog)<>'array' or jsonb_array_length(catalog) not between 1 and 10000 then
    raise exception 'Invalid catalog';
  end if;
  if settings is null or jsonb_typeof(settings)<>'object' or
     coalesce(settings->>'bed_start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
     coalesce(settings->>'bed_end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Invalid settings';
  end if;
  insert into public.household_history(household_id,revision,snapshot)
    values(target,current_version,public.read_shared_v2(target));
  delete from public.videos where household_id=target;
  insert into public.videos(household_id,youtube_id,cat,name,position)
    select target,item->>'youtube_id',item->>'cat',item->>'name',(ordinality-1)::integer
    from jsonb_array_elements(catalog) with ordinality as row(item,ordinality);
  update public.household set
    limit_wd=(settings->>'limit_wd')::integer,limit_we=(settings->>'limit_we')::integer,
    bed_on=(settings->>'bed_on')::boolean,bed_start=settings->>'bed_start',bed_end=settings->>'bed_end',
    locked_cats=array(select jsonb_array_elements_text(settings->'locked_cats')),
    sound=(settings->>'sound')::boolean,updated_at=now(),revision=current_version+1
    where id=target;
  return current_version+1;
end $$;
revoke all on function public.save_shared_v2(bigint,jsonb,jsonb,integer) from public, anon;
grant execute on function public.save_shared_v2(bigint,jsonb,jsonb,integer) to authenticated;

create function public.restore_shared_v2(expected_version bigint, target integer default 1) returns bigint
language plpgsql security definer set search_path = '' as $$
declare previous jsonb;
begin
  if not public.is_household_parent(target) then raise insufficient_privilege using message='Parent membership required'; end if;
  select snapshot into previous from public.household_history where household_id=target and revision=expected_version-1;
  if previous is null then raise exception 'No previous revision'; end if;
  return public.save_shared_v2(expected_version,previous->'videos',previous->'house',target);
end $$;
revoke all on function public.restore_shared_v2(bigint,integer) from public, anon;
grant execute on function public.restore_shared_v2(bigint,integer) to authenticated;
commit;
