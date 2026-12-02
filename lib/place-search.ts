import {createHash} from "node:crypto";
import {serviceClient} from "./supabase";

type PlaceResult = {name:string;label:string;lat:number;lng:number};
type Claim = {results:PlaceResult[]} | {lease:string} | null;

export async function searchPlaces(query:string,origin:string) {
  const endpoint=new URL(process.env.OSM_GEOCODER_URL || "https://nominatim.openstreetmap.org/search");
  if (endpoint.protocol!=="https:" || endpoint.username || endpoint.password) throw Error("Invalid geocoder URL");
  const key=createHash("sha256").update(JSON.stringify([endpoint.href,query.toLowerCase()])).digest("hex");
  const client=serviceClient();
  const {data,error}=await client.rpc("travel_place_search_claim",{p_key:key});
  if (error) throw error;
  const claim=data as Claim;
  if (!claim) throw Object.assign(Error("다른 장소를 검색 중입니다. 잠시 후 다시 시도해 주세요."),{status:429});
  if ("results" in claim) return claim.results;

  const params=new URLSearchParams({q:query,format:"jsonv2",limit:"6","accept-language":"ko,en"});
  for (const [name,value] of params) endpoint.searchParams.set(name,value);
  let results:PlaceResult[] | null=null;
  try {
    const response=await fetch(endpoint,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000),
      headers:{Accept:"application/json","User-Agent":`TravelLog geocoder (${origin})`,Referer:origin+"/"}});
    if (!response.ok) throw Error("Geocoder unavailable");
    const rows:unknown=await response.json();
    if (!Array.isArray(rows)) throw Error("Invalid geocoder response");
    results=[];
    for (const row of rows.slice(0,6)) {
      if (!row || typeof row.lat!=="string" || !row.lat || typeof row.lon!=="string" || !row.lon ||
        typeof row.display_name!=="string" || !row.display_name.trim()) continue;
      const lat=Number(row.lat),lng=Number(row.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180) continue;
      const label=row.display_name.slice(0,500);
      const name=(typeof row.name==="string" && row.name.trim() || label.split(",")[0]).slice(0,120);
      results.push({name,label,lat,lng});
    }
    return results;
  } catch {
    throw Object.assign(Error("장소 검색에 실패했습니다. 다시 검색하거나 지도에서 직접 선택해 주세요."),{status:503});
  } finally {
    const {error:releaseError}=await client.rpc("travel_place_search_finish",{p_key:key,p_lease:claim.lease,p_results:results});
    if (releaseError) console.error("Unable to release place search lease",releaseError.code);
  }
}
