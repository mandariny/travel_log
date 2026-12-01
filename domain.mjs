export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

export function day(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, '날짜를 확인해 주세요.');
  return value;
}
export function zone(value) {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); }
  catch { check(false, 'IANA 시간대를 입력해 주세요. 예 Asia/Seoul'); }
  check(typeof value === 'string' && value.length > 0, '시간대를 입력해 주세요.');
  return value;
}
export function local(instant, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }).formatToParts(new Date(instant)).map(({type,value}) => [type,value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
export function instant(value, timeZone) {
  if (!value) return null;
  zone(timeZone);
  check(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value), '일시를 확인해 주세요.');
  day(value.slice(0,10));
  const nominal = Date.parse(value + 'Z');
  check(Number.isFinite(nominal) && new Date(nominal).toISOString().slice(0,16) === value, '일시를 확인해 주세요.');
  const options = new Set();
  for (const hours of [-36,0,36]) {
    const probe = nominal + hours * 3600000;
    const match = 2 * nominal + hours * 3600000 - Date.parse(local(probe, timeZone) + 'Z');
    if (local(match, timeZone) === value) options.add(match);
  }
  check(options.size === 1, '시간대 전환으로 존재하지 않거나 두 번 나타나는 시각입니다. 다른 시각을 입력해 주세요.');
  return new Date([...options][0]).toISOString();
}
export function currency(value) {
  check(typeof value === 'string' && Intl.supportedValuesOf('currency').includes(value), 'ISO 통화 코드를 확인해 주세요.');
  return value;
}
export function digits(code) {
  return new Intl.NumberFormat('ko', {style:'currency',currency:code}).resolvedOptions().maximumFractionDigits;
}
function decimal(input, maxDigits) {
  const value = String(input ?? '');
  check(/^\d{1,12}(\.\d{1,8})?$/.test(value), '금액 또는 환율 형식을 확인해 주세요.');
  const [whole, fraction = ''] = value.split('.');
  check(fraction.length <= maxDigits, '허용되는 소수 자릿수를 초과했습니다.');
  return [BigInt(whole + fraction), 10n ** BigInt(fraction.length)];
}
export function minor(input, code, allowZero = false) {
  const [units, scale] = decimal(input, digits(code));
  check(allowZero || units > 0n, '금액은 0보다 커야 합니다.');
  return units * 10n ** BigInt(digits(code)) / scale;
}
function allocate(shares, numerator, denominator) {
  const rows = Object.entries(shares).map(([id, amount]) => {
    const product = BigInt(amount) * numerator;
    return {id, units:product / denominator, remainder:product % denominator};
  });
  const total = rows.reduce((sum, row) => sum + row.units * denominator + row.remainder, 0n);
  const rounded = (total * 2n + denominator) / (denominator * 2n);
  let extra = rounded - rows.reduce((sum,row) => sum + row.units,0n);
  rows.sort((a,b) => a.remainder === b.remainder ? a.id.localeCompare(b.id) : a.remainder > b.remainder ? -1 : 1);
  for (const row of rows) if (extra > 0n) { row.units++; extra--; }
  return {total:String(rounded), shares:Object.fromEntries(rows.map(row => [row.id,String(row.units)]))};
}
export function expense(input, base, allowed) {
  const code = currency(input.currency);
  const amount = minor(input.amount,code);
  const ids = Array.isArray(input.people) ? [...new Set(input.people)].sort() : [];
  check(allowed.has(input.payer) && ids.length && ids.every(id => allowed.has(id)), '결제자와 분담 대상을 확인해 주세요.');
  const [rate, divisor] = decimal(code === base ? '1' : input.rate,8);
  check(rate > 0n, '환율은 0보다 커야 합니다.');
  const shares = Object.fromEntries(ids.map((id,index) => [id,String(input.split === 'custom'
    ? minor(input.custom?.[id], code, true)
    : amount / BigInt(ids.length) + (BigInt(index) < amount % BigInt(ids.length) ? 1n : 0n))]));
  check(Object.values(shares).reduce((sum,value) => sum + BigInt(value),0n) === amount, '분담 금액의 합계가 결제 금액과 같아야 합니다.');
  return {...input, rate:code === base ? '1' : input.rate, people:ids, original:String(amount), shares,
    converted:allocate(shares,rate * 10n ** BigInt(digits(base)),divisor * 10n ** BigInt(digits(code)))};
}
export function settle(items) {
  const people = new Map();
  const get = id => {
    if (!people.has(id)) people.set(id,{paid:0n, owed:0n, net:0n});
    return people.get(id);
  };
  for (const {kind,data} of items) {
    if (kind === 'expense') {
      const payer = get(data.payer);
      payer.paid += BigInt(data.converted.total);
      payer.net += BigInt(data.converted.total);
      for (const [id,units] of Object.entries(data.converted.shares)) {
        get(id).owed += BigInt(units);
        get(id).net -= BigInt(units);
      }
    } else if (kind === 'transfer' && data.done) {
      get(data.from).net += BigInt(data.minor);
      get(data.to).net -= BigInt(data.minor);
    }
  }
  const pending = [...people].map(([id,row]) => ({id,net:row.net}));
  const suggestions = [];
  while (true) {
    const debt = pending.reduce((a,b) => b.net < (a?.net ?? 0n) ? b : a,null);
    const credit = pending.reduce((a,b) => b.net > (a?.net ?? 0n) ? b : a,null);
    if (!debt || !credit) break;
    const units = -debt.net < credit.net ? -debt.net : credit.net;
    suggestions.push({from:debt.id,to:credit.id,minor:String(units)});
    debt.net += units;
    credit.net -= units;
  }
  return {people:Object.fromEntries([...people].map(([id,row]) => [id,Object.fromEntries(Object.entries(row).map(([k,v]) => [k,String(v)]))])),suggestions};
}
export function schedule(data, room) {
  const start = instant(data.start, room.zone), end = instant(data.end,room.zone);
  check(!end || (start && end >= start), '종료 시각은 시작 시각 이후여야 합니다.');
  const date = start ? local(start,room.zone).slice(0,10) : day(data.date);
  check(date >= room.start && date <= room.end, '여행 기간 안의 날짜를 선택해 주세요.');
  const coords = [data.lat,data.lng];
  check(coords.every(v => v === '' || v == null) ||
    coords.every((v,i) => v !== '' && v != null && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= [90,180][i]), '위도와 경도를 확인해 주세요.');
  return {...data,date,utc:start,endUtc:end,zone:room.zone};
}
export function reservation(data, room) {
  const hotel = data.type === '숙소';
  const fromZone = hotel ? room.zone : zone(data.fromZone);
  const toZone = hotel ? room.zone : zone(data.toZone);
  const first = instant(data.start,fromZone), last = instant(data.end,toZone);
  check(first && last && first <= last, '예약 시작 및 종료 시각을 확인해 주세요.');
  const lead = Number(data.lead === '' || data.lead == null ? 60 : data.lead);
  check(Number.isInteger(lead) && lead >= 0 && lead <= 10080, '알림 시간을 0~10080분으로 입력해 주세요.');
  const children = [];
  function event(key,label,utc,z,place,remind) {
    const prefix = hotel ? '' : z === toZone && ['end','immigration'].includes(key) ? 'to' : 'from';
    const lat = data[prefix+'lat'], lng = data[prefix+'lng'];
    check([lat,lng].every(v => v === '' || v == null) || [lat,lng].every((v,i) => v !== '' && v != null && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= [90,180][i]), '예약 좌표를 확인해 주세요.');
    children.push({key,kind:'schedule',data:{title:label + ' · ' + data.title,type:hotel ? '숙소' : '교통',utc,zone:z,
      date:local(utc,room.zone).slice(0,10),place,lat,lng,address:hotel ? data.address : '',memo:data.memo,url:data.url, service:data.service,terminal:data.terminal}});
    if (remind) children.push({key:key+'-notice',kind:'notice',data:{title:label + ' · ' + data.title,utc,zone:z,
      due:new Date(Date.parse(utc)-lead*60000).toISOString(),lead}});
  }
  event('start',hotel ? '체크인' : '출발',first,fromZone,hotel ? data.title : data.from,true);
  event('end',hotel ? '체크아웃' : '도착',last,toZone,hotel ? data.title : data.to,hotel);
  if (!hotel) for (const [key,label] of [['immigration','입국 수속'],['checkin','항공사 체크인 마감'],['boarding','탑승 마감'],['other','직접 지정 마감']]) {
    if (data[key]) event(key,key === 'other' ? (data.otherLabel || label) : label,
      instant(data[key],key === 'immigration' ? toZone : fromZone),key === 'immigration' ? toZone : fromZone,
      key === 'immigration' ? data.to : data.from,true);
  }
  return children;
}
