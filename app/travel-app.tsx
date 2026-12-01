"use client";

import {useEffect} from "react";
import {createBrowserClient} from "@supabase/ssr";

declare global {
  interface Window {
    travelMapLibrary?: () => Promise<typeof import("leaflet")>;
    travelSubscribe?: (room: string, refresh: () => void) => () => void;
  }
}

export function TravelApp() {
  useEffect(() => {
    window.travelMapLibrary = () => import("leaflet");
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (url && key) {
      const client = createBrowserClient(url,key);
      window.travelSubscribe = (room,refresh) => {
        let cancelled=false;
        const channel = client.channel("travel:" + room)
          .on("postgres_changes",{event:"UPDATE",schema:"public",table:"rooms",filter:"id=eq."+room},refresh);
        void client.auth.getSession().then(async ({data})=>{
          if (data.session) await client.realtime.setAuth(data.session.access_token);
          if (!cancelled) channel.subscribe();
        }).catch(()=>{});
        return () => { cancelled=true; void client.removeChannel(channel); };
      };
    }
    const module = document.createElement("script");
    module.type = "module";
    module.src = "/app.js";
    document.body.append(module);
    return () => {module.remove();};
  },[]);
  return <>
    <div id="app"><p className="boot" role="status">여행방을 불러오는 중…</p></div>
    <div id="status" role="status" aria-live="polite" />
    <dialog id="dialog" aria-labelledby="dialog-title" />
  </>;
}
