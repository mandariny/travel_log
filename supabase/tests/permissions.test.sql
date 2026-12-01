begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

insert into auth.users(id) select ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,11) i;
select travel_create('10000000-0000-4000-8000-000000000001','방장','demo','v1',
  '{"title":"여행","destination":"서울","start":"2026-12-01","end":"2026-12-03","zone":"Asia/Seoul","currency":"KRW"}') room_id \gset
select travel_join(:'room_id','10000000-0000-4000-8000-000000000002','친구','v1','demo') joined \gset

select lives_ok(format('select travel_change(%L,%L,2,%L)',:'room_id','10000000-0000-4000-8000-000000000002',
 '{"action":"item","id":"personal-item","kind":"personal","version":0,"data":{"title":"개인","count":1}}'),'create personal item');

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select is((select count(*) from rooms),1::bigint,'owner can read the room');
select is((select count(*) from items),0::bigint,'owner cannot read another member personal item');
select ok(not has_function_privilege(current_user,'public.travel_change(uuid,uuid,bigint,jsonb)','EXECUTE'),'authenticated cannot bypass API mutations');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select is((select count(*) from items),1::bigint,'creator can read personal item');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
select is((select count(*) from rooms),0::bigint,'outsider cannot read room');
select is((select count(*) from items),0::bigint,'outsider cannot read items');
reset role;

select throws_ok(format('select travel_change(%L,%L,2,%L)',:'room_id','10000000-0000-4000-8000-000000000001',
 '{"action":"item","id":"personal-item","version":1,"remove":true}'),'PT403','개인 준비물에 접근할 수 없습니다.','owner cannot delete another member personal item');

select lives_ok(format('select travel_change(%L,%L,2,%L)',:'room_id','10000000-0000-4000-8000-000000000002',
 '{"action":"item","id":"booking-item","version":0,"kind":"booking","data":{"title":"예약"},"children":[{"kind":"notice","key":"notice","data":{"due":"2026-01-01T00:00:00.000Z"}},{"kind":"schedule","key":"start","data":{"title":"출발"}}]}'),
 'save parent and children together');
select lives_ok(format('select travel_change(%L,%L,3,%L)',:'room_id','10000000-0000-4000-8000-000000000002',
 '{"action":"item","id":"booking-item","version":1,"kind":"booking","data":{"title":"변경"},"children":[{"kind":"schedule","key":"start","data":{"title":"변경"}}]}'),
 'update existing child and remove canceled notice');
select is((select count(*) from items where parent='booking-item' and version=2),1::bigint,'remaining child updated in place');
select throws_ok(format('select travel_change(%L,%L,4,%L)',:'room_id','10000000-0000-4000-8000-000000000002',
 '{"action":"item","id":"booking-item","version":1,"remove":true}'),'PT409','다른 변경이 먼저 저장되었습니다. 목록에서 다시 열어 주세요.','stale client cannot delete');
select travel_change(:'room_id','10000000-0000-4000-8000-000000000002',4,'{"action":"item","id":"booking-item","version":2,"remove":true}');
select is((select count(*) from items where parent='booking-item'),0::bigint,'reservation deletion cascades');

select count(travel_join(:'room_id',('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'친구','v1','demo'))
from generate_series(3,10) i;
select throws_ok(format('select travel_join(%L,%L,%L,%L,%L)',:'room_id','10000000-0000-4000-8000-000000000011',
 '추가 멤버','v1','demo'),'PT409','여행방 정원이 찼습니다.','11th active member rejected');
select is(travel_join(:'room_id','10000000-0000-4000-8000-000000000002','친구','v1','demo'),:'room_id'::uuid,'active rejoin is idempotent');
select * from finish();
rollback;
