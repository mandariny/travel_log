import {NextResponse} from "next/server";
import {createHash,randomBytes} from "node:crypto";
import {searchPlaces} from "../../../lib/place-search";
import {appOrigin,configured,demoEnabled,limit,serviceClient,sessionClient,validInvite} from "../../../lib/supabase";
import {uuid,type Item,type Member,type Room,type Viewer} from "../../../lib/model";
import {clean,password,matches,mutation} from "../../../lib/validation";
import {check,day,zone,currency,settle} from "../../../domain.mjs";

export const runtime="nodejs";
type Context={params:Promise<{path:string[]}>};
const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
const notFound=()=>json({error:"페이지를 찾을 수 없습니다."},404);
const slug=(value:unknown)=>typeof value==="string" && /^[a-zA-Z0-9_-]{12,100}$/.test(value);
const roomFields="id,owner,mode,title,destination,start,end,zone,currency,revision";
const inviteHash=(token:string)=>createHash("sha256").update(token).digest("hex");
function fail(error:unknown) {
  const e=error as {status?:number;code?:string;message?:string};
  const db=/^PT(\d{3})$/.exec(e.code || "");
  const status=e.status || (db && Number(db[1]));
  if (!status) console.error("Travel API error",e.code || e.message);
  return json({error:status ? e.message : "서버에서 요청을 처리하지 못했습니다."},status || 500);
}
function result<T>({data,error}:{data:T;error:unknown}):T {
  if (error) throw error;
  return data;
}
async function body(request:Request):Promise<Record<string,unknown>> {
  check(request.headers.get("content-type")?.split(";")[0]==="application/json","JSON 요청이 필요합니다.",415);
  const stream=request.body?.getReader();
  if (!stream) throw Object.assign(Error("입력 데이터를 확인해 주세요."),{status:400});
  const decoder=new TextDecoder();
  let size=0,text="";
  while (true) {
    const {value,done}=await stream.read();
    if (done) break;
    size+=value.length;
    if (size>65536) {await stream.cancel();throw Object.assign(Error("입력 데이터가 너무 큽니다."),{status:413});}
    text+=decoder.decode(value,{stream:true});
  }
  try {
    const data=JSON.parse(text+decoder.decode());
    check(data && typeof data==="object" && !Array.isArray(data),"JSON 입력을 확인해 주세요.");
    return data;
  } catch {throw Object.assign(Error("JSON 입력을 확인해 주세요."),{status:400});}
}
type Client=Awaited<ReturnType<typeof sessionClient>>;
async function requireRoom(client:Client,id:string,user:Viewer):Promise<Room> {
  check(uuid(id),"여행방 식별자를 확인해 주세요.");
  const membership=result(await client.from("members").select("active").eq("room",id).eq("user_id",user.id).eq("active",true).maybeSingle());
  check(membership,"여행방에 접근할 권한이 없습니다.",403);
  const room=result(await client.from("rooms").select(roomFields).eq("id",id).maybeSingle()) as Room|null;
  if (!room) throw Object.assign(Error("여행방에 접근할 권한이 없습니다."),{status:403});
  return room;
}
async function memberList(client:Client,id:string) {
  return result(await client.from("members").select("user_id,active,notify,profile:profiles(name)").eq("room",id)) as unknown as Member[];
}
async function readRoom(client:Client,room:Room,user:Viewer) {
  const id=room.id;
  const [roster,records,reads]=await Promise.all([
    memberList(client,id),
    client.from("items").select("*").eq("room",id).order("id"),
    client.from("reads").select("item,version").eq("room",id).eq("user_id",user.id)
  ]);
  const members=roster.map(m=>({id:m.user_id,name:m.profile?.name || "여행자",active:m.active}));
  const names=new Map(members.map(m=>[m.id,m.name]));
  const notify=roster.find(m=>m.user_id===user.id && m.active)?.notify;
  check(notify!==undefined,"여행방에 접근할 권한이 없습니다.",403);
  const filtered=(result(records) as Item[]).filter(row=>row.kind!=="personal" || row.author===user.id);
  const items=filtered.filter(row=>row.kind!=="notice").map(row=>({...row,authorName:names.get(row.author) || "여행자"}));
  const read=new Map((result(reads) ?? []).map(row=>[row.item,row.version]));
  const notices=notify?filtered.filter(row=>row.kind==="notice" && String(row.data.due)<=new Date().toISOString())
    .map(row=>({...row,read:read.get(row.id)===row.version}))
    .sort((a,b)=>String(b.data.due).localeCompare(String(a.data.due))):[];
  const summary=settle(items);
  for (const person of members) summary.people[person.id]??={paid:"0",owed:"0",net:"0"};
  return {room,members,notify,items,notices,summary};
}
async function photosIn(client:Client,id:string) {
  const photos=await client.storage.from("travel-photos").list(id,{limit:100});
  const roots=(result(photos) ?? []).filter(root=>uuid(root.name));
  const files=await Promise.all(roots.map(async owner=>{
    const rows=result(await client.storage.from("travel-photos").list(id+"/"+owner.name,{limit:100}));
    return (rows ?? []).filter(file=>file.id && slug(file.name.replace(/\.[a-z]+$/,"")))
      .map(file=>({owner:owner.name,name:file.name,created:file.created_at}));
  }));
  return files.flat().sort((a,b)=>(b.created || "").localeCompare(a.created || ""));
}
function validPhoto(owner:string,name:string) {
  return uuid(owner) && /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(name);
}
async function photo(request:Request,client:Client,room:Room,user:Viewer,path:string[]) {
  const bucket=client.storage.from("travel-photos");
  if (request.method==="GET") {
    if (path.length===2) return json(await photosIn(client,room.id));
    const [, ,owner,name]=path;
    check(path.length===4 && validPhoto(owner,name),"사진을 찾을 수 없습니다.",404);
    const file=result(await bucket.download(room.id+"/"+owner+"/"+name));
    if (!file) return json({error:"사진을 찾을 수 없습니다."},404);
    return new Response(file,{headers:{"Content-Type":file.type || "application/octet-stream","Cache-Control":"private, no-store",
      "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"}});
  }
  if (request.method==="DELETE") {
    const [, ,owner,name]=path;
    check(path.length===4 && validPhoto(owner,name) && owner===user.id,"올린 사람만 사진을 삭제할 수 있습니다.",403);
    result(await bucket.remove([room.id+"/"+owner+"/"+name]));
  } else {
    if (request.method!=="POST") return notFound();
    const length=Number(request.headers.get("content-length"));
    check(path.length===2 && length>0 && length<=4*1024*1024,"사진은 4 MB 이하의 JPG, PNG, WebP 파일을 선택해 주세요.",413);
    const form=await request.formData();
    const file=form.get("photo");
    if (!(file instanceof File) || !file.size || file.size>4*1024*1024) return json({error:"사진 파일을 확인해 주세요."},400);
    const signature=new Uint8Array(await file.slice(0,12).arrayBuffer());
    const hex=Buffer.from(signature).toString("hex");
    const extension=hex.startsWith("ffd8ff")?"jpg":hex.startsWith("89504e470d0a1a0a")?"png":
      hex.startsWith("52494646") && hex.slice(16,24)==="57454250"?"webp":null;
    if (!extension) return json({error:"JPG, PNG 또는 WebP 사진을 선택해 주세요."},400);
    result(await bucket.upload(room.id+"/"+user.id+"/"+crypto.randomUUID()+"."+extension,file,
      {contentType:extension==="jpg"?"image/jpeg":"image/"+extension,upsert:false}));
  }
  result(await serviceClient().rpc("travel_change",{p_room:room.id,p_user:user.id,p_revision:room.revision,p:{action:"photos"}}));
  return json({ok:true});
}
async function route(request:Request,{params}:Context) {
  try {
    const {path}=await params;
    const [part,id]=path;
    const method=request.method;
    const isWrite=method!=="GET";
    if (isWrite) check(request.headers.get("origin")===appOrigin(request),"요청 출처를 확인할 수 없습니다.",403);
    const ready=configured();
    const config={name:process.env.APP_NAME || "여행방",demo:ready && demoEnabled(),oauth:ready && process.env.GOOGLE_AUTH_ENABLED==="1",
      pushKey:process.env.VAPID_PUBLIC_KEY || ""};
    const client=ready?await sessionClient():null;
    const identity=client && (await client.auth.getUser()).data.user;
    const user:Viewer|null=identity && (identity.is_anonymous ? demoEnabled() : identity.identities?.some(account=>account.provider==="google"))?{
      id:identity.id,mode:identity.is_anonymous?"demo":"google",
      name:String(identity.user_metadata.full_name || identity.user_metadata.name || "여행자").trim().slice(0,120) || "여행자"
    }:null;
    if (part==="session" && path.length===1 && !isWrite) {
      if (client && user) {
        const profile=result(await client.from("profiles").select("name").eq("id",user.id).maybeSingle());
        if (profile) user.name=profile.name;
      }
      return json({user,config});
    }
    if (!client) return json({error:"Supabase 설정이 필요합니다."},503);
    const ip=request.headers.get("x-real-ip") || "local";
    if (part==="demo" && path.length===1 && method==="POST") {
      check(config.demo,"데모 로그인은 비활성화되어 있습니다.",403);
      await limit("demo:"+ip,40);
      const input=await body(request);
      const {error}=await client.auth.signInAnonymously({options:{data:{name:clean(input.name,"데모 이름",40)}}});
      if (error) return json({error:"Supabase에서 익명 로그인을 활성화하고 다시 시도해 주세요."},400);
      return json({ok:true});
    }
    if (!user) return json({error:"로그인해 주세요."},401);
    if (part==="profile" && path.length===1 && method==="POST") {
      const input=await body(request);
      const nickname=clean(input.nickname,"별명",120);
      const name=result(await serviceClient().rpc("travel_set_nickname",{p_user:user.id,p_nickname:nickname}));
      return json({name});
    }
    if (part==="logout" && path.length===1 && method==="POST") {
      await client.auth.signOut({scope:"local"});return json({ok:true});
    }
    if (part==="rooms" && path.length===1) {
      if (!isWrite) return json(result(await client.from("rooms").select(roomFields).order("start",{ascending:false})));
      if (method!=="POST") return notFound();
      await limit("create:"+user.id,20);
      const input=await body(request);
      const start=day(input.start),end=day(input.end);
      check(end>=start && Date.parse(end)-Date.parse(start)<=365*86400000,"여행 기간은 최대 366일입니다.");
      check(uuid(input.requestId),"방 생성 요청 식별자를 확인해 주세요.");
      const room={requestId:input.requestId,title:clean(input.title,"여행명"),destination:clean(input.destination,"여행지"),
        start,end,zone:zone(input.zone),currency:currency(input.currency)};
      const roomId=result(await serviceClient().rpc("travel_create",{p_user:user.id,p_name:user.name,p_mode:user.mode,p_hash:password(input.password),p_room:room}));
      return json({id:roomId},201);
    }
    if (part==="join" && path.length===1 && method==="POST") {
      const input=await body(request);
      const token=validInvite(typeof input.invite==="string"?input.invite:null);
      check(token,"방장에게 받은 초대 링크를 열어 주세요.");
      await limit("join:"+user.id,12);await limit("join-ip:"+ip,60);
      const svc=serviceClient();
      const hash=inviteHash(token);
      const lookup=result(await svc.rpc("travel_invite_lookup",{p_token_hash:hash,p_mode:user.mode,p_user:user.id})) as {id:string;active:boolean;hash:string}|null;
      if (!lookup) return json({error:"사용할 수 없는 초대 링크입니다. 방장에게 새 링크를 요청해 주세요."},403);
      if (lookup.active) return json({id:lookup.id});
      if (!matches(input.password,lookup.hash)) return json({error:"방 비밀번호를 확인해 주세요."},403);
      return json({id:result(await svc.rpc("travel_invite_accept",{p_room:lookup.id,p_user:user.id,p_hash:lookup.hash,p_name:user.name,p_mode:user.mode,p_token_hash:hash}))});
    }
    if (part==="rooms" && id && path.length===3 && path[2]==="invite" && method==="POST") {
      const room=await requireRoom(client,id,user);
      check(room.owner===user.id,"방장만 초대 링크를 만들 수 있습니다.",403);
      await limit("invite:"+user.id,30);
      const token=randomBytes(32).toString("hex");
      result(await serviceClient().rpc("travel_invite_issue",{p_room:id,p_user:user.id,p_token_hash:inviteHash(token)}));
      const link=new URL("/",appOrigin(request));
      link.searchParams.set("invite",token);
      return json({link:link.href},201);
    }
    if (part==="rooms" && id && path.length===3 && path[2]==="places" && method==="POST") {
      await requireRoom(client,id,user);
      const input=await body(request);
      const query=clean(input.query,"검색어",160).replace(/\s+/g," ");
      await limit("place-search:"+user.id,40);
      return json(await searchPlaces(query,appOrigin(request)));
    }
    if (part==="push" && path.length===1 && method==="POST") {
      check(user.mode==="google" && config.pushKey,"웹 푸시가 설정되지 않았습니다.",503);
      const input=await body(request);
      const endpoint=clean(input.endpoint,"구독 주소",2000);
      let url:URL;
      try {url=new URL(endpoint);} catch {return json({error:"푸시 구독 주소를 확인해 주세요."},400);}
      check(url.protocol==="https:" && !url.port && !url.username && !url.password &&
        /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(url.hostname),
        "이 브라우저의 푸시 서비스를 지원하지 않습니다.");
      const keys=input.keys as {auth?:unknown;p256dh?:unknown}|undefined;
      const subscription=input.remove===true?null:{endpoint,keys:{
        auth:clean(keys?.auth,"구독 키",100),p256dh:clean(keys?.p256dh,"구독 키",150)
      }};
      result(await serviceClient().rpc("travel_subscription",{p_user:user.id,p_endpoint:endpoint,p_subscription:subscription}));
      return json({ok:true});
    }
    if (part==="photos" && id) return await photo(request,client,await requireRoom(client,id,user),user,path);
    if (part!=="rooms" || path.length!==2 || !id) return notFound();
    const room=await requireRoom(client,id,user);
    if (!isWrite) return json(await readRoom(client,room,user));
    if (method!=="POST") return notFound();
    const input=await body(request);
    if (input.action==="dates") {
      check(room.owner===user.id,"방장만 여행 기간을 변경할 수 있습니다.",403);
      const start=day(input.start),end=day(input.end);
      check(end>=start && Date.parse(end)-Date.parse(start)<=365*86400000,
        "종료일은 시작일 이후여야 하며, 여행 기간은 최대 366일입니다.");
      result(await serviceClient().rpc("travel_set_dates",{p_room:id,p_user:user.id,p_start:start,p_end:end,
        p_previous_start:day(input.previousStart),p_previous_end:day(input.previousEnd)}));
      return json({ok:true});
    }
    const old=input.action==="item" && uuid(input.id)?
      result(await client.from("items").select("*").eq("room",id).eq("id",input.id).maybeSingle()) as Item|null:null;
    const roster=await memberList(client,id);
    const change=mutation(input,room,roster,old || undefined);
    result(await serviceClient().rpc("travel_change",{p_room:id,p_user:user.id,p_revision:room.revision,p:change}));
    return json({ok:true});
  } catch(error) {return fail(error);}
}
export const GET=route;
export const POST=route;
export const DELETE=route;
