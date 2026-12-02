import {drawMap,hasCoords,mapsLink} from './maps.js';
import {dialogs} from './forms.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const status = document.querySelector('#status');
const query = new URLSearchParams(location.search);
const requestedRoom = query.get('room');
const state = {rooms:[],config:{name:'여행방'},invite:query.get('invite') || '',tab:'schedule',date:'',filter:'all'};
const names = {schedule:'일정',map:'지도',money:'정산',packing:'준비물'};
const paths = {
  schedule:'M4 7h16v14H4z M8 3v6m8-6v6M4 11h16 M8 15h3m2 0h3',
  map:'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z M12 7a3 3 0 1 0 .01 0',
  money:'M3 6h18v13H3z m0 4h18 M7 15h4m4 0h2',
  packing:'M9 5H5v16h14V5h-4 M9 3h6v4H9z m0 11 2 2 4-5',
  bell:'M5 17h14l-2-3V9a5 5 0 1 0-10 0v5z m5 3h4',
  photo:'M3 5h18v14H3z m3 11 4-4 3 3 2-2 3 3 M16 8h1',
  gear:'M12 8a4 4 0 1 0 .01 0 M10 3h4l1 3 3 1 3 3v4l-3 1-1 3-3 3h-4l-1-3-3-1-3-3v-4l3-1 1-3z',
  plus:'M12 5v14M5 12h14',
  plane:'m3 11 18-8-7 18-3-8-8-2z m8 2L21 3'
};
export const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = key => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[key]+'"/></svg>';
const action = (label,method,arg='',style='')=>'<button type="button" class="btn '+style+'" data-action="'+method+'" data-arg="'+esc(arg)+'">'+label+'</button>';
const empty = (title,message)=>'<div class="empty"><h3>'+title+'</h3><p>'+message+'</p></div>';
function toast(message) {
  clearTimeout(toast.timer);
  status.textContent=message;
  toast.timer=setTimeout(()=>{status.textContent='';},4300);
}
async function api(path,body) {
  const response = await fetch(path,{cache:'no-store',...(body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {})});
  const result = await response.json();
  if (!response.ok) throw Object.assign(Error(result.error || '요청에 실패했습니다.'),{status:response.status});
  return result;
}
const roomPath = () => '/api/rooms/'+state.id;
async function save(body,message='저장했습니다.') {
  if (!navigator.onLine) throw Error('오프라인 상태입니다. 연결 후 다시 시도해 주세요.');
  await api(roomPath(),body);
  toast(message);
  await refresh(true);
}
async function saveNickname(nickname) {
  const user=state.user;
  const {name}=await api('/api/profile',{nickname});
  if (state.user?.id!==user.id) return;
  state.user.name=name;
  toast('별명을 변경했습니다.');
  if (state.id) await refresh(true);
}
function dateIn(instant,zone) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(instant));
}
const short = value => value ? value.slice(5).replace('-','.') : '';
const clock = data => data.utc ? new Intl.DateTimeFormat('ko-KR',{timeZone:data.zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(data.utc)) : '시간 미정';
const showStamp = (time,zone) => new Intl.DateTimeFormat('ko-KR',{timeZone:zone,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(time));
const dates = room => {
  const result = [];
  for (let date=Date.parse(room.start);date<=Date.parse(room.end);date+=86400000) result.push(new Date(date).toISOString().slice(0,10));
  return result;
};
function money(units,code=state.data?.room.currency) {
  const digits = new Intl.NumberFormat('ko',{style:'currency',currency:code}).resolvedOptions().maximumFractionDigits;
  const raw = BigInt(units);
  const absolute = (raw<0n ? -raw : raw).toString().padStart(digits+1,'0');
  const whole = digits ? absolute.slice(0,-digits) : absolute;
  return (raw<0n ? '−' : '')+BigInt(whole).toLocaleString('ko')+(digits ? '.'+absolute.slice(-digits) : '')+' '+code;
}
const person = id => state.data?.members.find(member=>member.id===id)?.name || '여행자';
const items = kind => state.data.items.filter(item=>item.kind===kind);
const scheduleRows = () => items('schedule').sort((a,b)=>(a.data.utc || '~').localeCompare(b.data.utc || '~') || a.data.title.localeCompare(b.data.title));
const isPlanned = ({data},room) => data.planned===true || data.date<room.start || data.date>room.end;
function dayTabs(room,plannedCount=0) {
  const planned=state.tab==='schedule' && state.planned;
  return '<div class="tabs" aria-label="여행 날짜">'+dates(room).map((date,index)=>'<button class="day" data-action="date" data-arg="'+date+'" aria-pressed="'+(!planned && date===state.date)+'"><span>Day '+(index+1)+'</span><small>'+short(date)+'</small></button>').join('')+
    (plannedCount || planned?'<button class="day" data-action="planned" aria-pressed="'+Boolean(planned)+'"><span>예정</span><small>'+plannedCount+'개</small></button>':'')+'</div>';
}
function scheduleTime(data) {
  return clock(data)+(data.endUtc ? '–'+clock({...data,utc:data.endUtc}) : '');
}
function scheduleDetails(item) {
  const data=item.data;
  const location=[data.place,data.address].filter(Boolean).map(esc).join(' · ');
  const timeZone=data.utc ? ' · '+esc(data.zone) : '';
  return '<div class="stack schedule-detail"><p class="muted">'+esc(short(data.date)+' · '+scheduleTime(data))+timeZone+'</p>'+
    (location?'<p class="muted">'+location+'</p>':'')+(data.memo?'<p>'+esc(data.memo)+'</p>':'')+
    (data.cost?'<p class="muted">예상 비용 '+esc(data.cost)+' · 정산 별도</p>':'')+
    (data.place || data.address || data.placeId || hasCoords(data)?'<a href="'+esc(mapsLink(data))+'" target="_blank" rel="noopener">Google 지도에서 열기</a>':'')+
    (data.url?'<a href="'+esc(data.url)+'" target="_blank" rel="noopener">예약 링크</a>':'')+
    '<small>'+esc(item.authorName)+' · '+showStamp(item.updated,state.data.room.zone)+' 수정'+(item.parent?' · 예약 연결':'')+'</small></div>';
}
function scheduleCard(item,planned=false) {
  const {data}=item;
  const actual=data.utc && dateIn(data.utc,data.zone);
  return '<article class="event"><div class="event-time">'+esc(scheduleTime(data))+(actual && actual!==data.date?'<small>'+short(actual)+'</small>':'')+
    (data.utc && data.zone!==state.data.room.zone?'<small class="break">'+esc(data.zone)+'</small>':'')+'</div><div class="panel event-info"><div class="spread">'+
    '<span class="badge">'+esc(data.type)+'</span><div class="actions">'+
    (planned && !item.parent?action('날짜 배치','assignSchedule',item.id):'')+
    action(planned && item.parent?'예약 편집':'편집','edit',item.parent || item.id)+'</div></div>'+
    (planned?'<p class="muted">'+(data.plannedDay?'이전 Day '+esc(data.plannedDay)+' · ':'')+esc(data.date)+'</p>':'')+
    '<details class="schedule-expansion" data-schedule-id="'+esc(item.id)+'"><summary>'+esc(data.title)+'</summary>'+scheduleDetails(item)+'</details></div></article>';
}
function scheduleScreen(room) {
  const rows=scheduleRows();
  const planned=rows.filter(item=>isPlanned(item,room));
  const all=rows.filter(item=>!isPlanned(item,room));
  const header='<div class="spread"><h2>여행 일정</h2><div class="actions">'+action('예약 관리','bookings')+
    (state.planned?'':action(icon('plus')+' 일정 추가','new','schedule','primary'))+'</div></div>';
  const tabs=dayTabs(room,planned.length);
  if (state.planned) return '<section class="section">'+header+tabs+
    (planned.length?'<div class="stack">'+planned.map(item=>scheduleCard(item,true)).join('')+'</div>':
      empty('예정 일정이 없어요','여행 기간에서 제외된 일정이 여기에 표시됩니다.'))+'</section>';
  const selected=all.filter(item=>item.data.date===state.date);
  const timed=selected.filter(item=>item.data.utc);
  const untimed=selected.filter(item=>!item.data.utc);
  const edge=timed.some((item,i)=>timed.slice(0,i).some(other=>other.data.utc===item.data.utc || other.data.endUtc>item.data.utc));
  const time=new Date().toISOString();
  const current=all.find(({data})=>data.utc && data.utc<=time && data.endUtc>time);
  const upcoming=current || all.find(({data})=>data.utc>=time);
  return '<section class="section">'+header+tabs+(upcoming?'<div class="panel highlight"><small>'+(current?'진행 중':'다음 일정')+'</small><h3>'+esc(upcoming.data.title)+'</h3><small>'+short(upcoming.data.date)+' · '+esc(clock(upcoming.data))+'</small></div>':'')+
    (edge?'<p class="banner">시간이 겹치는 일정이 있습니다.</p>':'')+
    (selected.length?'<div class="stack">'+timed.map(item=>scheduleCard(item)).join('')+'</div>':empty('등록된 일정이 없어요','이 날짜에 방문하거나 챙길 일을 추가해 보세요.'))+
    (untimed.length?'<h3>시간 미정</h3><div class="stack">'+untimed.map(item=>scheduleCard(item)).join('')+'</div>':'')+'</section>';
}
const mapEntries = () => scheduleRows().filter(({data})=>data.planned!==true && data.date===state.date && hasCoords(data));
function mapScreen(room) {
  return '<section class="section"><h2>장소 지도</h2>'+dayTabs(room)+
    '<div class="map route-map" id="map" role="region" aria-label="일정 장소 지도">'+(mapEntries().length?'지도를 불러오는 중…':'이 날짜에 좌표가 저장된 일정이 없어요.')+'</div>'+
    '<p class="muted" id="map-status" role="status"></p></section>';
}
function moneyScreen(room) {
  const summary=state.data.summary;
  function rows(kind) {
    return items(kind).sort((a,b)=>b.data.date.localeCompare(a.data.date)).map(item=>{
      const d=item.data;
      if (kind==='transfer') return '<article class="panel spread"><div><h3>'+esc(person(d.from))+' → '+esc(person(d.to))+'</h3><p class="muted">'+esc(d.date)+' · '+money(d.minor)+' · '+(d.done?'완료':'예정')+'</p>'+(d.memo?'<p>'+esc(d.memo)+'</p>':'')+'</div>'+action('편집','edit',item.id)+'</article>';
      return '<article class="panel stack"><div class="spread"><h3>'+esc(d.title)+'</h3>'+action('편집','edit',item.id)+'</div><p class="muted">'+esc(d.date)+' · '+esc(d.category)+' · '+esc(person(d.payer))+' 결제</p><p class="number">'+
        money(d.original,d.currency)+(d.currency!==room.currency?' = '+money(d.converted.total)+' · 환율 '+esc(d.rate):'')+
        '</p>'+(d.memo?'<p>'+esc(d.memo)+'</p>':'')+'<details class="details"><summary>분담 내역</summary>'+
        Object.entries(d.shares).map(([id,amount])=>'<p>'+esc(person(id))+' · '+money(amount,d.currency)+(d.currency!==room.currency?' · '+money(d.converted.shares[id]):'')+'</p>').join('')+
        (d.split==='equal' && BigInt(d.original)%BigInt(d.people.length)?'<small>남은 최소 단위는 고정 멤버 ID 순으로 1씩 배분했습니다.</small>':'')+'</details></article>';
    }).join('');
  }
  return '<section class="section"><div class="spread"><h2>여행 정산</h2>'+action(icon('plus')+' 지출 추가','new','expense','primary')+'</div>'+
    '<div class="panel stack"><div class="spread"><h3>멤버별 잔액</h3><small>'+esc(room.currency)+'</small></div>'+
    state.data.members.map(member=>{const p=summary.people[member.id];return '<div class="setting"><div class="spread"><strong>'+esc(member.name)+(member.active?'':' · 이전 멤버')+'</strong><span class="'+(BigInt(p.net)<0n?'negative':'positive')+'">'+(BigInt(p.net)<0n?'보낼 ':BigInt(p.net)>0n?'받을 ':'')+money(p.net.replace(/^-/ ,''))+'</span></div><small>결제 '+money(p.paid)+' · 부담 '+money(p.owed)+'</small></div>';}).join('')+
    '</div><h3>송금 제안</h3>'+(summary.suggestions.length?summary.suggestions.map((row,i)=>'<div class="panel spread"><span>'+esc(person(row.from))+' → '+esc(person(row.to))+' · '+money(row.minor)+'</span>'+action('기록','suggest',i)+'</div>').join(''):empty('송금할 잔액이 없어요','지출과 완료된 송금 기록을 기준으로 계산합니다.'))+
    '<h3>지출 내역</h3>'+(rows('expense') || empty('지출 기록이 없어요','공동 비용을 추가하고 분담 대상을 선택하세요.'))+
    '<div class="spread"><h3>송금 기록</h3>'+action('송금 기록 추가','new','transfer')+'</div>'+(rows('transfer')||empty('송금 기록이 없어요','실제 송금 후 기록하고 완료로 표시하세요.'))+'</section>';
}
function packingScreen() {
  function group(kind,title) {
    const all=items(kind);
    const done=all.filter(item=>item.data.done).length;
    const selected=all.filter(item=>state.filter==='all' || item.data.done===(state.filter==='done'));
    return '<div class="stack"><div class="spread"><h3>'+title+' <small>'+done+' / '+all.length+'</small></h3>'+action('추가','new',kind)+'</div>'+
      (selected.length?selected.map(item=>'<article class="panel pack '+(item.data.done?'done':'')+'"><label class="check"><input type="checkbox" data-toggle="'+item.id+'" aria-label="'+esc(item.data.title)+' 완료" '+(item.data.done?'checked':'')+'></label>'+
      '<div><h3>'+esc(item.data.title)+'</h3><small>수량 '+item.data.count+(kind==='packing'?' · '+esc(item.data.assignee?person(item.data.assignee):'담당 미지정'):'')+'</small>'+(item.data.memo?'<p>'+esc(item.data.memo)+'</p>':'')+'</div>'+
      action('편집','edit',item.id)+'</article>').join(''):empty('표시할 항목이 없어요','준비물을 추가하거나 다른 필터를 선택하세요.'))+'</div>';
  }
  return '<section class="section"><h2>준비물</h2><div class="actions">'+[['all','전체'],['todo','미완료'],['done','완료']].map(([id,label])=>'<button class="chip" data-action="filter" data-arg="'+id+'" aria-pressed="'+(state.filter===id)+'">'+label+'</button>').join('')+'</div>'+group('personal','개인 준비물')+group('packing','공용 준비물')+'</section>';
}
function entry() {
  const link='/auth/google'+(state.invite?'?invite='+encodeURIComponent(state.invite):'');
  if (!state.user) return '<div class="entry"><section class="panel stack"><h2>로그인</h2><p class="muted">로그인하여 내 여행방을 확인하세요.</p>'+
    (state.config.oauth?'<a class="btn primary" href="'+esc(link)+'">Google 계정으로 로그인</a>':'<p class="banner">Google 로그인 연결이 필요합니다.</p>')+
    (query.has('authError')?'<p class="banner error">Google 로그인에 실패했습니다. 다시 시도해 주세요.</p>':'')+'</section>'+
    (state.config.demo?'<section class="panel stack"><h2>로컬 데모</h2><p class="muted">별도 데모 계정으로 초대와 공동 편집을 체험할 수 있습니다.</p>'+action('데모 계정 만들기','demo')+'</section>':'')+'</div>';
  return '<section class="section"><div class="spread"><h2>내 여행방</h2>'+action(icon('plus')+' 방 만들기','create','','primary')+'</div>'+
    (state.invite?'<div class="panel spread"><p>받은 초대가 있습니다.</p>'+action('초대받은 방 참여','join')+'</div>':'')+
    (state.rooms.length?state.rooms.map(room=>'<article class="panel spread"><div><h3>'+esc(room.title)+'</h3><p class="muted">'+esc(room.destination)+' · '+short(room.start)+'–'+short(room.end)+'</p></div>'+action('열기','room',room.id)+'</article>').join(''):
    empty('참여 중인 여행방이 없어요','새 여행방을 만들거나 방장에게 받은 초대 링크를 열어 주세요.'))+'</section>';
}
let removeMap;
function render() {
  removeMap?.();
  removeMap=undefined;
  const openSchedules=new Set([...app.querySelectorAll('.schedule-expansion[open]')].map(node=>node.dataset.scheduleId));
  const scroller=app.querySelector('.tabs');
  const oldScroll=scroller?.scrollLeft;
  const room=state.data?.room;
  const brand='<span class="brand"><span class="mark">'+icon('plane')+'</span>'+esc(state.config.name)+'</span>';
  app.innerHTML='<header class="top"><div class="top-inner">'+brand+'<div class="top-actions">'+(room?
    action('방 전환','rooms')+
      '<button class="btn icon-only" data-action="photos" aria-label="여행 사진">'+icon('photo')+'</button>'+
      '<button class="btn icon-only" data-action="notices" aria-label="알림">'+icon('bell')+(state.data.notices.some(n=>!n.read)?'<span class="unread"></span>':'')+'</button>'+
      '<button class="btn icon-only" data-action="settings" aria-label="멤버 및 설정">'+icon('gear')+'</button>':
    state.user?action('내 프로필','profile')+action('로그아웃','logout'):'')+'</div></div></header><main class="shell">'+
    '<section class="hero"><small>'+(room?icon('map')+' '+esc(room.destination):'')+'</small><h1>'+esc(room?.title || state.config.name)+'</h1><p>'+
    (room?esc(room.start+' – '+room.end+' · '+room.zone):'친구들과 여행 일정부터 준비물까지 한곳에서 관리하세요.')+'</p></section>'+
    (state.user?.mode==='demo'?'<p class="banner">로컬 데모 · 실제 Google 계정 및 운영 데이터와 분리됩니다.</p>':'')+
    (state.warning?'<p class="banner error" role="alert">'+esc(state.warning)+' '+action('다시 연결','retry')+'</p>':'')+
    (state.loading?'<p class="boot" role="status">여행방을 불러오는 중…</p>':room?
      ({schedule:scheduleScreen,map:mapScreen,money:moneyScreen,packing:packingScreen}[state.tab](room)):entry())+'</main>'+
    (room?'<nav class="nav" aria-label="주요 메뉴"><div class="nav-inner">'+Object.entries(names).map(([key,label])=>'<button data-action="tab" data-arg="'+key+'" '+(state.tab===key?'aria-current="page"':'')+'>'+icon(key)+label+'</button>').join('')+'</div></nav>':'');
  const newTabs=app.querySelector('.tabs');
  for (const node of app.querySelectorAll('.schedule-expansion')) node.open=openSchedules.has(node.dataset.scheduleId);
  if (newTabs) {
    if (oldScroll != null) newTabs.scrollLeft=oldScroll;
    else newTabs.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  const map=app.querySelector('#map');
  if (map) {
    const entries=mapEntries();
    if (entries.length) drawMap(map,entries,item=>'<h3>'+esc(item.data.title)+'</h3>'+scheduleDetails(item),app.querySelector('#map-status'))
      .then(dispose=>{if (map.isConnected) removeMap=dispose;else dispose?.();});
  }
}
let request = 0;
let unsubscribeRoom;
function disconnect() { unsubscribeRoom?.(); unsubscribeRoom=undefined; }
async function refresh(force=false) {
  const id=state.id;
  if (!id) return;
  const version=++request;
  try {
    const data=await api(roomPath());
    if (version!==request || id!==state.id) return;
    const changed=JSON.stringify(data)!==JSON.stringify(state.data);
    const previous=state.data?.room;
    const failed=state.warning;
    const loading=state.loading;
    state.warning='';state.loading=false;state.data=data;
    const self=data.members.find(member=>member.id===state.user?.id);
    if (self) state.user.name=self.name;
    if (state.date && previous && (previous.start!==data.room.start || previous.end!==data.room.end)) {
      const position=Date.parse(state.date)-Date.parse(previous.start);
      state.date=new Date(Math.min(Date.parse(data.room.start)+position,Date.parse(data.room.end))).toISOString().slice(0,10);
    }
    if (!state.date || state.date<data.room.start || state.date>data.room.end) {
      const today=dateIn(Date.now(),data.room.zone);
      state.date=today>=data.room.start && today<=data.room.end?today:data.room.start;
    }
    const minute=Math.floor(Date.now()/60000);
    const clockChanged=state.tab==='schedule' && state.minute!==minute;
    state.minute=minute;
    if (force || changed || failed || loading || clockChanged) render();
  } catch (error) {
    if (version!==request || id!==state.id) return;
    const msg=error.status ? error.message : '연결이 끊겼습니다. 연결되면 자동으로 갱신합니다.';
    const changed=state.warning!==msg || state.loading;
    state.warning=msg;state.loading=false;
    if ([401,403].includes(error.status)) {
      disconnect();state.data=null;state.id=null;dialog.close();
      if (error.status===401) {state.user=null;state.rooms=[];render();}
      else await list();
    }
    else if (changed) render();
  }
}
async function list() {
  if (state.user) state.rooms=await api('/api/rooms');
  render();
}
async function openRoom(id) {
  disconnect();
  state.id=id;state.data=null;state.tab='schedule';state.date='';state.planned=false;state.warning='';state.loading=true;
  if (dialog.open) dialog.close();
  render();await refresh(true);
  if (state.id===id) unsubscribeRoom=window.travelSubscribe?.(id,()=>void refresh());
}
async function start() {
  try {
    const {user,config}=await api('/api/session');
    state.user=user;state.config=config;state.warning='';document.title=config.name;
    await list();
    if (user && requestedRoom && state.rooms.some(room=>room.id===requestedRoom)) {
      await openRoom(requestedRoom);
      if (query.has('notices') && state.data) forms.notices();
    } else if (user && state.invite) forms.join();
  } catch {state.warning='서버에 연결할 수 없습니다.';render();}
}
const forms=dialogs({state,dialog,api,save,saveNickname,list,openRoom,start,toast,person,items,showStamp,money});
const actions={
  tab:key=>{state.tab=key;render();},
  date:date=>{state.date=date;state.planned=false;render();app.querySelector('[data-action=date][aria-pressed=true]')?.focus({preventScroll:true});},
  planned:()=>{state.planned=true;render();app.querySelector('[data-action=planned]')?.focus({preventScroll:true});},
  filter:key=>{state.filter=key;render();},
  room:openRoom,
  rooms:async()=>{disconnect();state.id=null;state.data=null;await list();},
  retry:()=>state.id?refresh(true):start(),
  logout:async()=>{await forms.unsubscribe().catch(()=>{});await api('/api/logout',{});disconnect();state.id=null;state.data=null;state.rooms=[];await start();},
  ...forms
};
app.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');
  if (!button) return;
  Promise.resolve().then(()=>actions[button.dataset.action]?.(button.dataset.arg)).catch(error=>toast(error.message));
});
app.addEventListener('change',async event=>{
  const id=event.target.dataset.toggle;
  if (!id) return;
  const item=state.data.items.find(row=>row.id===id);
  try {await save({action:'item',id,kind:item.kind,version:item.version,data:{...item.data,done:event.target.checked}});}
  catch (error) {event.target.checked=Boolean(item.data.done);toast(error.message);await refresh();}
});
window.addEventListener('offline',()=>{state.warning='오프라인 상태입니다. 변경사항을 저장할 수 없습니다.';render();});
window.addEventListener('online',()=>state.id?refresh(true):start());
setInterval(()=>{if (!document.hidden) void refresh();},10000);
document.addEventListener('visibilitychange',()=>{if (!document.hidden) void refresh();});
start();
