import {test} from 'node:test';
import assert from 'node:assert/strict';
import {instant,local,day,schedule,reservation,expense,settle} from '../domain.mjs';

const room={start:'2026-12-01',end:'2026-12-03',zone:'Asia/Seoul',currency:'KRW'};
test('date boundaries and time zones',()=>{
  assert.equal(instant('2026-12-01T00:10','Asia/Seoul'),'2026-11-30T15:10:00.000Z');
  assert.equal(local('2026-12-01T23:15Z','Asia/Seoul'),'2026-12-02T08:15');
  assert.throws(()=>day('2026-02-30'));
  assert.throws(()=>instant('2026-12-01T25:00','Asia/Seoul'));
  assert.throws(()=>instant('2026-03-08T02:30','America/New_York'));
  assert.throws(()=>instant('2026-11-01T01:30','America/New_York'));
  assert.equal(schedule({start:'2026-12-01T00:10'},room).date,'2026-12-01');
  assert.equal(schedule({date:'2026-12-02'},room).utc,null);
  assert.throws(()=>schedule({date:'2026-12-04'},room));
});
test('flight local time, trip date and distinct manual deadlines',()=>{
  const flight={title:'항공편',type:'항공',from:'LA',to:'서울',fromZone:'America/Los_Angeles',toZone:'Asia/Seoul',
    start:'2026-12-01T18:30',end:'2026-12-03T00:30',checkin:'2026-12-01T17:30',boarding:'2026-12-01T18:00',
    immigration:'2026-12-03T01:00'};
  const rows=reservation(flight,room);
  const row=key=>rows.find(item=>item.key===key).data;
  assert.equal(row('start').date,'2026-12-02');
  assert.equal(row('end').zone,'Asia/Seoul');
  assert.equal(row('checkin-notice').due,'2026-12-02T00:30:00.000Z');
  assert.match(row('immigration').title,/입국 수속/);
  assert.match(row('boarding').title,/탑승 마감/);
  assert.equal(reservation({...flight,lead:30,boarding:''},room).some(item=>item.key==='boarding'),false);
  assert.equal(reservation({...flight,lead:30},room).find(item=>item.key==='checkin-notice').data.due,'2026-12-02T01:00:00.000Z');
});
test('hotel creates check-in and check-out schedules and reminders',()=>{
  const rows=reservation({title:'숙소',type:'숙소',start:'2026-12-01T15:00',end:'2026-12-03T11:00',lat:'0',lng:'0'},room);
  assert.deepEqual(rows.map(r=>r.kind),['schedule','notice','schedule','notice']);
  assert.equal(rows[0].data.lat,'0');
});
const allowed=new Set(['a','b','c','d']);
test('equal residual, excluded payer, exact currency conversion and custom totals',()=>{
  const row=expense({payer:'a',people:['d','c','b'],amount:'10.01',currency:'USD',rate:'1300.125',split:'equal'},'KRW',allowed);
  assert.deepEqual(row.shares,{b:'334',c:'334',d:'333'});
  assert.equal(row.converted.total,'13014');
  assert.equal(Object.values(row.converted.shares).reduce((sum,x)=>sum+BigInt(x),0n),13014n);
  assert.throws(()=>expense({payer:'a',people:['b'],amount:'10',currency:'KRW',split:'custom',custom:{b:'9'}},'KRW',allowed));
  assert.throws(()=>expense({payer:'a',people:['b'],amount:'0.01',currency:'KRW',split:'equal'},'KRW',allowed));
});
test('suggestions conserve value and existing transfers survive expense changes',()=>{
  const cost=amount=>({kind:'expense',data:expense({payer:'a',people:['b','c'],amount,currency:'KRW',split:'equal'},'KRW',allowed)});
  const initial=settle([cost('101')]);
  assert.deepEqual(initial.suggestions,[{from:'b',to:'a',minor:'51'},{from:'c',to:'a',minor:'50'}]);
  const completed={kind:'transfer',data:{...initial.suggestions[0],done:true}};
  const pending={kind:'transfer',data:{...initial.suggestions[1],done:false}};
  assert.equal(settle([cost('101'),completed,pending]).people.b.net,'0');
  const changed=settle([cost('111'),completed]);
  assert.equal(changed.people.b.net,'-5');
  assert.equal(Object.values(changed.people).reduce((sum,x)=>sum+BigInt(x.net),0n),0n);
});
