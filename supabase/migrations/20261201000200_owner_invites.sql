create table travel_private.room_invites (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  room uuid not null references public.rooms on delete cascade,
  issued_by uuid not null references public.profiles,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  used_by uuid references public.profiles
);
create index room_invites_room_expiry on travel_private.room_invites(room,expires_at);
revoke all on travel_private.room_invites from public, anon, authenticated;

drop function public.travel_join_lookup(text,text,uuid);
alter table public.rooms drop column code;
revoke execute on function public.travel_join(uuid,uuid,text,text,text) from service_role;

create or replace function public.travel_create(p_user uuid,p_name text,p_mode text,p_hash text,p_room jsonb) returns uuid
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

create function public.travel_invite_issue(p_room uuid,p_user uuid,p_token_hash text) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.rooms where id=p_room and owner=p_user for update;
  if not found or not exists(select 1 from public.members where room=p_room and user_id=p_user and active) then
    raise exception using errcode='PT403',message='방장만 초대 링크를 만들 수 있습니다.';
  end if;
  delete from travel_private.room_invites where room=p_room and expires_at<=now();
  insert into travel_private.room_invites(token_hash,room,issued_by) values(p_token_hash,p_room,p_user);
end $$;

create function public.travel_invite_lookup(p_token_hash text,p_mode text,p_user uuid) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('id',r.id,'hash',s.hash,'active',coalesce(m.active,false))
  from travel_private.room_invites i join public.rooms r on r.id=i.room
  join travel_private.room_secrets s on s.room=r.id
  left join public.members m on m.room=r.id and m.user_id=p_user
  where i.token_hash=p_token_hash and i.expires_at>now() and i.issued_by=r.owner and r.mode=p_mode
    and (i.used_by is null or (i.used_by=p_user and m.active));
$$;

create function public.travel_invite_accept(p_room uuid,p_user uuid,p_name text,p_hash text,p_mode text,p_token_hash text) returns uuid
language plpgsql security definer set search_path='' as $$
declare used uuid;
begin
  perform 1 from public.rooms where id=p_room and mode=p_mode for update;
  select i.used_by into used from travel_private.room_invites i join public.rooms r on r.id=i.room
    where i.room=p_room and i.token_hash=p_token_hash and i.expires_at>now() and i.issued_by=r.owner and r.mode=p_mode;
  if not found then raise exception using errcode='PT403',message='사용할 수 없는 초대 링크입니다.'; end if;
  if exists(select 1 from public.members where room=p_room and user_id=p_user and active) and (used is null or used=p_user) then
    return p_room;
  end if;
  if used is not null then raise exception using errcode='PT403',message='이미 사용된 초대 링크입니다.'; end if;
  perform public.travel_join(p_room,p_user,p_name,p_hash,p_mode);
  update travel_private.room_invites set used_by=p_user where token_hash=p_token_hash;
  return p_room;
end $$;

create function travel_private.clear_room_invites_on_transfer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from travel_private.room_invites where room=new.id;
  return new;
end $$;
create trigger clear_room_invites_on_transfer after update of owner on public.rooms
for each row when (old.owner is distinct from new.owner)
execute function travel_private.clear_room_invites_on_transfer();

revoke all on function public.travel_invite_issue(uuid,uuid,text),public.travel_invite_lookup(text,text,uuid),
  public.travel_invite_accept(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.travel_invite_issue(uuid,uuid,text),public.travel_invite_lookup(text,text,uuid),
  public.travel_invite_accept(uuid,uuid,text,text,text,text) to service_role;
