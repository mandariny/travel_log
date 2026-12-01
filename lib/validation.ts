import {randomBytes,scryptSync,timingSafeEqual} from "node:crypto";
import {check,day,currency,minor,schedule,reservation,expense} from "../domain.mjs";
import {uuid,type Item,type Member,type Room} from "./model";

export const clean = (value:unknown,label:string,max=120) => {
  check(typeof value==="string" && value.trim() && value.length<=max,label+" 항목을 확인해 주세요.");
  return (value as string).trim();
};
export function password(value:unknown) {
  check(typeof value==="string" && value.length>=6 && value.length<=128,"방 비밀번호는 6~128자여야 합니다.");
  const salt=randomBytes(24).toString("hex");
  return salt+":"+scryptSync(value as string,salt,64).toString("hex");
}
export function matches(value:unknown,stored:string) {
  if (typeof value!=="string" || value.length>128) return false;
  const [salt,hash]=stored.split(":");
  return timingSafeEqual(scryptSync(value,salt,64),Buffer.from(hash,"hex"));
}
export function mutation(body:Record<string,unknown>,room:Room,members:Member[],old?:Item) {
  const action=body.action;
  if (action==="password") return {action,hash:password(body.password)};
  if (action==="kick" || action==="delegate") {
    check(uuid(body.target),"멤버를 선택해 주세요.");return {action,target:body.target};
  }
  if (action==="leave") return {action};
  if (action==="notify") return {action,enabled:body.enabled===true};
  if (action==="read") return {action,id:clean(body.id,"알림",100)};
  check(action==="item","지원하지 않는 작업입니다.");
  check(uuid(body.id) && Number.isSafeInteger(body.version),"항목 식별자와 버전을 확인해 주세요.");
  const {id,version,kind}=body;
  check((old?.version ?? 0)===version,"다른 변경이 먼저 저장되었습니다. 목록에서 다시 열어 주세요.",409);
  check(!old?.parent && old?.kind!=="notice","연결 항목은 예약에서 변경해 주세요.");
  if (body.remove) {
    check(old,"항목을 찾을 수 없습니다.",404);return {action,id,version,remove:true};
  }
  check(typeof kind==="string" && ["schedule","booking","expense","transfer","personal","packing"].includes(kind) &&
    (!old || old.kind===kind),"항목 유형을 확인해 주세요.");
  check(body.data && typeof body.data==="object" && !Array.isArray(body.data),"항목을 확인해 주세요.");
  const raw=body.data as Record<string,unknown>;
  // Only accept the fields needed for each record. Computed fields are always generated here.
  const fields:Record<string,string>={
    schedule:"type date start end place address lat lng placeId memo url cost",
    booking:"type address lat lng service from to fromZone toZone fromlat fromlng tolat tolng terminal start end immigration checkin boarding otherLabel other lead url memo",
    expense:"date category payer amount currency rate split memo",
    transfer:"from to date amount memo",
    personal:"count memo",
    packing:"count memo assignee"
  };
  const data:Record<string,unknown>={title:clean(raw.title,"제목")};
  for (const key of fields[kind as string].split(" ")) {
    const value=raw[key];
    if (value==null) continue;
    check((typeof value==="string" && value.length <= (key==="memo"?2000:500)) || (typeof value==="number" && Number.isFinite(value)),
      "입력값의 형식이나 길이를 확인해 주세요.");
    data[key]=value;
  }
  if (data.url) {
    try {check(["https:","http:"].includes(new URL(String(data.url)).protocol),"예약 링크를 확인해 주세요.");}
    catch {check(false,"예약 링크를 확인해 주세요.");}
  }
  const active=new Set(members.filter(m=>m.active).map(m=>m.user_id));
  if (kind==="schedule") {
    check(typeof data.type==="string" && ["관광","식사","숙소","교통","기타"].includes(data.type),"일정 유형을 확인해 주세요.");
    return {action,id,kind,version,data:schedule(data,room)};
  }
  if (kind==="booking") {
    check(typeof data.type==="string" && ["숙소","항공","기차","버스","배","기타"].includes(data.type),"예약 유형을 확인해 주세요.");
    if (data.type!=="숙소") {clean(data.from,"출발지"); clean(data.to,"도착지");}
    return {action,id,kind,version,data,children:reservation(data,room)};
  }
  if (kind==="expense") {
    day(data.date);
    check(data.split==="equal" || data.split==="custom","분할 방식을 확인해 주세요.");
    const previous=old?.data;
    if (previous && Array.isArray(previous.people)) for (const person of [previous.payer,...previous.people]) if (uuid(person)) active.add(person);
    check(Array.isArray(raw.people) && raw.people.every(uuid),"분담 대상을 확인해 주세요.");
    return {action,id,kind,version,data:expense({...data,people:raw.people,custom:raw.custom},room.currency,active)};
  }
  if (kind==="transfer") {
    day(data.date);
    const ids=new Set(members.map(m=>m.user_id));
    check(uuid(data.from) && uuid(data.to) && ids.has(data.from) && ids.has(data.to) && data.from!==data.to,"송금 당사자를 확인해 주세요.");
    return {action,id,kind,version,data:{...data,minor:String(minor(data.amount,room.currency)),done:raw.done===true}};
  }
  const count=Number(data.count);
  check(Number.isSafeInteger(count) && count>0,"수량은 양의 정수로 입력해 주세요.");
  if (data.assignee) check(uuid(data.assignee) && (active.has(data.assignee) || old?.data.assignee===data.assignee),"담당자를 확인해 주세요.");
  return {action,id,kind,version,data:{...data,count,done:raw.done===true}};
}
