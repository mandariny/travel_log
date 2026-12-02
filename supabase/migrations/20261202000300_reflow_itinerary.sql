create function travel_private.shift_itinerary_time(p_time text,p_days int,p_zone text) returns jsonb
language plpgsql stable set search_path='' as $$
declare
  wall_time timestamp;
  utc_time timestamptz;
  matches int;
begin
  if coalesce(p_time,'')='' then return jsonb_build_object('local',p_time,'utc',null); end if;
  wall_time := p_time::timestamp + make_interval(days=>p_days);
  if p_zone ~ '^[+-][0-9]{2}:[0-9]{2}$' then
    utc_time := timezone(p_zone::interval,wall_time);
  else
    -- Sample offsets on either side so gaps and repeated wall times are rejected.
    select count(distinct candidate),min(candidate) into matches,utc_time
    from (
      select (wall_time - (probe - ((probe at time zone p_zone) at time zone 'UTC'))) at time zone 'UTC' as candidate
      from unnest(array[wall_time-interval '36 hours',wall_time,wall_time+interval '36 hours']) as probes(probe)
    ) candidates where (candidate at time zone p_zone)=wall_time;
    if matches<>1 then return null; end if;
  end if;
  return jsonb_build_object('local',to_char(wall_time,'YYYY-MM-DD"T"HH24:MI'),
    'utc',to_char(utc_time at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
end $$;

create or replace function public.travel_set_dates(p_room uuid,p_user uuid,p_start date,p_end date,p_previous_start date,p_previous_end date) returns void
language plpgsql security definer set search_path='' as $$
declare
  r public.rooms;
  entry record;
  delta int;
  new_date date;
  new_data jsonb;
  shifted_start jsonb;
  shifted_end jsonb;
begin
  select * into r from public.rooms where id=p_room for update;
  if not found or r.owner is distinct from p_user or not exists(
    select 1 from public.members where room=p_room and user_id=p_user and active
  ) then
    raise exception using errcode='PT403',message='방장만 여행 기간을 변경할 수 있습니다.';
  end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
    or p_end<p_start or p_end-p_start>365 then
    raise exception using errcode='PT400',message='종료일은 시작일 이후여야 하며, 여행 기간은 최대 366일입니다.';
  end if;
  if (r.start,r."end")=(p_start,p_end) then return; end if;
  if (r.start,r."end") is distinct from (p_previous_start,p_previous_end) then
    raise exception using errcode='PT409',message='여행 기간이 변경되었습니다. 설정을 다시 열어 확인해 주세요.';
  end if;

  delta := p_start-r.start;
  for entry in select id,data,(data->>'date')::date as old_date from public.items
    where room=p_room and kind='schedule' and parent is null and data->>'planned' is distinct from 'true'
      and (data->>'date')::date between r.start and r."end"
  loop
    new_date := entry.old_date+delta;
    if new_date>p_end then
      new_data := entry.data || jsonb_build_object('planned',true,'plannedDay',entry.old_date-r.start+1);
    elsif delta=0 then
      continue;
    else
      shifted_start := travel_private.shift_itinerary_time(entry.data->>'start',delta,r.zone);
      shifted_end := travel_private.shift_itinerary_time(entry.data->>'end',delta,r.zone);
      if shifted_start is null or shifted_end is null or
        (shifted_end->>'utc')::timestamptz<(shifted_start->>'utc')::timestamptz then
        raise exception using errcode='PT409',message=format('‘%s’ 일정을 새 날짜에 같은 현지 시각으로 옮길 수 없습니다. 일정 시각을 조정해 주세요.',entry.data->>'title');
      end if;
      new_data := entry.data || jsonb_build_object('date',to_char(new_date,'YYYY-MM-DD'),
        'start',shifted_start->'local','end',shifted_end->'local','utc',shifted_start->'utc','endUtc',shifted_end->'utc');
    end if;
    update public.items set data=new_data,version=version+1,updated=now() where room=p_room and id=entry.id;
  end loop;

  update public.rooms set start=p_start,"end"=p_end,revision=revision+1 where id=p_room;
end $$;
