create table travel_private.place_search_cache (
  key text primary key,
  results jsonb not null,
  expires_at timestamptz not null
);
create index place_search_cache_expiry on travel_private.place_search_cache(expires_at);

create table travel_private.place_search_gate (
  singleton boolean primary key check (singleton),
  lease uuid,
  blocked_until timestamptz not null
);
insert into travel_private.place_search_gate values(true,null,'-infinity');
revoke all on travel_private.place_search_cache,travel_private.place_search_gate from public,anon,authenticated;

create function public.travel_place_search_claim(p_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cached jsonb; ticket uuid := gen_random_uuid();
begin
  select results into cached from travel_private.place_search_cache where key=p_key and expires_at>clock_timestamp();
  if found then return jsonb_build_object('results',cached); end if;

  update travel_private.place_search_gate set lease=ticket,blocked_until=clock_timestamp()+interval '20 seconds'
    where singleton and blocked_until<=clock_timestamp();
  if not found then return null; end if;

  -- A previous worker may have cached this query just before releasing the gate.
  select results into cached from travel_private.place_search_cache where key=p_key and expires_at>clock_timestamp();
  if found then
    update travel_private.place_search_gate set lease=null,blocked_until=clock_timestamp() where singleton;
    return jsonb_build_object('results',cached);
  end if;

  delete from travel_private.place_search_cache where expires_at<=clock_timestamp();
  return jsonb_build_object('lease',ticket);
end $$;

create function public.travel_place_search_finish(p_key text,p_lease uuid,p_results jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
  update travel_private.place_search_gate set lease=null,blocked_until=clock_timestamp()+interval '1 second'
    where singleton and lease=p_lease;
  if found and p_results is not null then
    insert into travel_private.place_search_cache values(p_key,p_results,clock_timestamp()+interval '7 days')
    on conflict(key) do update set results=excluded.results,expires_at=excluded.expires_at;
  end if;
end $$;

revoke all on function public.travel_place_search_claim(text),public.travel_place_search_finish(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.travel_place_search_claim(text),public.travel_place_search_finish(text,uuid,jsonb) to service_role;
