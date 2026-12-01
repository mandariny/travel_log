import {createClient} from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import {timingSafeEqual} from "node:crypto";

function required(key:string) {
  const value=Deno.env.get(key);
  if (!value) throw Error("Missing configuration: "+key);
  return value;
}
function authorized(request:Request) {
  const expected=new TextEncoder().encode(required("CRON_SECRET"));
  const incoming=new TextEncoder().encode(request.headers.get("x-cron-secret") || "");
  return incoming.length===expected.length && timingSafeEqual(incoming,expected);
}
type Delivery={room:string;item:string;version:number;endpoint:string;user_id:string;
  subscription:{endpoint:string;keys:{p256dh:string;auth:string}};title:string};
Deno.serve(async request=>{
  try {
    if (request.method!=="POST" || !authorized(request)) return new Response(null,{status:403});
    const db=createClient(required("SUPABASE_URL"),required("SUPABASE_SERVICE_ROLE_KEY"),{
      auth:{persistSession:false,autoRefreshToken:false}});
    webpush.setVapidDetails(required("VAPID_SUBJECT"),required("VAPID_PUBLIC_KEY"),required("VAPID_PRIVATE_KEY"));
    const {data,error}=await db.rpc("travel_claim_push");
    if (error) throw error;
    let sent=0,failed=0;
    const pending=data as Delivery[];
    for (let offset=0;offset<pending.length;offset+=10) {
      await Promise.all(pending.slice(offset,offset+10).map(async delivery=>{
        try {
          await webpush.sendNotification(delivery.subscription,JSON.stringify({
            title:"여행방 예약 알림",
            room:delivery.room,tag:delivery.item+"-"+delivery.version
          }),{TTL:120,timeout:5000});
          sent++;
        } catch (cause) {
          failed++;
          const status=(cause as {statusCode?:number}).statusCode;
          if (status===404 || status===410) {
            await db.rpc("travel_subscription",{p_user:delivery.user_id,p_endpoint:delivery.endpoint,p_subscription:null});
          }
        }
      }));
    }
    return Response.json({sent,failed});
  } catch {
    return Response.json({error:"예약 알림 작업 실패"},{status:500});
  }
});
