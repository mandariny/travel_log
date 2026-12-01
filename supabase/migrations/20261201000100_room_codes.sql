alter table public.rooms alter column code set default
  left(replace(gen_random_uuid()::text, '-', ''), 12);

create or replace function public.travel_create(p_user uuid,p_name text,p_mode text,p_hash text,p_room jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  r uuid;
  requested uuid := coalesce((p_room->>'requestId')::uuid,gen_random_uuid());
begin
  insert into public.profiles values(p_user,p_name) on conflict(id) do update set name=excluded.name;

  for attempt in 1..8 loop
    insert into public.rooms(id,owner,mode,title,destination,start,"end",zone,currency)
      values(requested,p_user,p_mode,p_room->>'title',p_room->>'destination',(p_room->>'start')::date,(p_room->>'end')::date,p_room->>'zone',p_room->>'currency')
      on conflict do nothing returning id into r;
    exit when r is not null;

    if exists(select 1 from public.rooms where id=requested) then
      if exists(select 1 from public.rooms where id=requested and owner=p_user and mode=p_mode) then return requested; end if;
      raise exception using errcode='PT409',message='방 생성 요청이 충돌했습니다.';
    end if;
  end loop;

  if r is null then
    raise exception using errcode='PT503',message='방번호를 발급하지 못했습니다. 다시 시도해 주세요.';
  end if;
  insert into travel_private.room_secrets values(r,p_hash);
  insert into public.members(room,user_id) values(r,p_user);
  return r;
end $$;
