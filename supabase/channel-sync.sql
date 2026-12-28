-- Additive migration. Run as database administrator, not the browser role.
-- Runner is deliberately NOLOGIN until its password is set privately.
begin;
create role btv_sync_runner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication;
create schema btv_sync;
revoke all on schema btv_sync from public, anon, authenticated;
grant usage on schema btv_sync to btv_sync_runner;

create table btv_sync.settings (
  singleton boolean primary key check(singleton),
  started_at timestamptz not null default now()
);
insert into btv_sync.settings(singleton) values(true);
create table btv_sync.seen (
  youtube_id text primary key check(youtube_id ~ '^[A-Za-z0-9_-]{11}$')
);
insert into btv_sync.seen select youtube_id from public.videos where household_id=1;
alter table btv_sync.settings enable row level security;
alter table btv_sync.seen enable row level security;
revoke all on all tables in schema btv_sync from public, anon, authenticated, btv_sync_runner;

create function btv_sync.remember_video() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.household_id=1 then
    insert into btv_sync.seen(youtube_id) values(new.youtube_id) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function btv_sync.remember_video() from public, anon, authenticated, btv_sync_runner;
create trigger btv_sync_remember after insert on public.videos
for each row execute function btv_sync.remember_video();

create function btv_sync.append_new(feed jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare rev bigint; start_time timestamptz; current_count integer; base_pos integer; inserted integer; additions jsonb;
begin
  if feed is null or jsonb_typeof(feed)<>'array' or jsonb_array_length(feed)>2000 then
    raise exception 'Invalid channel metadata batch';
  end if;
  if exists(select 1 from jsonb_array_elements(feed) item where
    coalesce(item->>'id','') !~ '^[A-Za-z0-9_-]{11}$' or
    coalesce(item->>'source','') not in ('msrachel','blippi','numberblocks') or
    char_length(coalesce(item->>'name','')) not between 1 and 300 or
    nullif(item->>'published_at','') is null) then raise exception 'Invalid channel item'; end if;

  select revision into strict rev from public.household where id=1 for update;
  select started_at into strict start_time from btv_sync.settings where singleton;
  select count(*),coalesce(max(position),-1) into current_count,base_pos from public.videos where household_id=1;
  select coalesce(jsonb_agg(x.item order by (x.item->>'published_at')::timestamptz desc,x.item->>'id'),'[]') into additions
  from (select distinct on (item->>'id') item from jsonb_array_elements(feed) item
    where (item->>'published_at')::timestamptz >= start_time
      and (item->>'published_at')::timestamptz <= now()
      and not exists(select 1 from btv_sync.seen s where s.youtube_id=item->>'id')
      and not exists(select 1 from public.videos v where v.household_id=1 and v.youtube_id=item->>'id')
    order by item->>'id', (item->>'published_at')::timestamptz desc) x;
  inserted:=jsonb_array_length(additions);
  if inserted=0 then return jsonb_build_object('added',0,'revision',rev); end if;
  if current_count+inserted>10000 then raise exception 'Catalog size limit exceeded'; end if;
  insert into public.household_history(household_id,revision,snapshot)
    values(1,rev,public.read_shared_v2(1));
  insert into public.videos(household_id,youtube_id,cat,name,position)
    select 1,item->>'id',case item->>'source'
      when 'msrachel' then '🌸 Ms Rachel'
      when 'blippi' then '🧡 Blippi Playtime'
      when 'numberblocks' then '🔢 Numberblocks 新片'
    end,item->>'name',base_pos+ordinality::integer
    from jsonb_array_elements(additions) with ordinality as src(item,ordinality);
  update public.household set revision=rev+1,updated_at=now() where id=1;
  return jsonb_build_object('added',inserted,'revision',rev+1);
end $$;
revoke all on function btv_sync.append_new(jsonb) from public, anon, authenticated;
grant execute on function btv_sync.append_new(jsonb) to btv_sync_runner;
commit;
