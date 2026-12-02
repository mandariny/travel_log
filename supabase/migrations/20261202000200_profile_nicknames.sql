create table travel_private.profile_nicknames (
  profile_id uuid primary key references public.profiles on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 120)
);
revoke all on travel_private.profile_nicknames from public,anon,authenticated;

-- Room creation and joining can refresh the default profile name.
create function travel_private.keep_profile_nickname() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  new.name := coalesce((select nickname from travel_private.profile_nicknames where profile_id=new.id),new.name);
  return new;
end $$;

create trigger keep_profile_nickname before update of name on public.profiles
for each row execute function travel_private.keep_profile_nickname();

create function public.travel_set_nickname(p_user uuid,p_nickname text) returns text
language plpgsql security definer set search_path='' as $$
declare nickname_value text := regexp_replace(p_nickname,'^[[:space:]]+|[[:space:]]+$','','g');
begin
  if nickname_value is null or char_length(nickname_value) not between 1 and 120 then
    raise exception using errcode='PT400',message='별명을 1~120자로 입력해 주세요.';
  end if;

  insert into public.profiles(id,name) values(p_user,nickname_value) on conflict(id) do nothing;
  perform 1 from public.profiles where id=p_user for update;
  insert into travel_private.profile_nicknames(profile_id,nickname) values(p_user,nickname_value)
    on conflict(profile_id) do update set nickname=excluded.nickname;
  update public.profiles set name=nickname_value where id=p_user;
  return nickname_value;
end $$;

revoke all on function public.travel_set_nickname(uuid,text) from public,anon,authenticated;
grant execute on function public.travel_set_nickname(uuid,text) to service_role;
