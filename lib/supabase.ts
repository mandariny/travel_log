import {createServerClient} from "@supabase/ssr";
import {createClient} from "@supabase/supabase-js";
import {cookies} from "next/headers";

export const configured = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
export const demoEnabled = () => process.env.DEMO_MODE === "1" && process.env.VERCEL_ENV !== "production";
export async function sessionClient() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,{
    cookies:{getAll:()=>store.getAll(),setAll:values=>{
      for (const {name,value,options} of values) store.set(name,value,options);
    }}
  });
}
export function serviceClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw Object.assign(new Error("서버의 Supabase 비밀 키를 설정해 주세요."),{status:503});
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
export function appOrigin(request: Request) {
  return new URL(process.env.APP_ORIGIN || request.url).origin;
}
export function validInvite(code: string | null) {
  const normalized = code?.trim().toLowerCase() || "";
  return /^(?:[a-f0-9]{12}|[a-f0-9]{48})$/.test(normalized) ? normalized : "";
}
export async function limit(key: string,max: number) {
  const {data,error} = await serviceClient().rpc("travel_rate_limit",{p_key:key,p_max:max});
  if (error) throw Error(error.message);
  if (!data) throw Object.assign(new Error("시도가 너무 많습니다. 잠시 후 다시 시도해 주세요."),{status:429});
}
