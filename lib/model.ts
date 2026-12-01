export type Mode = "demo" | "google";
export type Viewer = {id:string;name:string;mode:Mode};
export type Room = {id:string;code:string;owner:string;mode:Mode;title:string;destination:string;start:string;end:string;zone:string;currency:string;revision:number};
export type Member = {user_id:string; active:boolean; notify:boolean; profile:{name:string}|null};
export type Item = {id:string;kind:string;author:string;parent:string|null;data:Record<string,unknown>;version:number;updated:string};
export const uuid = (value:unknown): value is string => typeof value==="string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
