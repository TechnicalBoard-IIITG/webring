"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";

import SearchBar from "@/components/SearchBar";
import MemberFilters, { ProfileFilters } from "@/components/MemberFilters";
import MemberGrid from "@/components/MemberGrid";
import YearFilter from "@/components/YearFilter";
import Leaderboard from "@/components/Leaderboard";
import Repositories from "@/components/Repositories";
import { loadRepositories } from "@/lib/repositories-client";
import { resultRange } from "@/lib/pagination";

import type { Member } from "@/types/member";
import { readPublicSnapshot, writePublicSnapshot } from "@/lib/public-snapshot";

import MemberDashboard from "@/components/MemberDashboard";
import { useCodeforcesRatings } from "@/hooks/useCodeforcesRatings";
import { FaUserPlus, FaLinkedin } from "react-icons/fa";
import { FaDiscord } from "react-icons/fa6";
import { Trophy, Users, GitFork } from "lucide-react";
import IIITGLogo from "../components/IIITGLogo";



type Tab = "directory" | "leaderboard" | "linkedin" | "repositories";
type DirectoryResponse = { items: Member[]; years: number[]; technologies: string[]; total: number };

const DIRECTORY_CACHE_KEY = "iiitg:directory:v1";
const DIRECTORY_LIMIT = 200;
const DIRECTORY_RETRY_WINDOW_MS = 45_000;
const DIRECTORY_ATTEMPT_TIMEOUT_MS = 15_000;
const DIRECTORY_RETRY_DELAY_MS = 2_000;

function waitForRetry(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Request cancelled", "AbortError"));
      return;
    }

    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, delay);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Request cancelled", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchDirectoryWithRetry(
  url: string,
  signal: AbortSignal,
  onRetry: () => void,
): Promise<DirectoryResponse> {
  const deadline = Date.now() + DIRECTORY_RETRY_WINDOW_MS;
  let lastError = new Error("Directory unavailable. Please retry.");

  while (Date.now() < deadline) {
    if (signal.aborted) throw new DOMException("Request cancelled", "AbortError");

    const attemptController = new AbortController();
    const abortAttempt = () => attemptController.abort();
    signal.addEventListener("abort", abortAttempt, { once: true });
    const timeout = setTimeout(abortAttempt, DIRECTORY_ATTEMPT_TIMEOUT_MS);
    let shouldRetry = false;
    let terminalError: Error | null = null;

    try {
      const response = await fetch(url, { signal: attemptController.signal });
      if (response.ok) return await response.json() as DirectoryResponse;

      const body = await response.json().catch(() => null) as { error?: string } | null;
      lastError = new Error(body?.error || "Directory unavailable. Please retry.");
      shouldRetry = [502, 503, 504].includes(response.status);
      if (!shouldRetry) terminalError = lastError;
    } catch (error) {
      if (signal.aborted) throw error;
      lastError = error instanceof Error ? error : new Error("Directory unavailable. Please retry.");
      shouldRetry = true;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abortAttempt);
    }

    if (terminalError) throw terminalError;
    if (!shouldRetry || Date.now() >= deadline) throw lastError;

    onRetry();
    await waitForRetry(Math.min(DIRECTORY_RETRY_DELAY_MS, deadline - Date.now()), signal);
  }

  throw lastError;
}

async function fetchDirectory(signal:AbortSignal,onRetry:()=>void):Promise<DirectoryResponse>{
 const first=await fetchDirectoryWithRetry(`/api/members?paged=1&limit=${DIRECTORY_LIMIT}&page=1&sort=name`,signal,onRetry);
 const items=[...first.items];
 for(let page=2;items.length<first.total;page++){
  const next=await fetchDirectoryWithRetry(`/api/members?paged=1&limit=${DIRECTORY_LIMIT}&page=${page}&sort=name`,signal,onRetry);
  if(!next.items.length)break;
  items.push(...next.items);
 }
 return {...first,items};
}

