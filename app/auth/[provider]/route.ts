import {NextResponse} from "next/server";
import {appOrigin,configured,limit,sessionClient,validInvite} from "../../../lib/supabase";

export async function GET(request: Request,{params}:{params:Promise<{provider:string}>}) {
  const {provider} = await params;
  const here = new URL(request.url);
  const origin = appOrigin(request);
  const next = new URL("/",origin);
  const invite = validInvite(here.searchParams.get("invite"));
  if (invite) next.searchParams.set("invite",invite);
  try {
    if (!configured()) throw Error("Supabase 설정이 필요합니다.");
    const client = await sessionClient();
    if (provider === "google" && process.env.GOOGLE_AUTH_ENABLED === "1") {
      await limit("oauth:"+(request.headers.get("x-real-ip") || "local"),60);
      const callback = new URL("/auth/callback",origin);
      if (invite) callback.searchParams.set("invite",invite);
      const {data,error} = await client.auth.signInWithOAuth({provider:"google",options:{redirectTo:callback.href}});
      if (error || !data.url) throw Error("Google 로그인 시작 실패");
      return NextResponse.redirect(data.url,303);
    }
    const code = here.searchParams.get("code");
    if (provider !== "callback" || !code) throw Error("인증 코드 없음");
    const {error} = await client.auth.exchangeCodeForSession(code);
    if (error) throw error;
  } catch {
    next.searchParams.set("authError","1");
  }
  return NextResponse.redirect(next,303);
}
