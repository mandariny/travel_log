create function public.travel_set_dates(p_room uuid,p_user uuid,p_start date,p_end date,p_previous_start date,p_previous_end date) returns void
language plpgsql security definer set search_path='' as $$
declare
  r public.rooms;
  conflict_title text;
  conflict_date date;
  conflict_count bigint;
begin
  -- Schedule edits and ownership transfers lock the same room row.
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

  select i.data->>'title', (i.data->>'date')::date, count(*) over()
    into conflict_title,conflict_date,conflict_count
    from public.items i
    where i.room=p_room and i.kind='schedule'
      and (i.data->>'date')::date between r.start and r."end"
      and (i.data->>'date')::date not between p_start and p_end
    order by (i.data->>'date')::date,i.id
    limit 1;
  if found then
    raise exception using errcode='PT409',message=format('%s의 ‘%s’ 일정%s이 새 여행 기간을 벗어납니다. 일정을 옮기거나 여행 기간을 조정해 주세요.',
      to_char(conflict_date,'YYYY-MM-DD'),conflict_title,
      case when conflict_count>1 then format(' 외 %s개',conflict_count-1) else '' end);
  end if;

  update public.rooms set start=p_start,"end"=p_end,revision=revision+1 where id=p_room;
end $$;

revoke all on function public.travel_set_dates(uuid,uuid,date,date,date,date) from public,anon,authenticated;
grant execute on function public.travel_set_dates(uuid,uuid,date,date,date,date) to service_role;
