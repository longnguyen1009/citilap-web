'use client';

import {useEffect} from 'react';
import {usePathname,useRouter} from 'next/navigation';

const POLL_INTERVAL_MS = 300_000; // 5 minutes (only when tab is visible)
const FOCUS_THROTTLE_MS = 60_000; // 60 seconds minimum between focus/visibility checks

export default function PublicPriceRefresh({nextChange,serverTime,version}:{nextChange:number|null;serverTime:number;version:string}) {
  const router=useRouter(),pathname=usePathname();
  useEffect(()=>{
    if (/^\/(checkout|cart|profile|order-tracking)(\/|$)/.test(pathname)) return;
    const controller = new AbortController();
    let token = version, pending = false, lastCheck = Date.now();
    let boundary: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (next: number | null, now: number) => {
      clearTimeout(boundary);
      if (next !== null) {
        // Add 0-5s jitter so all open tabs do not stampede at the exact campaign boundary.
        const jitter = Math.floor(Math.random() * 5000);
        boundary = setTimeout(() => void check(true), Math.max(500, Math.min(next - now + 500 + jitter, 2147483647)));
      }
    };
    const check = async (force = false) => {
      if (pending || document.visibilityState !== 'visible' || !navigator.onLine || (!force && Date.now()-lastCheck < FOCUS_THROTTLE_MS)) return;
      pending = true;
      lastCheck = Date.now();
      try {
        const response = await fetch('/api/catalog-version', { signal: controller.signal });
        if (!response.ok) return;
        const state = await response.json();
        if (controller.signal.aborted || typeof state.token !== 'string' || !Number.isFinite(state.serverTime) || (state.nextChange !== null && !Number.isFinite(state.nextChange))) return;
        schedule(state.nextChange, state.serverTime);
        // Empty token = server could not read catalog state at render time; adopt without refreshing.
        if (!token) { token = state.token; return; }
        if (state.token !== token) {
          token = state.token;
          clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => {
            if (controller.signal.aborted) return;
            router.refresh();
            window.dispatchEvent(new Event('citilap:price-refresh'));
          }, Math.floor(Math.random() * 2500));
        }
      } catch { /* Keep the page usable offline; retry on the next check. */ }
      finally { pending = false; }
    };
    const wake = () => void check();
    const interval = setInterval(wake, POLL_INTERVAL_MS);
    schedule(nextChange, serverTime);
    window.addEventListener('focus',wake);
    window.addEventListener('online',wake);
    document.addEventListener('visibilitychange',wake);
    return()=>{controller.abort();clearInterval(interval);clearTimeout(boundary);clearTimeout(refreshTimer);window.removeEventListener('focus',wake);window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake);};
  },[pathname,router,nextChange,serverTime,version]);
  return null;
}
