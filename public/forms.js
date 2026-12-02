import {esc} from './app.js';
import {parseCoordinates,pickCoordinates} from './maps.js';

const field = (key,label,value='',type='text',attr='')=>'<label class="field">'+label+'<input name="'+key+'" type="'+type+'" value="'+esc(value)+'" '+attr+'></label>';
const textarea = (key,label,value)=>'<label class="field">'+label+'<textarea name="'+key+'" rows="2">'+esc(value)+'</textarea></label>';
const select = (key,label,choices,value,attr='')=>'<label class="field">'+label+'<select name="'+key+'" '+attr+'>'+
  choices.map(choice=>{const [id,name]=Array.isArray(choice)?choice:[choice,choice];
    return '<option value="'+esc(id)+'" '+(id===value?'selected':'')+'>'+esc(name)+'</option>';}).join('')+'</select></label>';
const toggle = (key,label,checked=false)=>'<label class="row"><input name="'+key+'" type="checkbox" '+(checked?'checked':'')+'> '+label+'</label>';
const grid = (...children)=>'<div class="grid2">'+children.join('')+'</div>';
const button = (label,key,style='')=>'<button class="btn '+style+'" type="button" data-dialog="'+key+'">'+label+'</button>';
const formError = form => form.querySelector('.form-error');
const val = form => Object.fromEntries(new FormData(form));
const scheduleStart = ({date,startTime}) => date && startTime ? date+'T'+startTime : '';
const types = ['관광','식사','숙소','교통','기타'];
const dateField = (key,label,value,required=true)=>field(key,label,value,'date',required?'required':'');
const at = (key,label,value,required=false)=>field(key,label,value,'datetime-local',required?'required':'');
const amount = (key,label,value,required=true)=>field(key,label,value,'text',(required?'required ':'')+'inputmode="decimal"');
const note = data=>textarea('memo','메모',data.memo);
const link = data=>field('url','예약 링크',data.url,'url');
const zoneField=(key,label,value)=>field(key,label,value,'text','placeholder="Asia/Seoul" required');
function searchableSelect(key,label,choices,initial) {
  const id='room-'+key;
  return '<div class="search-select" data-search-select="'+key+'"><label class="field" for="'+id+'">'+label+
    '<input id="'+id+'" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="'+id+'-options"'+
    ' autocomplete="off" spellcheck="false" value="'+esc(choices.find(([code])=>code===initial)[1])+'"></label>'+
    '<input type="hidden" name="'+key+'" value="'+initial+'">'+
    '<ul id="'+id+'-options" class="search-options" role="listbox" aria-label="'+label+' 후보" hidden></ul>'+
    '<p class="muted" role="status" hidden>검색 결과가 없어요.</p></div>';
}
function bindSearchableSelect(form,key,choices) {
  const field=form.querySelector('[data-search-select='+key+']');
  const input=field.querySelector('[role=combobox]');
  const list=field.querySelector('[role=listbox]');
  const empty=field.querySelector('[role=status]');
  const value=form.elements[key];
  const normalize=text=>text.normalize('NFC').toLowerCase();
  let selected=choices.find(([code])=>code===value.value);
  let matches=[];
  let active=-1;

  function highlight(index,scroll=false) {
    list.children[active]?.classList.remove('active');
    active=index;
    const item=list.children[active];
    if (!item) {input.removeAttribute('aria-activedescendant');return;}
    input.setAttribute('aria-activedescendant',item.id);
    item.classList.add('active');
    if (scroll) item.scrollIntoView({block:'nearest'});
  }
  function open(query='') {
    const terms=normalize(query.trim()).split(/\s+/).filter(Boolean);
    matches=choices.filter(([code,label])=>terms.every(term=>normalize(code+' '+label).includes(term)));
    list.innerHTML=matches.map(([code,label],index)=>'<li id="'+list.id+'-'+index+'" role="option" data-option="'+index+
      '" aria-selected="'+(code===value.value)+'">'+esc(label)+'</li>').join('');
    list.hidden=matches.length===0;
    empty.hidden=matches.length>0;
    input.setAttribute('aria-expanded','true');
    list.scrollTop=0;
    const selectedIndex=matches.indexOf(selected);
    highlight(terms.length ? (matches.length?0:-1) : selectedIndex,!terms.length && selectedIndex>=0);
  }
  function close() {
    list.hidden=true;
    empty.hidden=true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    input.value=selected[1];
  }
  function choose(index) {
    if (!matches[index]) return;
    selected=matches[index];
    value.value=selected[0];
    close();
  }
  input.addEventListener('focus',()=>{input.select();open();});
  input.addEventListener('click',()=>{
    if (input.value===selected[1]) input.select();
    if (input.getAttribute('aria-expanded')==='false') open();
  });
  input.addEventListener('input',()=>open(input.value));
  input.addEventListener('blur',close);
  list.addEventListener('mousedown',event=>{if (event.target.closest('[data-option]')) event.preventDefault();});
  list.addEventListener('click',event=>{
    const option=event.target.closest('[data-option]');
    if (option) choose(Number(option.dataset.option));
  });
  input.addEventListener('keydown',event=>{
    if (event.isComposing) return;
    const expanded=input.getAttribute('aria-expanded')==='true';
    if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      event.preventDefault();
      if (!expanded) {open();return;}
      if (matches.length) highlight(Math.max(0,Math.min(matches.length-1,active+(event.key==='ArrowDown'?1:-1))),true);
    } else if (expanded && ['Enter','Escape'].includes(event.key)) {
      event.preventDefault();
      if (event.key==='Enter') choose(active);
      else close();
    }
  });
}
const formatInput = (minor,code) => {
  const digits=new Intl.NumberFormat('ko',{style:'currency',currency:code}).resolvedOptions().maximumFractionDigits;
  const raw=String(minor).padStart(digits+1,'0');
  return digits?raw.slice(0,-digits)+'.'+raw.slice(-digits):raw;
};

