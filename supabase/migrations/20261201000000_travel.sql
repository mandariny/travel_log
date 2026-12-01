create schema if not exists travel_private;
revoke all on schema travel_private from public, anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id), name text not null check(length(name) between 1 and 120)
);
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default replace(gen_random_uuid()::text,'-','') || left(replace(gen_random_uuid()::text,'-',''),16),
  owner uuid not null references public.profiles, mode text not null check(mode in ('demo','google')),
  title text not null, destination text not null, start date not null, "end" date not null,
  zone text not null, currency text not null, revision bigint not null default 1,
  check("end" between start and start+365)
);
create table travel_private.room_secrets (
  room uuid primary key references public.rooms, hash text not null
);
create table public.members (
  room uuid references public.rooms, user_id uuid references public.profiles,
  active boolean not null default true, notify boolean not null default true, primary key(room,user_id)
);
create index members_user on public.members(user_id, active);
create function travel_private.guard_capacity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if not new.active then return new; end if;
  if tg_op='UPDATE' then
    if old.active then return new; end if;
  end if;
  perform 1 from public.rooms where id=new.room for update;
  if (select count(*) from public.members where room=new.room and active)>=10 then
    raise exception using errcode='PT409',message='여행방 정원이 찼습니다.';
  end if;
  return new;
end $$;
create trigger member_limit before insert or update of active on public.members
for each row execute function travel_private.guard_capacity();
create table public.items (
  room uuid references public.rooms, id text, kind text not null
    check(kind in ('schedule','booking','notice','personal','packing','expense','transfer')),
  author uuid not null references public.profiles, parent text, data jsonb not null,
  version integer not null default 1, updated timestamptz not null default now(),
  primary key(room,id), foreign key(room,parent) references public.items(room,id) on delete cascade
);
create index items_room_kind on public.items(room,kind);
create table public.reads (
  room uuid, item text, user_id uuid references public.profiles, version integer not null,
  primary key(room,item,user_id), foreign key(room,item) references public.items(room,id) on delete cascade
);
create table travel_private.rate_limits (key text primary key, hits int not null, expires timestamptz not null);
create table travel_private.push_subscriptions (
  endpoint text primary key, user_id uuid not null references public.profiles, subscription jsonb not null
);
create table travel_private.push_deliveries (
  room uuid, item text, version integer, endpoint text references travel_private.push_subscriptions on delete cascade,
  primary key(room,item,version,endpoint), foreign key(room,item) references public.items(room,id) on delete cascade
);

