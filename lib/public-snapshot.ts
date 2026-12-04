// Public snapshots only; stale entries expire after three hours.
const MAX_AGE_MS=3*60*60*1000;

export function readPublicSnapshot<T>(key:string):T|null {
 if(typeof window==='undefined')return null;
 try{
  const raw=window.localStorage.getItem(key);
  if(!raw)return null;
  const snapshot=JSON.parse(raw) as {savedAt?:number;data?:T}|null;
  if(!snapshot||typeof snapshot!=='object'||!Number.isFinite(snapshot.savedAt)||!('data' in snapshot)||Date.now()-(snapshot.savedAt as number)>MAX_AGE_MS){
   window.localStorage.removeItem(key);
   return null;
  }
  return snapshot.data as T;
 }catch{return null}
}

export function writePublicSnapshot<T>(key:string,data:T){
 if(typeof window==='undefined')return;
 try{window.localStorage.setItem(key,JSON.stringify({savedAt:Date.now(),data}))}catch{}
}
