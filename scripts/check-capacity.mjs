// Execute only against an isolated, disposable local Supabase project.
import {createClient} from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key || !['127.0.0.1','localhost'].includes(new URL(url).hostname)) {
  throw Error('Use local Supabase and configure NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.');
}
const service = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const users = [];
function result({data,error}) {if (error) throw error;return data;}
for (let i=0;i<12;i++) {
  const {user}=result(await service.auth.admin.createUser({email:`capacity-${crypto.randomUUID()}@example.test`,email_confirm:true}));
  users.push(user.id);
}
const id=result(await service.rpc('travel_create',{p_user:users[0],p_name:'방장',p_mode:'demo',p_hash:'test-hash',
  p_room:{title:'동시 참여 테스트',destination:'서울',start:'2026-12-01',end:'2026-12-03',zone:'Asia/Seoul',currency:'KRW'}}));
const invites=[];
for (const p_user of users.slice(1)) {
  const p_token_hash=randomBytes(32).toString('hex');
  result(await service.rpc('travel_invite_issue',{p_room:id,p_user:users[0],p_token_hash}));
  invites.push({p_user,p_token_hash});
}
const responses=await Promise.all(invites.map(invite=>service.rpc('travel_invite_accept',{
  p_room:id,...invite,p_name:'친구',p_hash:'test-hash',p_mode:'demo'
})));
assert.equal(responses.filter(row=>!row.error).length,9);
assert.equal(responses.filter(row=>row.error?.code==='PT409').length,2);
assert.equal(result(await service.from('members').select('user_id').eq('room',id).eq('active',true)).length,10);
console.log('동시 참여 테스트 통과. 테스트 데이터는 supabase db reset으로 정리할 수 있습니다.');
