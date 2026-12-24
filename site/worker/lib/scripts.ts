// The scripts a page asks for only when it needs them, beside the one inline script every page has: the sun's on a home's page
// (lib/sun-client.ts), that of the page of its rooms (map/rooms-client.ts), the sun map's (map/sun-tab.ts), and the one that builds its houses
// beside it (map/ground-work.ts).
// Each is named by what is in it (lib/named.ts), says nothing of anyone, and is served to whoever is signed in (index.ts).

import { WORKER } from '../map/ground-work.ts';
import { ROOMS_SCRIPT } from '../map/rooms-client.ts';
import { MAP_SUN } from '../map/sun-tab.ts';
import { served } from './named.ts';
import { SUN_SCRIPT } from './sun-client.ts';

const FILES = [SUN_SCRIPT, ROOMS_SCRIPT, MAP_SUN, WORKER];
/** The script at an address, or null when it is not one of these. */
export const scriptFile = (path: string): Response | null => served(path, FILES);

/** In every page's one script: a file is asked for once the page holds what it is for, by the page's own nonce. The map's is wanted once
 *  the map shows the sun ('sunmap': its switch was pressed, map/place-client.ts); one that does not come leaves the switch's own link.
 *  Without its script the page of rooms looks whole and does nothing: that one is asked for again, each time after twice as long. */
export const LOADER = `(()=>{const n=document.currentScript&&document.currentScript.nonce,asked={};let soon=1500;const load=(src,no)=>{if(asked[src])return;asked[src]=1;
const s=document.createElement('script');s.nonce=n;s.src=src;s.onerror=()=>{asked[src]=0;s.remove();if(no)no()};document.head.append(s)};
const want=e=>{if(document.querySelector('[data-sun]'))load('${SUN_SCRIPT.path}');if(document.querySelector('[data-rooms]'))load('${ROOMS_SCRIPT.path}',()=>setTimeout(want,soon=Math.min(60000,soon*2)));if(document.querySelector('.tm.insun'))load('${MAP_SUN.path}',e&&e.type==='sunmap'&&e.detail?()=>{
fetch('${MAP_SUN.path}',{method:'HEAD',cache:'no-store'}).then(()=>{location.href=e.detail},()=>{document.dispatchEvent(new Event('sunless'))})}:0)};
want();['shown','listed','sunmap'].forEach(k=>document.addEventListener(k,want))})();`;