export default function Home() {
  const [allMembers, setAllMembers] = useState<Member[]>([]);
  const [account, setAccount] = useState<{ email: string; profile: Member | null; role?: string } | null>(null);
  useEffect(() => {
    const api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
    let active = true;
    fetch(`${api}/api/auth/me`, { credentials: "include", cache: "no-store" })
      .then(async (r) => r.ok ? r.json() : null)
      .then(data => { if (active) setAccount(data); })
      .catch(() => { if (active) setAccount(null); });
    return () => { active = false; };
  }, []);
  const [search, setSearch] = useState("");
  const [selectedYear, setSelectedYear] = useState<number | "All">("All");
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [avatarUrls, setAvatarUrls] = useState<Record<string, string>>({});
  const avatarUrlsRef = useRef(new Set<string>());
  const avatarRequest = useRef<AbortController | null>(null);
  const memberRequest = useRef(0);
  useEffect(() => () => {
    avatarRequest.current?.abort();
    for (const url of avatarUrlsRef.current.values()) URL.revokeObjectURL(url);
  }, []);
  const refreshAvatar = useCallback(async (memberId: string, github: string) => {
    avatarRequest.current?.abort();
    const request = new AbortController();
    avatarRequest.current = request;
    try {
      const response = await fetch(`/api/avatar/${encodeURIComponent(github)}`, { cache: "no-store", signal: request.signal });
      if (!response.ok) return;
      const url = URL.createObjectURL(await response.blob());
      if (request.signal.aborted) { URL.revokeObjectURL(url); return; }
      avatarUrlsRef.current.add(url);
      setAvatarUrls(current => ({ ...current, [memberId]: url }));
    } catch {}
    finally { if (avatarRequest.current === request) avatarRequest.current = null; }
  }, []);
  const [activeTab, setActiveTab] = useState<Tab>("directory");
  const codeforcesRatings = useCodeforcesRatings();

  const [years,setYears]=useState<number[]>([]);
  const [technologies,setTechnologies]=useState<string[]>([]);
  const [tech,setTech]=useState("");
  const [platform,setPlatform]=useState<string[]>([]);
  const [sort,setSort]=useState("name");
  const [page,setPage]=useState(1);
  const [loading,setLoading]=useState(true);
  const [retrying,setRetrying]=useState(false);
  const [error,setError]=useState("");
  const [ready,setReady]=useState(false);
  useEffect(()=>{const timer=setTimeout(()=>{const tab=new URLSearchParams(location.search).get('tab');if(tab==='linkedin'||tab==='repositories'||tab==='leaderboard')setActiveTab(tab);setReady(true)},0);return()=>clearTimeout(timer)},[]);
  useEffect(()=>{
   if(!ready)return;
   const controller=new AbortController();
   const snapshot=readPublicSnapshot<DirectoryResponse>(DIRECTORY_CACHE_KEY);
   const startTimer=setTimeout(()=>{
    if(controller.signal.aborted)return;
    if(snapshot){setAllMembers(snapshot.items);setYears(snapshot.years);setTechnologies(snapshot.technologies)}
    void fetchDirectory(controller.signal,()=>setRetrying(true)).then(data=>{
     if(controller.signal.aborted)return;
     setAllMembers(data.items);setYears(data.years);setTechnologies(data.technologies);setError("");
     writePublicSnapshot(DIRECTORY_CACHE_KEY,data);
    }).catch(error=>{
     if(!controller.signal.aborted)setError(error instanceof Error?error.message:'Directory unavailable. Please retry.');
    }).finally(()=>{
     if(!controller.signal.aborted){setLoading(false);setRetrying(false)}
    });
   },0);
   return()=>{clearTimeout(startTimer);controller.abort()};
  },[ready]);
  useEffect(()=>{
   if(!ready)return;
   const url=new URLSearchParams({page:String(page),sort});
   if(search.trim())url.set('search',search.trim());
   if(selectedYear!=='All')url.set('year',String(selectedYear));
   if(tech)url.set('tech',tech);
   if(platform.length)url.set('platform',[...new Set(platform)].join(','));
   url.set('tab',activeTab);
   history.replaceState(null,'',`?${url}`);
  },[ready,search,selectedYear,tech,platform,sort,page,activeTab]);
  const filteredMembers=useMemo(()=>{
   const term=search.trim().toLowerCase();
   const selectedPlatforms=[...new Set([...platform,...(activeTab==='linkedin'?['linkedin']:[])])];
   return allMembers.filter(member=>{
    if(selectedYear!=='All'&&member.year!==selectedYear)return false;
    if(tech&&!member.techStack?.some(tag=>tag.toLowerCase()===tech.toLowerCase()))return false;
    const values:Record<string,string|null|undefined>={github:member.github,linkedin:member.linkedin,leetcode:member.leetcode,codeforces:member.codeforces,portfolio:member.portfolio};
    if(selectedPlatforms.some(value=>!values[value]?.trim()))return false;
    if(term&&!([member.name,member.github,member.leetcode,member.codeforces,...(member.techStack||[])].some(value=>value?.toLowerCase().includes(term))))return false;
    return true;
   }).sort((a,b)=>sort==='batch'?b.year-a.year||a.name.localeCompare(b.name)||(a.id||'').localeCompare(b.id||''):a.name.localeCompare(b.name)||(a.id||'').localeCompare(b.id||''));
  },[allMembers,search,selectedYear,tech,platform,activeTab,sort]);
  const total=filteredMembers.length;
  const pageCount=Math.max(1,Math.ceil(total/60));
  const currentPage=Math.min(page,pageCount);
  const pageMembers=filteredMembers.slice((currentPage-1)*60,currentPage*60);
  const openMember=async(memberId:string)=>{
    const request=++memberRequest.current;
    const cached=allMembers.find(member=>member.id===memberId);
    if(cached){
      setSelectedMember(cached);
      if(cached.github)void refreshAvatar(memberId,cached.github);
    }
    try{
      const api=process.env.NEXT_PUBLIC_API_URL||"http://localhost:4000";
      const response=await fetch(`${api}/api/members/${encodeURIComponent(memberId)}`,{cache:"no-store"});
      if(response.ok){
        const fresh=await response.json() as Member;
        if(fresh.github&&fresh.github!==cached?.github)void refreshAvatar(memberId,fresh.github);
        setAllMembers(current=>current.map(member=>member.id===memberId?fresh:member));
        setSelectedMember(current=>current?.id===memberId?fresh:!cached&&request===memberRequest.current?fresh:current);
      }
    }catch{}
  };
  const closeMember=()=>{memberRequest.current++;setSelectedMember(null)};
  const changeTab=(tab:Tab)=>{
    setActiveTab(tab);
    setSearch("");
    setSelectedYear("All");
    setTech("");
    setPlatform([]);
    setSort("name");
    setPage(1);
  };
  const control="mobile-target min-h-11 sm:min-h-0 border border-[#2B3A52] bg-[#1A2233] px-3 py-2 font-mono text-xs text-[#9AA8C7] transition-colors enabled:cursor-pointer enabled:hover:border-[#5B8CFF] enabled:hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5B8CFF] disabled:cursor-not-allowed disabled:opacity-35";

  return (
    <main className="relative min-h-screen bg-[#121826] sm:overflow-hidden text-[#F1F5FF]">
      <div className="pointer-events-none fixed inset-0 bg-grid" />

      <div className="relative mx-auto max-w-7xl pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))] sm:pl-[max(2rem,env(safe-area-inset-left))] sm:pr-[max(2rem,env(safe-area-inset-right))] sm:py-12">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="mt-0.9 font-mono text-4xl font-bold tracking-tight sm:text-5xl">
              <span>IIITG </span>
              <span className="text-[#8BC5FF]">Index</span>
            </h1>

            <p className="mt-5 max-w-3xl font-mono text-base leading-relaxed text-[#9AA8C7] sm:text-lg">
              a collection of student portfolios & github profiles.{" "}
              <span className="whitespace-nowrap font-semibold text-[#8BC5FF]">
                {allMembers.length?`${total} members`:error?'Directory unavailable':loading?'Loading members…':'0 members'}
              </span>
            </p>
          </div>

          <div className="flex w-full shrink-0 items-center gap-4 text-[#9AA8C7] sm:mt-2 sm:grid sm:w-auto sm:grid-cols-2 sm:gap-x-5 sm:gap-y-2">
            <a
              href="https://discord.gg/FCPj699MQU"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="IIITG Discord"
              className="mobile-target flex min-h-11 min-w-11 items-center justify-center transition-colors sm:min-h-0 sm:min-w-0 hover:text-[#5B8CFF]"
            >
              <FaDiscord size={30} />
            </a>

            <a
              href="https://iiitg.ac.in"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="IIITG Website"
              className="mobile-target flex min-h-11 min-w-11 items-center justify-center transition-colors sm:min-h-0 sm:min-w-0 hover:text-[#5B8CFF]"
            >
              <IIITGLogo className="size-7" />
            </a>

            <a
              href="/dashboard"
              aria-label={account ? "Open my profile" : "Join IIITG Index"}
              className="
                ml-auto sm:col-span-2 sm:ml-0 sm:mt-2
                flex items-center justify-center gap-2
                border border-[#2B3A52]
                px-3 py-2
                font-mono text-xs
                text-[#9AA8C7]
                transition-colors
                hover:border-[#5B8CFF]
                hover:text-[#F1F5FF]
              "
            >
              {account ? (
                <>
                  {account.profile?.github ? (
                    <Image
                      width={32}
                      height={32}
                      unoptimized
                      src={`https://github.com/${encodeURIComponent(account.profile.github)}.png?size=80`}
                      alt="Your profile"
                      className="size-8 rounded-full border border-[#5B8CFF] object-cover"
                    />
                  ) : (
                    <span className="flex size-8 items-center justify-center rounded-full border border-[#5B8CFF] bg-[#20314D] text-[#8BC5FF]">
                      {(account.profile?.name || account.email).charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span>{account.profile ? "Profile" : "Complete profile"}</span>
                </>
              ) : (
                <><FaUserPlus size={30} /><span>Join</span></>
              )}
            </a>
          </div>
        </div>

        <div className="mt-10 h-px w-full bg-[#2B3A52]" />

        <div className="mt-8 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {([
            {tab:'directory',label:'Directory',Icon:Users,active:'border-[#5B8CFF] bg-[#20314D] text-[#8BC5FF]',inactive:'hover:border-[#5B8CFF] hover:bg-[#20314D] hover:text-[#8BC5FF]'},
            {tab:'leaderboard',label:'Leaderboard',Icon:Trophy,active:'border-[#FFA116] bg-[#2E2412] text-[#FFD18A]',inactive:'hover:border-[#FFA116] hover:bg-[#2E2412] hover:text-[#FFD18A]'},
            {tab:'repositories',label:'Repositories',Icon:GitFork,active:'border-[#62D6A7] bg-[#142D28] text-[#A2F0CF]',inactive:'hover:border-[#62D6A7] hover:bg-[#142D28] hover:text-[#A2F0CF]'},
            {tab:'linkedin',label:'LinkedIn',Icon:FaLinkedin,active:'border-[#38BDF8] bg-[#102D42] text-[#8CDEFF]',inactive:'hover:border-[#38BDF8] hover:bg-[#102D42] hover:text-[#8CDEFF]'}
          ] as const).map(({tab,label,Icon,active,inactive})=><button key={tab} aria-pressed={activeTab===tab} onMouseEnter={()=>{if(tab==='repositories')void loadRepositories().catch(()=>{})}} onFocus={()=>{if(tab==='repositories')void loadRepositories().catch(()=>{})}} onClick={()=>changeTab(tab)} className={`mobile-target flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 border px-2.5 sm:min-h-0 py-2.5 font-mono text-xs font-semibold transition-colors sm:gap-2 sm:px-5 sm:text-sm duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current ${activeTab===tab?active:`border-[#2B3A52] text-[#9AA8C7] ${inactive}`}`}><Icon size={14}/>{label}</button>)}
        </div>

        {activeTab === "directory" || activeTab === "linkedin" ? (
          <>
            <div className="mt-10 grid min-w-0 grid-cols-2 items-stretch gap-3 lg:flex lg:flex-nowrap lg:items-center">
              <SearchBar className="col-span-2 w-full lg:col-span-1 lg:w-[53.333%] lg:flex-none" value={search} onChange={v=>{setSearch(v);setPage(1)}} />
              <MemberFilters
                technologies={technologies}
                technology={tech}
                onTechnologyChange={value=>{setTech(value);setPage(1)}}
                sort={sort}
                onSortChange={value=>{setSort(value);setPage(1)}}
              />
            </div>
            {activeTab==='directory'?<ProfileFilters
              selectedPlatforms={platform}
              onPlatformsChange={value=>{setPlatform(value);setPage(1)}}
            />:null}
            <YearFilter members={allMembers} availableYears={years} value={selectedYear} onChange={v=>{setSelectedYear(v);setPage(1)}} />

            {error&&!allMembers.length?<p role="alert" className="mt-6 font-mono text-sm text-[#E0A35B]">{error}</p>:loading&&!allMembers.length?<p role="status" className="mt-6 font-mono text-sm text-[#9AA8C7]">{retrying?"Backend is waking up. Retrying automatically…":"Loading members..."}</p>:<>
            {error&&allMembers.length>0?<p role="alert" className="mt-4 font-mono text-sm text-[#E0A35B]">{error} Showing the last available results.</p>:null}
            {loading&&allMembers.length>0?<p role="status" className="mt-3 font-mono text-xs text-[#6E7F9E]">{retrying?"Showing saved directory while reconnecting…":"Showing saved directory while updating…"}</p>:null}
            {!total&&<p className="mt-8 font-mono text-[#9AA8C7]">No members match these filters.</p>}
            {activeTab==='linkedin'?<section aria-label="LinkedIn directory" className="mt-10 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">{pageMembers.map(m=><article key={m.id} className="flex gap-4 border border-[#2B3A52] bg-[#1A2233] p-5 font-mono"><Image unoptimized src={m.github?`https://github.com/${encodeURIComponent(m.github)}.png?size=80`:'/favicon.ico'} alt="" width={48} height={48} className="size-12 shrink-0 border border-[#2B3A52]"/><div className="min-w-0"><h2 className="truncate text-base font-semibold">{m.id?<button type="button" onClick={()=>void openMember(m.id!)} className="cursor-pointer text-left transition-colors hover:text-[#8BC5FF]">{m.name}</button>:m.name}</h2><p className="text-sm text-[#9AA8C7]">Batch {m.year}</p><a href={m.linkedin!} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center border border-[#2B3A52] sm:min-h-0 px-3 py-2 text-sm text-[#8CDEFF] transition-colors hover:border-[#38BDF8] hover:bg-[#102D42] focus-visible:outline-2 focus-visible:outline-[#38BDF8]">Open LinkedIn</a></div></article>)}</section>:<MemberGrid members={pageMembers} avatarUrls={avatarUrls} onMemberClick={member=>{if(member.id)void openMember(member.id)}} codeforcesRatings={codeforcesRatings}/>}
            <div className="mt-6 flex flex-wrap items-center gap-4 font-mono text-xs text-[#9AA8C7]"><button className={control} disabled={currentPage===1} onClick={()=>setPage(p=>Math.max(1,p-1))}>Previous</button><span aria-live="polite">{resultRange(currentPage,60,total)}<span className="ml-3 text-[#6E7F9E]">Page {currentPage} of {pageCount}</span></span><button className={control} disabled={currentPage>=pageCount} onClick={()=>setPage(p=>Math.min(pageCount,p+1))}>Next</button></div></>}

          </>
        ) : activeTab === 'repositories' ? <Repositories years={years} account={account} onMemberClick={memberId=>void openMember(memberId)}/> : (
          <Leaderboard years={years} />
        )}

        {selectedMember && (
          <MemberDashboard
            key={selectedMember.github}
            member={selectedMember}
            avatarUrl={selectedMember.id ? avatarUrls[selectedMember.id] : undefined}
            onClose={closeMember}
          />
        )}
      </div>
    </main>
  );
}
