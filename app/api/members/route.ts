import { NextRequest, NextResponse } from "next/server";
import { getMembers } from "@/lib/members-data";
import { memberProxyHeaders } from '@/lib/proxy-identity';

const publicCache='public, max-age=0, s-maxage=300, stale-while-revalidate=10800';

export async function GET(req:NextRequest) {
 if(!req.nextUrl.searchParams.has('paged')) return NextResponse.json(await getMembers(), {headers:{'Cache-Control':publicCache}});
 try {
  const base=process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
  const query=new URLSearchParams(req.nextUrl.searchParams); query.delete('paged');
  const response=await fetch(`${base}/api/members?${query}`,{headers:memberProxyHeaders(req.headers),cache:'no-store',signal:AbortSignal.timeout(15000)});
  const headers=new Headers({'Cache-Control':response.ok?publicCache:'no-store'});
  for(const name of ['Retry-After','RateLimit','RateLimit-Policy']){
   const value=response.headers.get(name);if(value)headers.set(name,value);
  }
  return NextResponse.json(await response.json(),{status:response.status,headers});
 } catch { return NextResponse.json({error:'Member directory unavailable. Please retry.'},{status:503,headers:{'Cache-Control':'no-store'}}); }
}