create function public.travel_member(p_room text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.members m where m.room::text=p_room and m.user_id=auth.uid() and m.active);
$$;
create function public.travel_shared(p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid()=p_user or exists(
    select 1 from public.members mine join public.members theirs using(room)
    where mine.user_id=auth.uid() and mine.active and theirs.user_id=p_user);
$$;
revoke all on function public.travel_member(text),public.travel_shared(uuid) from public;
grant execute on function public.travel_member(text),public.travel_shared(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.members enable row level security;
alter table public.items enable row level security;
alter table public.reads enable row level security;
revoke all on public.profiles,public.rooms,public.members,public.items,public.reads from anon,authenticated;
grant select on public.profiles,public.rooms,public.members,public.items,public.reads to authenticated;
create policy profile_visibility on public.profiles for select to authenticated using(public.travel_shared(id));
create policy room_members_only on public.rooms for select to authenticated using(public.travel_member(id::text));
create policy member_directory on public.members for select to authenticated using(public.travel_member(room::text));
create policy item_visibility on public.items for select to authenticated using(
  public.travel_member(room::text) and (kind<>'personal' or author=(select auth.uid()))
  and (kind<>'notice' or ((data->>'due')::timestamptz <= now() and
    exists(select 1 from public.members m where m.room=items.room and m.user_id=(select auth.uid()) and m.notify)))
);
create policy reads_own on public.reads for select to authenticated using(user_id=(select auth.uid()) and public.travel_member(room::text));
alter publication supabase_realtime add table public.rooms;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('travel-photos','travel-photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy travel_photo_select on storage.objects for select to authenticated using (
  bucket_id='travel-photos' and public.travel_member((storage.foldername(name))[1]));
create policy travel_photo_insert on storage.objects for insert to authenticated with check (
  bucket_id='travel-photos' and public.travel_member((storage.foldername(name))[1])
  and (storage.foldername(name))[2]=(select auth.uid())::text and array_length(storage.foldername(name),1)=2);
create policy travel_photo_delete on storage.objects for delete to authenticated using (
  bucket_id='travel-photos' and public.travel_member((storage.foldername(name))[1])
  and (storage.foldername(name))[2]=(select auth.uid())::text);

create function public.travel_rate_limit(p_key text,p_max int) returns boolean
language plpgsql security definer set search_path='' as $$
declare n int;
begin
  insert into travel_private.rate_limits values(p_key,1,now()+interval '10 minutes')
  on conflict(key) do update set
    hits=case when rate_limits.expires<=now() then 1 else least(rate_limits.hits+1,p_max+1) end,
    expires=case when rate_limits.expires<=now() then excluded.expires else rate_limits.expires end
  returning hits into n;
  return n<=p_max;
end $$;

create function public.travel_create(p_user uuid,p_name text,p_mode text,p_hash text,p_room jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare r uuid; requested uuid := coalesce((p_room->>'requestId')::uuid,gen_random_uuid());
begin
  insert into public.profiles values(p_user,p_name) on conflict(id) do update set name=excluded.name;
  insert into public.rooms(id,owner,mode,title,destination,start,"end",zone,currency)
    values(requested,p_user,p_mode,p_room->>'title',p_room->>'destination',(p_room->>'start')::date,(p_room->>'end')::date,p_room->>'zone',p_room->>'currency')
    on conflict(id) do nothing returning id into r;
  if r is null then
    if exists(select 1 from public.rooms where id=requested and owner=p_user and mode=p_mode) then return requested; end if;
    raise exception using errcode='PT409',message='방 생성 요청이 충돌했습니다.';
  end if;
  insert into travel_private.room_secrets values(r,p_hash);
  insert into public.members(room,user_id) values(r,p_user);
  return r;
end $$;

create function public.travel_join_lookup(p_code text,p_mode text,p_user uuid) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('id',r.id,'hash',s.hash,'active',coalesce(m.active,false))
  from public.rooms r join travel_private.room_secrets s on s.room=r.id
  left join public.members m on m.room=r.id and m.user_id=p_user
  where r.code=p_code and r.mode=p_mode;
$$;
create function public.travel_join(p_room uuid,p_user uuid,p_name text,p_hash text,p_mode text) returns uuid
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.rooms where id=p_room and mode=p_mode for update;
  if not found then raise exception using errcode='PT403',message='초대 정보를 확인해 주세요.'; end if;
  if exists(select 1 from public.members where room=p_room and user_id=p_user and active) then return p_room; end if;
  if not exists(select 1 from travel_private.room_secrets where room=p_room and hash=p_hash) then
    raise exception using errcode='PT403',message='초대 비밀번호가 변경되었습니다.';
  end if;
  if (select count(*) from public.members where room=p_room and active)>=10 then
    raise exception using errcode='PT409',message='여행방 정원이 찼습니다.';
  end if;
  insert into public.profiles values(p_user,p_name) on conflict(id) do update set name=excluded.name;
  insert into public.members(room,user_id) values(p_room,p_user) on conflict(room,user_id) do update set active=true;
  update public.rooms set revision=revision+1 where id=p_room;
  return p_room;
end $$;

create function public.travel_change(p_room uuid,p_user uuid,p_revision bigint,p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.rooms; old public.items; step jsonb; target uuid; n integer;
  item_id text := p->>'id'; kind_name text := p->>'kind'; act text := p->>'action';
begin
  select * into r from public.rooms where id=p_room for update;
  if not exists(select 1 from public.members where room=p_room and user_id=p_user and active) then
    raise exception using errcode='PT403',message='여행방에 접근할 권한이 없습니다.';
  end if;
  if act='item' then
    select * into old from public.items where room=p_room and id=item_id;
    if old.kind='personal' and old.author<>p_user then raise exception using errcode='PT403',message='개인 준비물에 접근할 수 없습니다.'; end if;
    if old.parent is not null or old.kind='notice' then raise exception using errcode='PT400',message='예약에서 연결 항목을 변경해 주세요.'; end if;
    if coalesce(old.version,0) is distinct from (p->>'version')::int then raise exception using errcode='PT409',message='다른 변경이 먼저 저장되었습니다. 목록에서 다시 열어 주세요.'; end if;
    if r.revision<>p_revision then raise exception using errcode='PT409',message='방 정보가 변경되었습니다. 잠시 후 다시 저장해 주세요.'; end if;
    if (p->>'remove')::boolean is true then
      delete from public.items where room=p_room and id=item_id;
    else
      if (old.kind is not null and old.kind<>kind_name) or kind_name='notice' then
        raise exception using errcode='PT400',message='항목 유형을 변경할 수 없습니다.';
      end if;
      insert into public.items(room,id,kind,author,data) values(p_room,item_id,kind_name,p_user,p->'data')
      on conflict(room,id) do update set data=excluded.data, version=items.version+1, updated=now()
        where items.data is distinct from excluded.data;
      if kind_name='booking' then
        delete from public.items i where i.room=p_room and i.parent=item_id and not exists(
          select 1 from jsonb_array_elements(p->'children') c where i.id=item_id||'-'||(c->>'key'));
        for step in select * from jsonb_array_elements(p->'children') loop
          if exists(select 1 from public.items i where i.room=p_room and i.id=item_id||'-'||(step->>'key') and i.parent is distinct from item_id) then
            raise exception using errcode='PT409',message='연결 항목 식별자가 충돌했습니다.';
          end if;
          insert into public.items(room,id,kind,author,parent,data) values(
            p_room,item_id||'-'||(step->>'key'),step->>'kind',coalesce(old.author,p_user),item_id,step->'data')
          on conflict(room,id) do update set data=excluded.data,version=items.version+1,updated=now()
            where items.data is distinct from excluded.data;
        end loop;
      end if;
    end if;
    if coalesce(old.kind,kind_name)='personal' then return; end if;
  elsif act='read' then
    select version into n from public.items i where i.room=p_room and i.id=item_id and i.kind='notice' and
      (i.data->>'due')::timestamptz<=now() and exists(select 1 from public.members where room=p_room and user_id=p_user and notify);
    if not found then raise exception using errcode='PT404',message='알림을 찾을 수 없습니다.'; end if;
    insert into public.reads values(p_room,item_id,p_user,n) on conflict(room,item,user_id) do update set version=excluded.version;
    return;
  elsif act='notify' then
    update public.members set notify=coalesce((p->>'enabled')::boolean,false) where room=p_room and user_id=p_user;
    return;
  else
    if act in ('password','kick','delegate') and r.owner<>p_user then
      raise exception using errcode='PT403',message='방장만 할 수 있습니다.';
    end if;
    if act='password' then
      update travel_private.room_secrets set hash=p->>'hash' where room=p_room;
    elsif act in ('leave','kick','delegate') then
      target := case when act='leave' then p_user else (p->>'target')::uuid end;
      if target=r.owner then raise exception using errcode='PT409',message='다른 멤버에게 방장을 위임해 주세요.'; end if;
      if not exists(select 1 from public.members where room=p_room and user_id=target and active) then
        raise exception using errcode='PT404',message='참여 중인 멤버가 아닙니다.';
      end if;
      if act='delegate' then update public.rooms set owner=target where id=p_room;
      else update public.members set active=false where room=p_room and user_id=target; end if;
    elsif act <> 'photos' then
      raise exception using errcode='PT400',message='지원하지 않는 작업입니다.';
    end if;
  end if;
  update public.rooms set revision=revision+1 where id=p_room;
end $$;

create function public.travel_subscription(p_user uuid,p_endpoint text,p_subscription jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_subscription is null then
    delete from travel_private.push_subscriptions where endpoint=p_endpoint and user_id=p_user;
  else
    insert into travel_private.push_subscriptions values(p_endpoint,p_user,p_subscription)
    on conflict(endpoint) do update set user_id=excluded.user_id, subscription=excluded.subscription;
  end if;
end $$;

create function public.travel_claim_push() returns table(room uuid,item text,version int,endpoint text,user_id uuid,subscription jsonb,title text)
language sql security definer set search_path='' as $$
  with due as (
    select i.room,i.id,i.version,s.endpoint
    from public.items i join public.members m on m.room=i.room and m.active and m.notify
    join public.rooms r on r.id=i.room and r.mode='google'
    join travel_private.push_subscriptions s on s.user_id=m.user_id
    where i.kind='notice' and (i.data->>'due')::timestamptz<= now()
      and (i.data->>'utc')::timestamptz+interval '2 minutes'>=now()
      and not exists(select 1 from travel_private.push_deliveries d where (d.room,d.item,d.version,d.endpoint)=(i.room,i.id,i.version,s.endpoint))
    order by (i.data->>'due')::timestamptz limit 100
  ), claimed as (
    insert into travel_private.push_deliveries select * from due on conflict do nothing returning *
  )
  select c.room,c.item,c.version,c.endpoint,s.user_id,s.subscription,i.data->>'title'
  from claimed c join public.items i on i.room=c.room and i.id=c.item
  join travel_private.push_subscriptions s on s.endpoint=c.endpoint;
$$;

revoke all on function public.travel_create(uuid,text,text,text,jsonb), public.travel_join_lookup(text,text,uuid),
 public.travel_join(uuid,uuid,text,text,text), public.travel_change(uuid,uuid,bigint,jsonb), public.travel_rate_limit(text,int),
 public.travel_subscription(uuid,text,jsonb), public.travel_claim_push() from public,anon,authenticated;
grant execute on function public.travel_create(uuid,text,text,text,jsonb), public.travel_join_lookup(text,text,uuid),
 public.travel_join(uuid,uuid,text,text,text), public.travel_change(uuid,uuid,bigint,jsonb), public.travel_rate_limit(text,int),
 public.travel_subscription(uuid,text,jsonb), public.travel_claim_push() to service_role;