export function dialogs({state,dialog,api,save,saveNickname,list,openRoom,start,toast,person,items,showStamp,money}) {
  let disposeLocationMap;
  dialog.addEventListener('close',()=>{
    if (!dialog.open) {disposeLocationMap?.();disposeLocationMap=undefined;}
  });
  function show(title,html,handlers={}) {
    disposeLocationMap?.();
    disposeLocationMap=undefined;
    dialog.innerHTML='<div class="spread"><h2 id="dialog-title">'+title+'</h2>'+button('닫기','close')+'</div>'+html;
    dialog.onclick=async event=>{
      const target=event.target.closest('[data-dialog]');
      if (!target || target.disabled) return;
      if (target.dataset.dialog==='close') return dialog.close();
      target.disabled=true;
      try { await handlers[target.dataset.dialog]?.(target); }
      catch(error) {
        const errorNode=dialog.querySelector('.form-error');
        if (errorNode) errorNode.textContent=error.message;
        else toast(error.message);
      } finally {target.disabled=false;}
    };
    if (!dialog.open) dialog.showModal();
  }
  function form(title,html,commit,{remove,submit='저장',prepare}={}) {
    show(title,'<form class="form">'+html+'<p class="form-error" role="alert"></p><div class="actions"><button type="submit" class="btn primary">'+submit+'</button>'+
      (remove?button('삭제','delete','danger'):'')+'</div></form>',{delete:async()=>{
        if (confirm(remove.message)) {await remove.click();dialog.close();}
      }});
    const element=dialog.querySelector('form');
    element.onsubmit=async event=>{
      event.preventDefault();
      if (element.dataset.saving) return;
      element.dataset.saving='1';formError(element).textContent='';
      event.submitter.disabled=true;
      try {await commit(val(element),element);dialog.close();}
      catch(error) {formError(element).textContent=error.message;}
      finally {delete element.dataset.saving;event.submitter.disabled=false;}
    };
    prepare?.(element);
  }
  function demo() {
    form('로컬 데모 계정',field('name','표시 이름','','text','required maxlength="40"')+
      '<p class="muted">다른 멤버로 참여하려면 시크릿 창이나 별도 브라우저 프로필에서 새 데모 계정을 만드세요.</p>',
      async body=>{await api('/api/demo',body);await start();if(state.invite) setTimeout(join,0);},{submit:'데모 시작'});
  }
  function create() {
    const requestId=crypto.randomUUID();
    const today=new Date().toLocaleDateString('sv-SE');
    const timeZones=['UTC',...Intl.supportedValuesOf('timeZone')].map(id=>[id,id==='Asia/Seoul'?'서울 (Asia/Seoul)':id.replaceAll('_',' ')]);
    const currencyNames=new Intl.DisplayNames(['ko'],{type:'currency'});
    const currencies=Intl.supportedValuesOf('currency').map(code=>[code,code+' · '+currencyNames.of(code)]);
    form('여행방 만들기',field('title','여행명','','text','required maxlength="120"')+field('destination','여행지','','text','required maxlength="120"')+
      grid(dateField('start','시작일',today),dateField('end','종료일',today))+
      searchableSelect('zone','여행지 시간대',timeZones,'Asia/Seoul')+
      searchableSelect('currency','정산 기준 통화',currencies,'KRW')+
      field('password','방 비밀번호','','password','required minlength="6" maxlength="128" autocomplete="new-password"'),
      async body=>{const room=await api('/api/rooms',{...body,requestId,currency:body.currency.toUpperCase()});await openRoom(room.id);toast('여행방을 만들었습니다.');},
      {submit:'방 만들기',prepare:element=>{
        bindSearchableSelect(element,'zone',timeZones);
        bindSearchableSelect(element,'currency',currencies);
      }});
  }
  function join() {
    if (!state.invite) return;
    if (!/^[a-f0-9]{64}$/.test(state.invite)) {
      show('여행방 참여','<p>사용할 수 없는 초대 링크입니다. 방장에게 새 링크를 요청해 주세요.</p>');
      return;
    }
    form('여행방 참여',field('password','방 비밀번호','','password','required autocomplete="off"'),async body=>{
        const room=await api('/api/join',{...body,invite:state.invite});
        state.invite='';history.replaceState(null,'','/');await openRoom(room.id);toast('여행방에 참여했습니다.');
      },{submit:'참여하기'});
  }
  function memberOptions(also=[]) {
    return state.data.members.filter(member=>member.active || also.includes(member.id))
      .map(member=>[member.id,member.name+(member.active?'':' (이전 멤버)')]);
  }
  function assignSchedule(id) {
    const item=items('schedule').find(row=>row.id===id && !row.parent);
    if (!item) return;
    const {room}=state.data;
    const {data}=item;
    form('예정 일정 날짜 배치','<p>'+esc(data.title)+'</p>'+field('date','배치할 날짜',state.date,'date',
      'required min="'+esc(room.start)+'" max="'+esc(room.end)+'"'),input=>{
      const offset=Date.parse(input.date)-Date.parse(data.date);
      const shift=value=>value?new Date(Date.parse(value.slice(0,10))+offset).toISOString().slice(0,10)+value.slice(10):value;
      return save({action:'item',id,kind:'schedule',version:item.version,
        data:{...data,date:input.date,start:shift(data.start),end:shift(data.end)}},'예정 일정을 배치했습니다.');
    },{submit:'날짜 배치'});
  }
  function edit(kind,item=null,suggested=null) {
    const room=state.data.room;
    const data=item?.data || suggested || {};
    const title={schedule:'일정',booking:'예약',expense:'지출',transfer:'송금 기록',personal:'개인 준비물',packing:'공용 준비물'}[kind];
    const id=item?.id || crypto.randomUUID();
    let html=kind==='transfer'?'':field('title','제목',data.title,'text','required maxlength="120"');
    let prepare;
    if (kind==='schedule') {
      html+=grid(select('type','일정 유형',types,data.type),field('date','일정 날짜',data.date || state.date,'date',
        'required min="'+esc(room.start)+'" max="'+esc(room.end)+'"'))+
        grid(field('startTime','시작 시각 · '+esc(room.zone),data.start?.slice(11,16),'time'),at('end','종료 일시 · '+esc(room.zone),data.end))+
        field('place','장소명',data.place)+field('address','주소',data.address)+
        '<fieldset class="stack"><legend>지도 좌표</legend>'+
        field('placeQuery','장소명 또는 주소 검색',data.place || data.address,'search','maxlength="160" autocomplete="off" placeholder="예: 오사카성"')+
        '<p class="muted">공개 장소명이나 주소만 검색해 주세요. 검색은 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 데이터를 사용합니다.</p>'+
        '<div class="actions">'+button('장소 검색','find')+button('지도에서 선택','pick-coords')+'</div>'+
        '<div id="place-results" class="stack" aria-live="polite"></div>'+
        '<div class="map location-picker" hidden role="region" aria-label="좌표를 선택할 지도"></div>'+
        '<p class="muted" data-tile-status role="status" hidden></p>'+
        '<details class="coordinate-entry"><summary>좌표 직접 입력</summary>'+
        field('coordinatePair','위도, 경도 붙여넣기','','text','placeholder="37.5665, 126.9780" autocomplete="off"')+
        grid(field('lat','위도',data.lat,'number','step="any" min="-90" max="90"'),field('lng','경도',data.lng,'number','step="any" min="-180" max="180"'))+
        '<div class="actions">'+button('좌표 적용','apply-coords')+'</div><p class="muted" data-coordinate-status role="status"></p>'+
        '</details><p class="muted" data-selected-coordinates role="status"></p></fieldset>'+
        '<input name="placeId" type="hidden" value="'+esc(data.placeId)+'">'+note(data)+link(data)+field('cost','예상 비용 · 정산 별도',data.cost)+
        '<p id="overlap" class="muted" role="status"></p>';
      prepare=element=>{
        const {lat,lng,placeId,coordinatePair,placeQuery}=element.elements;
        const coordinateStatus=element.querySelector('[data-coordinate-status]');
        const selection=element.querySelector('[data-selected-coordinates]');
        const node=element.querySelector('.location-picker');
        const tileStatus=element.querySelector('[data-tile-status]');
        let picker;
        let opening;
        const showSelection=()=>{selection.textContent=lat.value!=='' && lng.value!==''?'선택한 좌표 · '+lat.value+', '+lng.value:'';};
        const setCoordinates=({lat:latitude,lng:longitude})=>{
          lat.value=String(latitude);lng.value=String(longitude);placeId.value='';coordinatePair.value='';
          showSelection();
          coordinateStatus.textContent='좌표를 입력했습니다. 일정을 저장하면 지도에 표시됩니다.';
        };
        showSelection();
        const showLocation=async()=>{
          if (picker) {picker.show({lat:lat.value,lng:lng.value});return;}
          if (opening) return opening;
          node.hidden=false;
          node.textContent='지도를 불러오는 중…';
          tileStatus.hidden=true;
          opening=(async()=>{
            try {
              picker=await pickCoordinates(node,{lat:lat.value,lng:lng.value},setCoordinates,()=>{
                tileStatus.textContent='배경 지도를 불러오지 못했습니다. 장소 검색 결과나 좌표 직접 입력을 이용해 주세요.';
                tileStatus.hidden=false;
              });
              if (!picker) return;
              if (!dialog.open || !element.isConnected) {picker.remove();return;}
              disposeLocationMap=()=>{picker?.remove();picker=undefined;};
              picker.show({lat:lat.value,lng:lng.value});
            } catch {node.textContent='지도를 불러오지 못했습니다. 좌표를 직접 입력할 수 있습니다.';}
            finally {opening=undefined;}
          })();
          return opening;
        };
        const applyCoordinates=()=>{
          const coordinates=parseCoordinates(coordinatePair.value);
          if (!coordinates) {coordinateStatus.textContent='위도, 경도 형식의 좌표를 확인해 주세요.';return false;}
          setCoordinates(coordinates);
          picker?.show(coordinates);
          return true;
        };
        element.querySelector('[data-dialog=apply-coords]').onclick=applyCoordinates;
        coordinatePair.addEventListener('keydown',event=>{
          if (event.key==='Enter') {event.preventDefault();applyCoordinates();}
        });
        element.addEventListener('submit',event=>{
          if (coordinatePair.value.trim() && !applyCoordinates()) {
            event.stopImmediatePropagation();event.preventDefault();coordinatePair.focus();
          }
        },true);
        element.addEventListener('invalid',event=>{
          if (event.target===lat || event.target===lng) element.querySelector('.coordinate-entry').open=true;
        },true);
        element.querySelector('[data-dialog=pick-coords]').onclick=showLocation;
        function overlap() {
          const v=val(element);
          const start=scheduleStart(v);
          const peers=items('schedule').filter(row=>row.id!==id && row.data.utc).map(({data})=>{
            const toLocal=utc=>new Intl.DateTimeFormat('sv-SE',{timeZone:room.zone,dateStyle:'short',timeStyle:'short',hourCycle:'h23'}).format(new Date(utc)).replace(' ','T');
            const start=toLocal(data.utc);
            return {start,end:data.endUtc?toLocal(data.endUtc):start};
          });
          const warning=start && peers.some(row=>row.start===start || (row.start<(v.end || start) && row.end>start));
          element.querySelector('#overlap').textContent=warning?'다른 일정과 시간이 겹칩니다. 저장할 수 있습니다.':'';
        }
        element.addEventListener('input',event=>{
          if (['place','address','lat','lng'].includes(event.target.name)) element.elements.placeId.value='';
          if (['lat','lng'].includes(event.target.name)) showSelection();
          overlap();
        });
        overlap();
        const find=element.querySelector('[data-dialog=find]');
        find.onclick=async()=>{
          const results=element.querySelector('#place-results');
          const query=placeQuery.value.trim();
          if (!query.trim()) {results.textContent='장소명 또는 주소를 입력해 주세요.';return;}
          find.disabled=true;results.textContent='장소를 검색하는 중…';
          try {
            const places=await api('/api/rooms/'+room.id+'/places',{query});
            results.textContent=places.length?'장소를 선택하세요.':'검색 결과가 없습니다. 지도에서 직접 선택할 수 있습니다.';
            for (const place of places) {
              const option=document.createElement('button');
              option.type='button';option.className='btn';option.textContent=place.label;
              option.onclick=()=>{
                if ((lat.value || lng.value) && !confirm('기존 좌표를 이 장소의 좌표로 바꿀까요?')) return;
                if (!element.elements.place.value.trim()) element.elements.place.value=place.name;
                if (!element.elements.address.value.trim()) element.elements.address.value=place.label;
                setCoordinates(place);
                results.textContent='장소를 선택했습니다.';
                void showLocation();
              };
              results.append(option);
            }
          } catch (error) {results.textContent=error.status?error.message:'장소 검색에 실패했습니다. 지도에서 직접 선택할 수 있습니다.';}
          finally {find.disabled=false;}
        };
        placeQuery.addEventListener('keydown',event=>{if (event.key==='Enter') {event.preventDefault();find.click();}});
      };
    }
    if (kind==='booking') {
      const coords=(prefix='')=>grid(field(prefix+'lat','위도',data[prefix+'lat'],'number','step="any" min="-90" max="90"'),
        field(prefix+'lng','경도',data[prefix+'lng'],'number','step="any" min="-180" max="180"'));
      html+=select('type','예약 유형',['숙소','항공','기차','버스','배','기타'],data.type)+
        '<fieldset data-hotel><legend>숙소 위치</legend>'+field('address','숙소 주소',data.address)+coords()+'</fieldset>'+
        '<fieldset data-transport><legend>교통편 정보</legend><div class="stack">'+field('service','항공편 또는 편명',data.service)+
          grid(field('from','출발지',data.from,'text','required'),field('to','도착지',data.to,'text','required'))+
          grid(zoneField('fromZone','출발지 시간대',data.fromZone || room.zone),zoneField('toZone','도착지 시간대',data.toZone || room.zone))+
          '<h3>출발 좌표</h3>'+coords('from')+'<h3>도착 좌표</h3>'+coords('to')+
          field('terminal','터미널',data.terminal)+'</div></fieldset>'+
        grid(at('start','체크인 또는 출발 일시',data.start,true),at('end','체크아웃 또는 도착 일시',data.end,true))+
        '<fieldset data-transport><legend>직접 확인한 마감 시각</legend><div class="stack">'+
          at('immigration','입국 수속 · 도착지 시간대',data.immigration)+at('checkin','항공사 체크인 마감 · 출발지 시간대',data.checkin)+
          at('boarding','탑승 마감 · 출발지 시간대',data.boarding)+
          field('otherLabel','직접 지정 마감 이름',data.otherLabel)+at('other','직접 지정 마감 · 출발지 시간대',data.other)+'</div></fieldset>'+
        field('lead','알림 · 몇 분 전',data.lead ?? 60,'number','min="0" max="10080" required')+link(data)+note(data)+
        '<p class="muted">입력한 시각으로 연결 일정과 알림을 갱신합니다. 여행 기간 밖 일정의 알림은 알림 목록에서 확인할 수 있습니다.</p>';
      prepare=element=>{
        const sync=()=>{
          const hotel=element.elements.type.value==='숙소';
          for (const fs of element.querySelectorAll('fieldset')) fs.disabled=fs.hidden=hotel?fs.hasAttribute('data-transport'):fs.hasAttribute('data-hotel');
        };
        element.elements.type.onchange=sync;sync();
      };
    }
    if (kind==='expense') {
      const choices=memberOptions([data.payer,...(data.people || [])]);
      html+=grid(dateField('date','결제 날짜',data.date || state.date),select('category','카테고리',['관광','식사','숙소','교통','쇼핑','기타'],data.category))+
        select('payer','실제 결제자',choices,data.payer || state.user.id)+
        grid(amount('amount','실제 결제 금액',data.amount),field('currency','결제 통화',data.currency || room.currency,'text','required maxlength="3"'))+
        amount('rate','확정 환율 · 1 결제 통화당 '+esc(room.currency),data.rate,false)+
        select('split','분할 방식',[['equal','균등 분할'],['custom','직접 지정']],data.split)+
        '<fieldset><legend>분담 대상</legend><div class="stack">'+choices.map(([key,label])=>'<div data-share="'+esc(key)+'">'+
          toggle('share-'+key,esc(label),data.people?.includes(key) ?? true)+
          '<div data-custom>'+amount('custom-'+key,'직접 분담 금액',data.custom?.[key],false)+'</div></div>').join('')+'</div></fieldset>'+note(data);
      prepare=element=>{
        const sync=()=>{
          const rate=element.elements.rate;
          const foreign=element.elements.currency.value.toUpperCase()!==room.currency;
          rate.disabled=!foreign;rate.required=foreign;rate.closest('label').hidden=!foreign;
          for (const row of element.querySelectorAll('[data-share]')) {
            const selected=element.elements['share-'+row.dataset.share].checked;
            const visible=selected && element.elements.split.value==='custom';
            row.querySelector('[data-custom]').hidden=!visible;
            element.elements['custom-'+row.dataset.share].required=visible;
          }
        };
        element.addEventListener('input',sync);sync();
      };
    }
    if (kind==='transfer') {
      const choices=state.data.members.map(({id,name,active})=>[id,name+(active?'':' (이전 멤버)')]);
      html+=grid(select('from','보낸 사람',choices,data.from),select('to','받은 사람',choices,data.to))+
        grid(dateField('date','송금 날짜',data.date || state.date),amount('amount','금액 · '+esc(room.currency),data.amount))+
        toggle('done','송금 완료',data.done)+note(data)+'<p class="muted">완료된 기록은 잔액에 반영됩니다.</p>';
    }
    if (['packing','personal'].includes(kind)) {
      html+=field('count','수량',data.count ?? 1,'number','min="1" required')+
        (kind==='packing'?select('assignee','담당자',[['','미지정'],...memberOptions([data.assignee])],data.assignee):'')+
        toggle('done','준비 완료',data.done)+note(data);
    }
    const remove=item?{
      message:kind==='booking'?'예약을 삭제하면 연결된 일정과 알림도 삭제됩니다. 계속할까요?':'이 항목을 삭제할까요?',
      click:()=>save({action:'item',id,kind,version:item.version,remove:true},'삭제했습니다.')
    }:null;
    form(title+(item?' 수정':' 추가'),html,(input,element)=>{
      if (kind==='expense') {
        input.currency=input.currency.toUpperCase();
        input.people=Object.keys(input).filter(key=>key.startsWith('share-')).map(key=>key.slice(6));
        input.custom=Object.fromEntries(input.people.map(key=>[key,input['custom-'+key]]));
        for (const key of Object.keys(input)) if (key.startsWith('share-') || key.startsWith('custom-')) delete input[key];
      }
      if (kind==='schedule') {
        input.start=scheduleStart(input);
        delete input.startTime;
      }
      if (kind==='transfer') input.title='송금 기록';
      if (element.elements.done) input.done=element.elements.done.checked;
      return save({action:'item',id,kind,version:item?.version || 0,data:input});
    },{remove,prepare});
  }
  function bookings() {
    const rows=items('booking');
    const handlers={new:()=>edit('booking')};
    for (const item of rows) handlers[item.id]=()=>edit('booking',item);
    show('숙소·교통 예약','<div class="stack">'+button('예약 추가','new','primary')+
      (rows.length?rows.map(item=>'<div class="panel spread"><div><h3>'+esc(item.data.title)+'</h3><small>'+esc(item.data.type)+' · '+esc(item.data.start?.replace('T',' '))+'</small></div>'+
        button('편집',item.id)+'</div>').join(''):'<p class="muted">등록된 예약이 없습니다.</p>')+'</div>',handlers);
  }
  async function photos() {
    const id=state.data.room.id;
    const base='/api/photos/'+id;
    function panel(rows,status='') {
      const handlers={};
      for (const row of rows.filter(row=>row.owner===state.user.id)) {
        handlers[row.name]=async()=>{
          if (!confirm('이 사진을 삭제할까요?')) return;
          const response=await fetch(base+'/'+row.owner+'/'+row.name,{method:'DELETE'});
          if (!response.ok) throw Error((await response.json()).error);
          toast('사진을 삭제했습니다.');await photos();
        };
      }
      show('여행 사진','<form class="form">'+
        '<label class="field">사진 선택 · JPG, PNG, WebP<input name="photo" type="file" required accept="image/jpeg,image/png,image/webp"></label>'+
        '<p class="muted">최대 3.9 MB · 이 여행방 멤버에게만 공개됩니다.</p>'+
        '<p class="form-error" role="alert"></p><div><button class="btn primary" type="submit">사진 올리기</button></div></form>'+
        '<section class="stack">'+(status?'<p class="muted" role="status">'+esc(status)+'</p>':rows.length?
          '<div class="photos">'+rows.map(row=>'<article class="photo"><img loading="lazy" alt="'+esc(person(row.owner))+' 님의 여행 사진" src="'+
            esc(base+'/'+row.owner+'/'+row.name)+'">'+(row.owner===state.user.id?button('삭제',row.name,'danger'):'')+'</article>').join('')+'</div>':
          '<p class="muted">아직 등록한 사진이 없습니다.</p>')+'</section>',handlers);
      const upload=dialog.querySelector('form');
      upload.onsubmit=async event=>{
        event.preventDefault();event.submitter.disabled=true;formError(upload).textContent='';
        try {
          const data=new FormData(upload);
          if (data.get('photo').size > 3900000) throw Error('사진은 3.9 MB 이하로 줄여 주세요.');
          const response=await fetch(base,{method:'POST',body:data});
          if (!response.ok) throw Error((await response.json()).error);
          toast('사진을 올렸습니다.');await photos();
        } catch(error) {formError(upload).textContent=error.message;}
        finally {event.submitter.disabled=false;}
      };
      return dialog.querySelector('form');
    }
    const marker=panel([],'사진을 불러오는 중…');
    try {
      const rows=await api(base);
      if (dialog.open && dialog.contains(marker)) panel(rows);
    } catch (error) {
      if (dialog.open && dialog.contains(marker)) panel([],error.message);
    }
  }
  async function pushSubscription() {
    return (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
  }
  async function unsubscribe() {
    const existing=await pushSubscription();
    if (existing) {
      try {await api('/api/push',{endpoint:existing.endpoint,remove:true});}
      finally {await existing.unsubscribe();}
    }
  }
  function profile() {
    form('내 프로필',field('nickname','별명',state.user.name,'text','required maxlength="120" autocomplete="nickname"')+
      '<p class="muted">모든 여행방에서 이 별명으로 표시됩니다.</p>',data=>saveNickname(data.nickname),{submit:'별명 변경'});
  }
  function settings() {
    const view=state.data,room=view.room;
    const owner=room.owner===state.user.id;
    const handlers={
      profile,
      invite:async()=>{
        const result=await api('/api/rooms/'+room.id+'/invite',{});
        if (state.data?.room.id!==room.id || !dialog.open) return;
        const link=dialog.querySelector('[name=inviteLink]');
        if (!link) return;
        link.value=result.link;
        link.closest('section').hidden=false;
        toast('초대 링크를 만들었습니다.');
      },
      copy:async()=>{
        const link=dialog.querySelector('[name=inviteLink]');
        try {await navigator.clipboard.writeText(link.value);toast('초대 링크를 복사했습니다.');}
        catch {link.focus();link.select();throw Error('선택된 링크를 직접 복사해 주세요.');}
      },
      password:()=>form('방 비밀번호 변경',field('password','새 비밀번호','','password','required minlength="6" maxlength="128"'),
        data=>save({action:'password',...data})),
      dates:()=>form('여행 기간 변경',grid(dateField('start','시작일',room.start),dateField('end','종료일',room.end))+
        '<p class="muted">일반 일정은 Day 순서에 맞춰 이동합니다. 줄어든 날짜의 일정은 예정으로 옮겨지고, 예약 날짜와 시각은 유지됩니다.</p>',
        data=>save({action:'dates',...data,previousStart:room.start,previousEnd:room.end},'여행 기간을 변경했습니다.')),
      leave:async()=>{if(confirm('여행방에서 탈퇴할까요? 기존 정산 이력은 보존됩니다.')){await save({action:'leave'},'탈퇴했습니다.');dialog.close();}},
      notify:async()=>{await save({action:'notify',enabled:!view.notify});settings();},
      push:async()=>{
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw Error('이 브라우저에서 웹 푸시를 지원하지 않습니다.');
        if (await pushSubscription()) {await unsubscribe();toast('이 기기의 웹 푸시를 해제했습니다.');return;}
        if (await Notification.requestPermission()!=='granted') throw Error('브라우저 알림 권한이 필요합니다. 앱 알림 목록은 계속 사용할 수 있습니다.');
        await navigator.serviceWorker.register('/sw.js');
        const registration=await navigator.serviceWorker.ready;
        const value=state.config.pushKey.replace(/-/g,'+').replace(/_/g,'/');
        const applicationServerKey=Uint8Array.from(atob(value+'='.repeat((4-value.length%4)%4)),c=>c.charCodeAt(0));
        const sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
        try {await api('/api/push',sub.toJSON());}
        catch (error) {await sub.unsubscribe();throw error;}
        toast('이 기기의 웹 푸시를 켰습니다.');
      }
    };
    const active=view.members.filter(m=>m.active);
    for (const m of active.filter(m=>m.id!==state.user.id)) {
      handlers['kick-'+m.id]=async()=>{if(confirm(m.name+' 님을 내보낼까요?')){await save({action:'kick',target:m.id});settings();}};
      handlers['delegate-'+m.id]=async()=>{if(confirm(m.name+' 님에게 방장을 위임할까요?')){await save({action:'delegate',target:m.id});settings();}};
    }
    show('멤버 및 설정','<div class="actions">'+button('내 프로필','profile')+'</div>'+
      '<section class="section"><h3>여행 기간</h3><div class="spread"><p>'+esc(room.start+' – '+room.end)+'</p>'+
      (owner?button('여행 기간 변경','dates'):'')+'</div></section>'+
      (owner?'<section class="stack"><h3>초대</h3><p class="muted">링크 하나로 한 명을 초대할 수 있습니다. 링크는 24시간 동안 유효하며 참여할 때 방 비밀번호가 필요합니다.</p>'+
      '<div class="actions">'+button('초대 링크 만들기','invite')+button('방 비밀번호 변경','password')+'</div>'+
      '<section class="stack" hidden>'+field('inviteLink','초대 링크','','url','readonly')+'<div>'+button('링크 복사','copy')+'</div></section></section>':'')+
      '<section class="stack"><h3>멤버 '+active.length+' / 10</h3>'+active.map(m=>'<div class="setting spread"><span>'+esc(m.name)+(room.owner===m.id?' · 방장':'')+'</span>'+
        (owner && m.id!==state.user.id?'<div class="actions">'+button('방장 위임','delegate-'+m.id)+button('내보내기','kick-'+m.id,'danger')+'</div>':'')+'</div>').join('')+'</section>'+
      '<section class="stack"><h3>내 알림 설정</h3><div class="actions">'+button(view.notify?'방 알림 끄기':'방 알림 켜기','notify')+
        ((state.config.pushKey && state.user.mode!=='demo')?button('이 기기 웹 푸시 전환','push'):'')+'</div>'+
      (state.config.pushKey?'':'<p class="muted">웹 푸시 서버 설정이 필요합니다. 앱 알림 목록은 사용할 수 있습니다.</p>')+'</section>'+
      '<section>'+(owner?'<p class="muted">다른 멤버에게 방장을 위임한 뒤 탈퇴할 수 있습니다.</p>':button('여행방 탈퇴','leave','danger'))+'</section>',handlers);
  }
  function notices() {
    const {room,notices,notify}=state.data;
    const handlers={};
    for (const notice of notices) handlers[notice.id]=async()=>{await save({action:'read',id:notice.id},'읽음으로 표시했습니다.');noticesDialog();};
    show('알림','<div class="stack">'+(notices.length?notices.map(n=>'<article class="panel stack"><h3>'+esc(n.data.title)+'</h3>'+
      '<p class="muted">'+showStamp(n.data.utc,n.data.zone)+' · '+esc(n.data.zone)+'</p><small>'+n.data.lead+'분 전 알림 · '+showStamp(n.data.due,room.zone)+'</small>'+
      (n.read?'<span class="muted">읽음</span>':button('읽음으로 표시',n.id))+'</article>').join(''):'<p class="muted">'+
      (notify?'도착한 알림이 없습니다.':'이 방의 알림을 껐습니다.')+'</p>')+'</div>',handlers);
  }
  const noticesDialog=notices;
  return {demo,create,join,bookings,settings,profile,notices,photos,unsubscribe,assignSchedule,
    new:kind=>edit(kind),
    edit:id=>{const item=state.data.items.find(item=>item.id===id);if(item) edit(item.kind,item);},
    suggest:index=>{const row=state.data.summary.suggestions[index];if(row) edit('transfer',null,{...row,amount:formatInput(row.minor,state.data.room.currency)});}
  };
}
