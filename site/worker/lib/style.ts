// The one stylesheet, inlined into every page. Phone first: a list, a bottom tab bar, sheets
// from the bottom. From 960 px: a rail, the list and the selected home side by side, as Mail.

import { BUILDING_CSS, SAME_CSS } from './same-style.ts';

export const CSS = `
:root{--ink:#14181f;--soft:#5d6673;--faint:#687080;--line:#e7e9ed;--bg:#fff;--wash:#f5f6f8;--raise:#fff;--sel:#e9eef6;
--blue:#1f5fbf;--green:#167a48;--amber:#9a5b00;--red:#b3261e;--add:#e7f4ec;--del:#fbeceb;--veil:rgba(14,18,24,.32);
--tabs:calc(56px + env(safe-area-inset-bottom));color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--ink:#e9ebef;--soft:#a5adb9;--faint:#8b94a1;--line:#262a31;--bg:#0f1115;--wash:#1a1d23;
--raise:#24282f;--sel:#1d2738;--blue:#7eaaf2;--green:#58c78f;--amber:#e3ab52;--red:#f0a19b;--add:#15281d;--del:#2e1a19;--veil:rgba(0,0,0,.55)}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;background:var(--bg);-webkit-tap-highlight-color:transparent}
/* Dynamic Type: on an iPhone the root takes the body size from the text-size setting (17 pt
   by default) and everything is sized in rem from it. Elsewhere the root stays at 16 px. Not
   on a Mac, whose body style is 13 pt. */
@supports (font:-apple-system-body){@media (pointer:coarse){html{font:-apple-system-body}}}
body{margin:0;font:1rem/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
a{color:inherit;text-decoration:none}
button,input,select,textarea{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--blue);outline-offset:2px;border-radius:6px}
h1,h2,h3,h4,p{margin:0}
.soft{color:var(--soft)}.faint{color:var(--faint)}
.vh{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.t{font-weight:600}.t.opportunity{color:var(--green)}.t.maybe{color:var(--amber)}.t.no,.t.none{color:var(--faint)}
.state{font-weight:600;color:var(--amber)}.state.gone{color:var(--red)}
.mine{color:var(--blue);font-weight:500}

/* buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 16px;border-radius:10px;border:0;background:var(--ink);color:var(--bg);font-weight:600;cursor:pointer}
.btn.quiet{background:var(--wash);color:var(--ink)}
.btn.line{background:none;border:1px solid var(--line);color:var(--ink)}
.link{background:none;border:0;padding:0;color:var(--blue);cursor:pointer}
input[type=text],input[type=email],input[type=password],input[type=number],select,textarea{border:1px solid var(--line);border-radius:10px;background:var(--wash);padding:10px 12px;min-height:44px;width:100%}
textarea{resize:vertical;display:block}

/* the tab bar on a phone */
.tabs{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;height:var(--tabs);border-top:1px solid var(--line);background:var(--bg);padding:4px calc(2px + env(safe-area-inset-right)) env(safe-area-inset-bottom) calc(2px + env(safe-area-inset-left))}
.tabs a{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:0;font-size:10.5px;color:var(--soft);min-width:0}
.tabs a span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.tabs a.on{color:var(--blue)}
.tabs .brand,.tabs .out{display:none}
body.nav .main{padding-bottom:var(--tabs);padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)}

/* the list screens */
.split{display:block}
.detail{display:none}
body.detail-open .list{display:none}
body.detail-open .detail{display:block}
.head{padding:14px 16px 6px}
.head h1,.title{font-size:calc(.875rem + 15px);line-height:1.15;letter-spacing:-.02em;font-weight:700;overflow-wrap:break-word}
.head p{margin-top:2px;color:var(--soft);font-size:.8125rem}
/* for someone in two or more house hunts: the h1's second line says whose homes;
   the notice after a switch, then the switch, follow it in the order they are read, and wrap under it,
   whole, when they do not fit beside it. The list's own switch is a phone's; a computer's is the rail's. */
.head.hunted{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:.5rem .75rem}
.head.hunted h1{flex:0 1 auto;min-width:0}
.whose{display:block;margin-top:.1875rem;font-size:1.0625rem;line-height:1.3;letter-spacing:-.005em;font-weight:600;color:var(--ink)}
.head .switched{flex:1 0 100%;margin-top:0;font-size:.9375rem;line-height:1.35;color:var(--ink)}
.switch{flex:0 1 auto;display:flex;max-width:100%}
.switch button,.switch>a{display:inline-flex;flex-wrap:wrap;align-items:center;gap:.25rem .5rem;min-height:2.75rem;max-width:100%;padding:.375rem .75rem;border-radius:.75rem;border:1px solid var(--line);background:var(--bg);color:var(--ink);font-size:.9375rem;font-weight:600;line-height:1.25;text-align:left;overflow-wrap:anywhere;cursor:pointer}
.switch .cnt,.group.hunts .cnt{display:inline-block;min-width:1.7em;padding:.15em .45em;border-radius:1em;background:var(--red);color:var(--bg);font-size:.8125rem;font-weight:600;line-height:1.2;text-align:center}
.tabs .rh{display:none}
/* The switch page's rows, and the rail's for three hunts or more:
   Settings' rows, each at least 3.5rem (56px at the default size) and growing as its words wrap, over
   .group .item's fixed 56px; the one shown highlighted as on the rail, its name semibold, "Showing now"
   in ink where a count would be. */
.group.hunts{list-style:none;padding:0}
.group.hunts li:first-child .item{border-top:1px solid var(--line)}
.group.hunts .item{flex-wrap:wrap;gap:.25rem .75rem;min-height:3.5rem;padding:.5rem min(.75rem,3vw)}
.group.hunts .item .txt{flex:1 1 9em;min-width:0;overflow-wrap:anywhere}
.group.hunts .item .txt+*{margin-left:auto}
.group.hunts b{font-weight:600}
.group.hunts .on .item{background:var(--sel)}
.group.hunts .now{color:var(--ink);font-size:.8125rem;font-weight:600}
.group.hunts .cnt{flex:none}
.filters{padding:6px 0 0}

/* verdict quick filters: a segmented control that takes several */
.seg{display:flex;gap:2px;margin:4px 16px 0;padding:3px;border-radius:10px;background:var(--wash)}
.seg a{position:relative;flex:1;display:flex;align-items:center;justify-content:center;gap:5px;min-height:38px;padding:0 6px;border-radius:8px;font-size:.8438rem;font-weight:500;color:var(--soft);white-space:nowrap}
.seg a .n{font-size:.75rem;color:var(--faint);font-weight:400}
.seg a.on{background:var(--raise);color:var(--ink);box-shadow:0 1px 2px rgba(20,24,31,.12)}
.seg a.on.opportunity{color:var(--green)}.seg a.on.maybe{color:var(--amber)}
/* a tap target is 44 px tall, whatever the control looks like */
.seg a::after,.dd>summary::after,.chip::after,.unset::after{content:"";position:absolute;inset:-4px 0}
.seg a::after{inset:-3px 0}

/* the dropdown buttons */
.bar{display:flex;gap:6px;overflow-x:auto;padding:10px 16px 2px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.bar::-webkit-scrollbar{display:none}
.dd{flex:none}
.dd>summary{position:relative;list-style:none;display:flex;align-items:center;gap:6px;min-height:44px;padding:0 12px;border:1px solid var(--line);border-radius:999px;font-size:.8438rem;color:var(--ink);cursor:pointer;white-space:nowrap;user-select:none}
.dd>summary::-webkit-details-marker{display:none}
.dd>summary svg{color:var(--faint)}
.dd.set>summary{border-color:var(--ink);background:var(--ink);color:var(--bg)}
.dd.set>summary svg{color:inherit}
.pill{flex:none;display:flex;align-items:stretch;border-radius:999px;background:var(--ink)}
.pill .dd>summary{padding-right:2px}.pill .dd>summary>svg{display:none}
.unset{position:relative;display:flex;align-items:center;padding:0 12px 0 6px;color:var(--bg);opacity:.75}
@media (hover:hover){.unset:hover{opacity:1}}
.dd>summary .n{display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--bg);color:var(--ink);font-size:.7188rem;font-weight:600}
.dd[open]>summary::before{content:"";position:fixed;inset:0;z-index:40;background:var(--veil);cursor:default}
@keyframes sheet{from{transform:translateY(100%)}}@keyframes veil{from{opacity:0}}@keyframes pop{from{opacity:0;transform:translateY(-4px)}}
.dd[open]>.panel{animation:sheet .25s cubic-bezier(.32,.72,0,1)}
.dd[open]>summary::before{animation:veil .25s ease-out}
.panel{position:fixed;left:0;right:0;bottom:0;z-index:41;max-height:86dvh;overflow-y:auto;overscroll-behavior:contain;background:var(--bg);border-radius:16px 16px 0 0;padding:6px calc(16px + env(safe-area-inset-right)) calc(14px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));box-shadow:0 -8px 30px rgba(0,0,0,.16)}
.panel::before{content:"";display:block;width:36px;height:5px;border-radius:3px;background:var(--line);margin:0 auto 10px}
.panel h3{font-size:1.0625rem;font-weight:600;margin:0 0 10px}
.panel h4{font-size:.8125rem;font-weight:600;color:var(--soft);margin:16px 0 8px}
.panel h3+h4{margin-top:4px}
.act{position:sticky;bottom:calc(-14px - env(safe-area-inset-bottom));display:flex;align-items:center;justify-content:space-between;gap:12px;margin:16px -16px 0;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:var(--bg);border-top:1px solid var(--line)}
.act a{color:var(--blue);display:inline-flex;align-items:center;min-height:44px}
.opts{display:flex;flex-wrap:wrap;gap:6px}
.opt{position:relative}
.opt input{position:absolute;opacity:0;width:1px;height:1px}
.opt>span{display:flex;align-items:center;min-height:44px;padding:0 14px;border:1px solid var(--line);border-radius:999px;font-size:.875rem;cursor:pointer}
/* "How far from School, up to": a group a place with a limit, its legend as the
   sheet's headings are, never wider than the sheet. */
.howfar{min-width:0;margin:0;padding:0;border:0}
.howfar legend{padding:0}.howfar legend h4{margin:16px 0 8px;font-size:.8125rem;font-weight:600;color:var(--soft)}
.hint.lead{margin:0 0 4px;color:var(--ink)}
.opt input:checked+span{background:var(--ink);border-color:var(--ink);color:var(--bg)}
.opt input:focus-visible+span{outline:2px solid var(--blue);outline-offset:2px}
.checks{display:grid}
.check{display:flex;align-items:center;gap:12px;min-height:44px;border-bottom:1px solid var(--line);cursor:pointer}
.check input{width:20px;height:20px;margin:0;accent-color:var(--ink)}
.check .n{margin-left:auto;color:var(--faint);font-size:.8125rem}
.range{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.range label{display:grid;gap:4px;font-size:.8125rem;color:var(--soft)}

/* active filters */
.chips{display:flex;flex-wrap:wrap;gap:6px;padding:10px 16px 0}
.chip{position:relative;display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 10px 0 12px;border-radius:999px;background:var(--sel);color:var(--ink);font-size:.8125rem}
.chip svg{color:var(--soft)}
.chips{row-gap:8px}
.count .clear{position:relative;margin-left:12px;color:var(--blue)}
.count .clear::after{content:"";position:absolute;inset:-14px -6px}

/* the count and the sort */
.count{position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px 8px;border-bottom:1px solid var(--line);font-size:.8125rem;color:var(--soft)}
.count .dd>summary{border:0;padding:0 2px 0 8px;color:var(--blue);font-size:.8125rem}
.dd.sort>summary{white-space:normal}
.count .dd>summary svg{color:var(--blue)}
.unknown{padding:8px 16px;font-size:.7812rem;color:var(--soft);background:var(--wash);border-bottom:1px solid var(--line)}
.sorts a{display:flex;align-items:center;justify-content:space-between;min-height:44px;border-bottom:1px solid var(--line)}
.sorts a.on{font-weight:600;color:var(--blue)}
/* a list being put in place (lib/html.ts LIVE): its rows wait, dimmed, after a moment */
.split>.list[aria-busy=true] .rows,.split>.list[aria-busy=true] .more,.split>.list[aria-busy=true] .empty{opacity:.5;transition:opacity .2s .12s}

/* since you last looked */
.since{padding:14px 16px 6px;border-bottom:1px solid var(--line)}
.since h2{font-size:.8125rem;font-weight:600;color:var(--soft);margin-bottom:4px}
.since li{padding:6px 0;font-size:.875rem}
.since li a{font-weight:600}
.since li span{color:var(--soft)}
ul,ol{margin:0;padding:0;list-style:none}

/* a row */
.rows{margin:0}
.row{border-bottom:1px solid var(--line)}
.row>a{display:grid;grid-template-columns:72px minmax(0,1fr);gap:12px;padding:12px 16px}
.row.sel>a{background:var(--sel)}
.row>a:active{background:var(--wash)}
.ph{display:block;width:72px;height:72px;border-radius:8px;background:var(--wash);overflow:hidden}
.ph img{width:100%;height:100%;object-fit:cover;display:block}
/* a row's title: the street's name gives way, with "…"; its number is kept whole, and kept with it:
   a quarter of a space from its street, a clear gap from the price, so a cut street's number never
   reads as a figure beside the price ("Rij… 56 € 375.000") */
.top{display:flex;justify-content:space-between;align-items:baseline;gap:16px;font-weight:600}
.top .street{display:flex;min-width:0;overflow:hidden;white-space:nowrap}
.top .sn{min-width:0;overflow:hidden;text-overflow:ellipsis}
.top .hn{flex:none;margin-left:.25em}
.price{white-space:nowrap;font-variant-numeric:tabular-nums}
.gone .price{color:var(--faint);text-decoration:line-through}
.facts{display:block;color:var(--soft);font-size:.8125rem;margin-top:1px}
.facts>span+span::before{content:", "}
.facts .state::before,.facts .mine::before{font-weight:400;color:var(--soft)}
.why{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:.875rem;line-height:1.35;color:var(--ink);margin-top:4px}
.tier{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:7px;vertical-align:1px;background:var(--faint)}
.tier.opportunity{background:var(--green)}.tier.maybe{background:var(--amber)}.tier.none{background:none;box-shadow:inset 0 0 0 1.5px var(--faint)}
.empty{padding:40px 16px;color:var(--soft);text-align:center}
.more{display:flex;justify-content:center;gap:24px;padding:16px}
.more a{color:var(--blue);min-height:44px;display:inline-flex;align-items:center}

/* one home */
.back{display:inline-flex;align-items:center;gap:2px;min-height:44px;padding:0 16px 0 10px;color:var(--blue);font-size:.9375rem}
.back svg{flex:none}
.strip{display:flex;gap:6px;overflow-x:auto;padding:4px 16px;scrollbar-width:none;scroll-snap-type:x mandatory}
.strip::-webkit-scrollbar{display:none}
.strip img{height:230px;aspect-ratio:4/3;object-fit:cover;border-radius:10px;flex:none;background:var(--wash);scroll-snap-align:start}
.d{padding:6px 16px 24px;max-width:760px}
.d h1{font-size:1.5rem;line-height:1.2;letter-spacing:-.02em;font-weight:700;margin-top:10px}
.d .sub{color:var(--soft);margin-top:2px}
.d .big{font-size:1.375rem;font-weight:700;margin-top:10px}
.d .was{font-size:.8125rem;font-weight:400;color:var(--soft);margin-left:8px}
.d .note-mail{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--wash);color:var(--soft);font-size:.875rem}
dl{display:grid;grid-template-columns:1fr;gap:0 24px;margin:14px 0 0;border-top:1px solid var(--line)}
dl div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--line);font-size:.875rem}
dt{color:var(--soft)}dd{margin:0;font-weight:500;text-align:right}
dd.faint{font-weight:400}
.d h2{font-size:.8125rem;color:var(--soft);font-weight:600;margin:24px 0 6px}
.verdict{background:var(--wash);border-radius:12px;padding:14px}
.verdict .t{font-size:.9375rem}.verdict .score{color:var(--soft);font-size:.8125rem;margin-left:6px}
.verdict p{margin-top:6px}
.d ul li{padding:9px 0;border-bottom:1px solid var(--line);font-size:.875rem}
.d ul li time,.d ul li .faint{color:var(--faint);font-size:.8125rem}
.d ul.src a{color:var(--blue);display:inline-flex;align-items:center;min-height:44px}
.d ul.src li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;padding:0}
.d details.desc summary{cursor:pointer;color:var(--blue);min-height:44px;display:flex;align-items:center}
.d details.desc p{white-space:pre-line;font-size:.875rem;color:var(--soft)}
.status{display:flex;gap:8px;align-items:center;margin-top:14px}
.status label{flex:1;display:flex;align-items:center;gap:10px;font-size:.875rem;color:var(--soft)}
.status select{flex:1;width:auto}
form[data-auto].js .btn{display:none}
.react{position:sticky;bottom:0;z-index:5;display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:20px -16px 0;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:var(--bg);border-top:1px solid var(--line)}
body.nav .react{bottom:var(--tabs);padding-bottom:10px}
.react textarea{grid-column:1/-1;min-height:44px;height:44px;resize:none;line-height:1.4}
.react .btn{min-height:46px}

/* calibrate, preferences, health */
.page{padding:14px 16px 32px;max-width:760px}
.page .lead{color:var(--soft);margin-top:4px}
.calhead{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:14px 16px 4px}
.calhead .btn{min-height:44px}
.finish{margin:32px 16px 40px;padding:16px;border-radius:12px;border:1px solid var(--line);max-width:728px}
.finish h2{font-size:.9375rem;font-weight:600}
.finish p{color:var(--soft);font-size:.875rem;margin:4px 0 12px}
.prop{padding:16px 0;border-bottom:1px solid var(--line)}
.prop .meta{font-size:.8125rem;color:var(--soft)}
.prop .why{display:block;-webkit-line-clamp:none;font-size:.9375rem;color:var(--ink);margin:6px 0 10px}
.diff{border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:.875rem}
.diff div{padding:6px 12px;white-space:pre-wrap;overflow-wrap:anywhere}
.diff .add{background:var(--add)}.diff .del{background:var(--del);color:var(--soft)}
.prop form{display:flex;gap:8px;margin-top:12px}
.run{margin-top:24px}
.run h2{font-size:.8125rem;font-weight:600;color:var(--soft);margin-bottom:6px}
table{border-collapse:collapse;width:100%;font-size:.875rem}
/* a table wider than a phone scrolls within its own box, never the page (Health at 393 px) */
.tbox{overflow-x:auto;-webkit-overflow-scrolling:touch}
td{border-bottom:1px solid var(--line);padding:9px 8px 9px 0;vertical-align:top}
td:last-child{padding-right:0}
td small{display:block;color:var(--faint);font-size:.7812rem}
tr.bad td:nth-child(2){color:var(--red);font-weight:600}
td.num{white-space:nowrap}
.bye{margin-top:32px}

/* login */
body.bare .main{min-height:100dvh;display:grid;place-items:center;padding:24px 16px}
.login{width:100%;max-width:320px;display:grid;gap:12px}
.login h1{font-size:1.75rem;letter-spacing:-.02em;font-weight:700;margin-bottom:8px}
.login label{display:grid;gap:6px;font-size:.8125rem;color:var(--soft)}
.login .bad{color:var(--red);font-size:.875rem}
/* signing in by email (signin.ts): sentences, not a word, so the heading is smaller, and a long address wraps */
.signin{gap:14px}
.signin .site{font-weight:700;font-size:1.0625rem;letter-spacing:-.02em}
.signin h1{font-size:1.375rem;line-height:1.25;letter-spacing:-.01em;margin-bottom:0}
.signin h1 b{overflow-wrap:anywhere}
.signin form{display:grid;gap:12px}
.signin .field{display:grid;gap:6px}
.signin .field small{font-size:.8125rem}
.signin .ways{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px}
.signin .ways form{display:contents}
.signin .ways a{color:var(--blue)}

@media (min-width:960px){
 body{font-size:.9375rem}
 body.nav{display:grid;grid-template-columns:216px minmax(0,1fr)}
 body.nav .main{padding-bottom:0;min-width:0}
 .tabs{position:sticky;top:0;bottom:auto;height:100vh;overflow-y:auto;overscroll-behavior:contain;flex-direction:column;gap:2px;border-top:0;border-right:1px solid var(--line);padding:18px 10px;background:var(--wash)}
 .tabs .brand{display:block;font-weight:700;font-size:1.0625rem;letter-spacing:-.02em;padding:0 10px 14px}
 .head .switch{display:none}
 .tabs .rh{display:grid;gap:.5rem;margin:0 0 .875rem;padding:.75rem;border-radius:.75rem;background:var(--bg);border:1px solid var(--line)}
 .tabs .rh p{font-size:.9375rem;font-weight:600;color:var(--ink)}
 .tabs .rh .switch button{width:100%;flex-wrap:nowrap;justify-content:space-between;font-size:.875rem}
 .tabs .rh .group{margin:0;max-width:none}
 .tabs .rh .group.hunts .item{min-height:2.75rem;padding:.375rem .5rem;border:0;border-radius:.5rem;font-size:.875rem}
 .tabs .rh .group.hunts .item small{font-size:.75rem}
 .tabs .rh .group.hunts .item .txt{flex-basis:6em}
 .tabs a{flex:none;flex-direction:row;justify-content:flex-start;gap:10px;font-size:.875rem;padding:8px 10px;border-radius:8px;color:var(--ink)}
 .tabs a:hover{background:var(--line)}
 .tabs a.on{background:var(--sel);color:var(--blue)}
 .tabs .out{display:block;margin-top:auto;padding:8px 10px}
 .tabs .out .link{color:var(--soft);font-size:.8125rem}
 .split{display:grid;grid-template-columns:420px minmax(0,1fr);height:100vh}
 .split>.list,.split>.detail{display:block!important;position:relative;overflow-y:auto;height:100vh}
 .split>.list{border-right:1px solid var(--line)}
 .head h1{font-size:1.375rem}
 .filters{position:relative}
 .bar{flex-wrap:wrap;overflow:visible;row-gap:8px}
 .dd>summary:hover{border-color:var(--faint)}
 .dd.set>summary:hover{border-color:var(--ink)}
 .dd[open]>summary::before{background:none}
 .dd[open]>.panel{animation:pop .16s ease-out}
 .panel{position:absolute;left:16px;right:16px;bottom:auto;top:auto;margin-top:6px;max-height:min(70vh,560px);border-radius:12px;border:1px solid var(--line);padding:14px 16px 14px;box-shadow:0 12px 32px rgba(0,0,0,.14)}
 .panel::before{display:none}
 .act{bottom:-14px;padding:12px 16px}
 .count .panel{left:auto;right:16px;width:260px;top:100%}
 .split .detail .back{display:none}
 .strip{padding:16px 24px 4px}
 body.calibrating .react{position:sticky;bottom:0;padding:12px 0;background:var(--bg);border-top:1px solid var(--line)}
 .strip img{height:300px}
 .d{padding:6px 24px 40px}
 dl{grid-template-columns:1fr 1fr}
 .react,body.nav .react{position:static;margin:20px 0 0;padding:0;border:0;grid-template-columns:1fr auto auto;align-items:start}
 .react textarea{grid-column:auto}
 .page{padding:28px 32px 40px}
 .calhead{padding:28px 24px 4px;max-width:760px}
 .finish{margin:32px 24px 40px}
 .empty.pick{display:grid;place-items:center;height:100%;color:var(--faint)}
}
@media (prefers-reduced-motion:reduce){.dd[open]>.panel,.dd[open]>summary::before{animation:none!important}}
@media (min-width:960px) and (max-width:1180px){.split{grid-template-columns:380px minmax(0,1fr)}}

/* ---- the home screen, the home's page, Settings ---- */
/* the home screen: today's find */
.calm{padding:12px 16px 14px;border-bottom:1px solid var(--line)}
.calm p{font-size:.9375rem}
.task{display:flex;align-items:center;gap:12px;min-height:52px;padding:8px 16px;background:var(--wash);border-bottom:1px solid var(--line)}
.task .txt{flex:1;min-width:0}
.task b{font-weight:600}
.task small{display:block;color:var(--soft);font-size:.8125rem}
.task svg,.group .item svg{color:var(--faint);flex:none}
.meter{display:block;max-width:200px;height:4px;border-radius:2px;background:var(--line);margin-top:6px;overflow:hidden}
.meter i{display:block;height:100%;background:var(--blue)}
.sect{display:flex;justify-content:space-between;align-items:baseline;padding:20px 16px 6px;border-bottom:1px solid var(--line);font-size:.8125rem;font-weight:600;color:var(--soft)}
.sect span{font-weight:400}

/* the home's page: on a phone a short strip of photos side by side, each with its count */
.hero{position:relative;display:flex;gap:6px;overflow-x:auto;padding:0 16px;scroll-padding:0 16px;scroll-snap-type:x mandatory;scrollbar-width:none;overscroll-behavior-x:contain}
.hero::-webkit-scrollbar{display:none}
.hero>a{position:relative;flex:none;width:200px;height:150px;border-radius:10px;overflow:hidden;background:var(--wash);scroll-snap-align:start}
.hero img{display:block;width:100%;height:100%;object-fit:cover}
.hero .count{position:absolute;right:8px;bottom:8px;padding:3px 9px;border-radius:999px;background:rgba(14,18,24,.62);color:#fff;font-size:.8125rem;font-weight:500}
.hero .alls{display:none}
.viewer{position:fixed;inset:0;z-index:60;display:none;flex-direction:column;background:#000;color:#fff}
.viewer:target,.viewer:has(:target){display:flex}
.viewer .vt{display:flex;justify-content:space-between;align-items:center;padding:calc(6px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right)) 6px calc(16px + env(safe-area-inset-left));font-size:.9375rem;color:#c9ccd1}
.viewer .vt a{color:#fff;font-weight:600;min-height:44px;display:inline-flex;align-items:center}
.viewer .vt span:last-child{min-width:40px}
.viewer .slides{flex:1;display:flex;overflow-x:auto;overscroll-behavior:contain;scroll-snap-type:x mandatory;scrollbar-width:none}
.viewer .slides::-webkit-scrollbar{display:none}
.viewer figure{flex:none;width:100%;margin:0;display:flex;flex-direction:column;justify-content:center;scroll-snap-align:center}
.viewer figure img{width:100%;max-height:calc(100dvh - 120px);object-fit:contain}
.viewer figcaption{text-align:center;padding:10px;color:#c9ccd1;font-size:.875rem}
.d .keyline{margin-top:6px;color:var(--soft)}
.v{margin-top:16px;scroll-margin-top:16px}
.v .tierline{display:flex;flex-wrap:wrap;align-items:center;gap:7px;font-size:.8125rem;color:var(--soft);font-weight:500}
.v .tierline .t{font-size:.875rem;overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto}
.v .tierline .tier{margin:0}
.v .say{font-size:1.125rem;line-height:1.38;margin-top:6px;font-weight:500;letter-spacing:-.005em}
.v .out{margin-top:4px;font-size:.9375rem;line-height:1.35;font-weight:500;color:var(--ink);overflow-wrap:anywhere}
/* farther than a place's limit, under a verdict from before: the reader's own
   answer first, then why the home left and when, then, under a line, what the judge said */
.v .stays{font-size:1.0625rem;font-weight:700;line-height:1.35;overflow-wrap:anywhere}
.v .whyout{margin-top:6px;font-size:1rem;line-height:1.45;overflow-wrap:anywhere}
.v .before{margin-top:10px;padding-top:10px;border-top:1px solid var(--line);font-size:.9375rem;line-height:1.42;color:var(--soft)}
.v .gd{display:inline-flex;align-items:center;gap:.125rem;min-height:2.75rem;margin-top:.125rem;color:var(--blue);font-size:.9375rem;font-weight:500}

/* Settings */
.group{margin:18px 16px 0;max-width:728px}
.group h2{font-size:.8125rem;font-weight:600;color:var(--soft);margin:0 0 6px}
/* a group's heading may carry a small label, in words, of whose it is: under it when there is no room beside it */
#admin h2{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .5rem}
.group h2 .only{padding:0 .5rem;border-radius:1em;background:var(--sel);color:var(--ink);font-size:.75rem;font-weight:500;line-height:1.5}
.group .item{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;border:0;border-bottom:1px solid var(--line);background:none;padding:0;text-align:left;cursor:pointer}
.group h2+.item,.group form .item{border-top:1px solid var(--line)}
/* A row's words may break rather than push its chevron off a narrow screen at the largest text ("Notifications" at
   AX5 on 320 px): its name hyphenated where the browser can, its state line and an email never, as a hyphen is a
   character an address may hold. The title above, "Settings", is left whole. */
.group .item .txt{flex:1;min-width:0;overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto}
.group .item small{display:block;color:var(--soft);font-size:.8125rem;-webkit-hyphens:manual;hyphens:manual}
.group .item small.bad{color:var(--red)}
.group .item.out{color:var(--blue)}
/* Pushes, a switch per house hunt. The whole row is the switch, at least
   3.5rem tall as every row is, its name wrapping; at the largest text the switch drops under its name rather than push
   it sideways. On, the Notifications page's switch in rem; off, an outline that reads in both themes. Each row is a
   form of its own, so one line parts two of them. Under them, a line when no device of theirs takes pushes yet. */
.group [role=switch]{flex-wrap:wrap;row-gap:.5rem;min-height:3.5rem;padding:.5rem 0}
.group [role=switch] .txt{flex:1 1 8rem;min-width:0;overflow-wrap:anywhere}
.group [role=switch] .switch{flex:none;position:relative;width:3.1875rem;height:1.9375rem;margin-left:auto;border-radius:1rem;background:var(--ink)}
.group [role=switch] .switch::after{content:"";position:absolute;top:.125rem;left:1.375rem;width:1.6875rem;height:1.6875rem;border-radius:50%;background:var(--bg);box-shadow:0 .125rem .25rem rgba(0,0,0,.22)}
.group [aria-checked=false] .switch{background:none;box-shadow:inset 0 0 0 .125rem var(--soft)}
.group [aria-checked=false] .switch::after{top:.375rem;left:.375rem;width:1.1875rem;height:1.1875rem;background:var(--soft);box-shadow:none}
#pushes form+form .item{border-top:0}
.group .gnote{padding:.75rem 0;border-bottom:1px solid var(--line);color:var(--soft);font-size:.875rem;line-height:1.4}
.group .gnote a{color:var(--blue);text-decoration:underline;text-underline-offset:.18em}
/* the account: a line to type in (the owner's email), and a line that only says */
.group .entry{display:grid;gap:8px;padding:12px 0;border-bottom:1px solid var(--line)}
.group h2+.entry{border-top:1px solid var(--line)}
.group .entry .row{display:flex;flex-wrap:wrap;gap:8px}
.group .entry .row input{flex:1 1 12rem;min-width:0}
.group .entry .bad{color:var(--red);font-size:.8125rem}
.group .entry small{color:var(--soft);font-size:.8125rem}
.group .item.static{cursor:default}
.group .item.static small{overflow-wrap:anywhere}
.group .item+form .item,.group .entry+form .item{border-top:0}
.tabs .foot{display:none}

/* All homes on a phone: one Filters sheet, the active filters as pills */
.fbar{display:flex;gap:6px;overflow-x:auto;padding:6px 16px 10px;scrollbar-width:none}
.fbar::-webkit-scrollbar{display:none}
.fsheet>summary svg{color:inherit}
.fpill{position:relative;flex:none;display:flex;align-items:center;gap:6px;min-height:44px;padding:0 10px 0 12px;border-radius:999px;background:var(--ink);color:var(--bg);font-size:.875rem;white-space:nowrap}
.fpill svg{opacity:.75}
.fpill::after{content:"";position:absolute;inset:-4px 0}
.fsheet.set>summary{border-color:var(--line);background:none;color:var(--ink)}
.fsheet.set>summary .n{background:var(--ink);color:var(--bg)}
.panel.sheet{max-height:calc(100dvh - 48px)}
.typed summary{cursor:pointer;color:var(--blue);font-size:.875rem;min-height:44px;display:flex;align-items:center;list-style:none}
.typed summary::-webkit-details-marker{display:none}
.panel .hint{margin:6px 0 0;font-size:.7812rem;line-height:1.35;color:var(--faint)}
.panel h4.unit{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.panel h4.unit small{font-size:.75rem;font-weight:400;color:var(--faint)}
.list>.filters{display:none}
@media (max-width:959px){.split .detail.auto{display:none!important}}

@media (min-width:960px){
 .back.phone{display:none}
 .tabs>a[data-tab="settings"]{display:none}   /* by its key: the page script gives its address a hunt's ?c= */
 .tabs .foot{display:block;margin-top:auto;border-top:1px solid var(--line);padding-top:10px}
 .tabs .foot a{display:flex;align-items:baseline;gap:8px;font-size:.8125rem;color:var(--soft);padding:6px 10px}
 .tabs .foot a.on{color:var(--blue)}
 .tabs .foot small{margin-left:auto;color:var(--faint);font-size:.75rem}
 .tabs .foot small.bad{color:var(--red)}
 .tabs .foot small.sug{color:var(--blue);font-weight:600}
 .tabs .foot form{padding:6px 10px}
 .tabs .foot .link{color:var(--soft);font-size:.8125rem}
 .tabs .foot .rl{margin:6px 0 0;padding:10px 10px 2px;border-top:1px solid var(--line);font-size:.75rem;font-weight:600;color:var(--soft)}
 .tabs .foot [role=group]{margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid var(--line)}
 .tabs .out{display:none}
 .fbar{display:none}
 .list>.filters{display:block}
 .row.picked>a{background:var(--sel)}
 .hero{display:grid;grid-template-columns:2fr 1fr 1fr;grid-template-rows:repeat(2,minmax(0,1fr));gap:6px;height:340px;padding:16px 24px 0;overflow:visible;background:none}
 .hero>a{width:auto;height:auto;min-height:0;min-width:0;border-radius:6px}
 .hero>a:first-child{grid-row:1/3}
 .hero>a:nth-child(n+6){display:none}
 .hero img{height:100%;aspect-ratio:auto;border-radius:6px}
 .hero .count{display:none}
 .hero .alls{display:flex;gap:8px;position:absolute;right:36px;bottom:12px}
 .hero .alls a{display:inline-flex;align-items:center;min-height:32px;padding:0 12px;border-radius:8px;background:var(--bg);color:var(--ink);font-size:.8125rem;font-weight:500;box-shadow:0 1px 3px rgba(0,0,0,.2)}
 .group{margin:18px 32px 0}
}

/* ---- the instrument. Every number drawn in one grammar. ---- */
:root{--line2:#c9ced6;--abg:#fbf0de}
@media (prefers-color-scheme:dark){:root{--line2:#3a4049;--abg:#2c2213}}
/* the drawn things: steps, dots and bars share three states */
.spark .on,.fitr .on{fill:var(--ink)}
.spark .off,.fitr .off,.bfly .off{fill:var(--line)}
.spark .q,.fitr .q,.bfly .q,.epc .q{fill:none;stroke:var(--line2);stroke-width:1.5;stroke-dasharray:2.5 2}
.epc .l{font:600 12px system-ui,-apple-system,sans-serif;fill:var(--soft)}.epc .l.on{fill:#fff;font-size:15px;font-weight:700}
.strip .ax{stroke:var(--line2);stroke-width:1.5}.strip .tk{stroke:var(--faint);stroke-width:1.5}.strip .tk2{stroke:var(--ink);stroke-width:1.5}
.strip .me{fill:var(--bg);stroke:var(--ink);stroke-width:2.5}.strip .me1{fill:var(--ink)}.strip .me2{fill:var(--bg);stroke:var(--ink);stroke-width:2.5}
.strip text{font:12px system-ui,-apple-system,sans-serif;fill:var(--soft)}.strip .val{font-weight:600;fill:var(--ink);font-size:12.5px}
.strip .line{fill:none;stroke:var(--ink);stroke-width:1.8}.strip .dot{fill:var(--ink)}.strip .dot.down{fill:var(--green)}.strip .dot.up{fill:var(--red)}
.strip .lab.down{fill:var(--green);font-weight:600}.strip .lab.up{fill:var(--red);font-weight:600}
.score .ax{stroke:var(--line2);stroke-width:4;stroke-linecap:round}.score .fill{stroke:var(--green);stroke-width:4;stroke-linecap:round}
.score .tk{stroke:var(--faint);stroke-width:1.5}.score .me{fill:var(--bg);stroke:var(--green);stroke-width:3}
.score.maybe .fill{stroke:var(--amber)}.score.maybe .me{stroke:var(--amber)}.score.no .fill{stroke:var(--faint)}.score.no .me{stroke:var(--faint)}
.score .bk,.strip .bk{fill:var(--line2)}
.cap.said{font-size:.9375rem;color:var(--ink);line-height:1.45;overflow-wrap:anywhere}
.week path.bad{fill:none;stroke:var(--red);stroke-width:2;stroke-linecap:round}.week text.n{font-weight:700;font-size:13px;fill:var(--ink)}
.score text{font:12px system-ui,-apple-system,sans-serif;fill:var(--soft)}
.score{display:block;margin-top:6px;overflow:visible;max-width:440px;height:auto}

/* a quiet day: the week's runs */
.week{display:block;max-width:360px;margin-top:12px}
.week .ok{fill:var(--ink)}.week .run{fill:none;stroke:var(--ink);stroke-width:1.5}.week .bad{fill:none;stroke:var(--red);stroke-width:2}
.week .none{stroke:var(--line2);stroke-width:2;stroke-linecap:round}
.week text{font:12px system-ui,-apple-system,sans-serif;fill:var(--soft)}.week text.today{fill:var(--ink);font-weight:600}

/* a row (rows that tell homes apart): the facts with the verdict's word at their end; three
   marks drawn on one line; one line of what sets the home apart; what may catch you out, in amber.
   Every line holds on one line and gives way with "…": nothing in a row ever scrolls sideways */
.l2{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-top:1px}
.l2 .facts{min-width:0;margin-top:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.l2 .tw{flex:none;font-size:.8125rem;font-weight:600;color:var(--soft)}
.tw.opportunity{color:var(--green)}.tw.maybe{color:var(--amber)}
.marks{display:flex;align-items:center;gap:10px;margin-top:6px;font-size:.7812rem;color:var(--soft);white-space:nowrap;overflow:hidden}
/* A member's row: its km to the sorted place, else the first, a line
   of its own between the facts and the marks, which moves whole and wraps within itself, never cut. */
.kml{display:inline-block;max-width:100%;margin-top:4px;font-size:.8125rem;line-height:1.3;color:var(--ink);overflow-wrap:anywhere}.kml+.vh+.kml{margin-left:12px}
.rmark{display:inline-flex;align-items:center;gap:4px;flex:none}
.rmark svg{display:block;flex:none}
.rmark .ax{stroke:var(--line2);stroke-width:1.5;stroke-linecap:round}.rmark .tk{stroke:var(--line2);stroke-width:1}.rmark .mid{stroke:var(--soft);stroke-width:1.2}
.rmark .me{fill:var(--ink)}.rmark .ring{fill:var(--bg);stroke:var(--ink);stroke-width:1.5}
.rmark .epcchip{vertical-align:0}.rmark .kwh{color:var(--ink)}
/* a list with dots keeps a gutter for them (below): on the narrowest phones the three marks draw
   their two lines shorter and closer, so they hold on the line still */
@media (max-width:389px){.rows[data-read] .marks{gap:8px}.rows[data-read] .rmark svg{width:24px;height:auto}}
.stand{display:block;margin-top:5px;font-size:.875rem;line-height:1.3;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.words{display:block;margin-top:2px;font-size:.7812rem;line-height:1.3;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.words .catch{color:var(--amber);font-weight:600}.words .fw{color:var(--blue)}
/* Let the price breakdown wrap on narrow screens. */
.words:has(.pays){white-space:normal;text-wrap:balance}
/* a row of several homes at one address: how many ads, on its photo */
.ph{position:relative}
.ph .adsn{position:absolute;right:4px;bottom:4px;min-width:18px;padding:1px 6px;border-radius:999px;background:rgba(14,18,24,.66);color:#fff;font-size:.6875rem;font-weight:600;text-align:center}
.markkey{padding:7px 16px;font-size:.75rem;line-height:1.35;color:var(--soft);border-bottom:1px solid var(--line)}
/* one address, opened (pages/address.ts): its photos, where it is, then its flats, each a card with
   its homes and, when it is several, the two answers side by side */
.addr .back{margin-left:-16px}
.astrip{display:flex;gap:8px;overflow-x:auto;padding:4px 0;scrollbar-width:none;scroll-snap-type:x mandatory}
.astrip::-webkit-scrollbar{display:none}
.astrip img{flex:none;width:150px;height:112px;object-fit:cover;border-radius:10px;background:var(--wash);scroll-snap-align:start}
.ahead{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 12px;margin-top:10px}
.ahead h1{min-width:0;font-size:1.375rem;line-height:1.2;letter-spacing:-.01em;overflow-wrap:anywhere}
.ahead .big{flex:none;font-size:1.125rem;font-weight:600;white-space:nowrap}
.asub{margin-top:2px;font-size:.875rem;color:var(--soft)}
.adpage>.marks{margin-top:8px}
.adpage h2{font-size:.8125rem;font-weight:600;color:var(--soft);margin:18px 0 0}
.adpage>.sv{margin:4px 0 8px}
.flat{margin:0 0 10px;border:1px solid var(--line);border-radius:12px;overflow:hidden}
.flat .fh{display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--wash)}
.flat .pays{margin:0;padding:0 12px 10px;background:var(--wash);font-size:.8125rem;line-height:1.35;color:var(--soft)}
.flat .fh b{flex:none;font-size:1rem}.flat .fh .fsz{margin-left:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.8125rem;color:var(--soft)}
.flat li>a{display:flex;align-items:center;gap:10px;min-height:44px;padding:8px 12px;border-top:1px solid var(--line);font-size:.875rem}
.flat li>a:active{background:var(--wash)}
.told{margin:0 0 18px;padding:0;list-style:none;color:var(--ink2,inherit)}.told li{padding:5px 0;font-size:14px;line-height:1.4}
.flat .src{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.flat .tw{flex:none;font-weight:600}.flat .state,.flat .mine{flex:none;font-size:.8125rem}
.flat .sc{margin-left:auto;flex:none;color:var(--soft);font-size:.8125rem}
.flat .one{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 12px;border-top:1px solid var(--line)}
.flat .one .btn{width:100%;min-height:44px;padding:4px 8px;font-size:.9375rem;line-height:1.2;white-space:normal;text-align:center}
.flat .one .btn:only-of-type{grid-column:1/-1}
.flat .fnote{margin:0;padding:10px 12px;border-top:1px solid var(--line);font-size:.8125rem;line-height:1.4;color:var(--soft)}
.flat .fnote a{color:var(--blue)}.flat .fnote+.one{border-top:0;padding-top:0}
.adpage .quiet1{margin:6px 0 16px;font-size:.8125rem;color:var(--soft)}
.adpage .quiet1 a{color:var(--blue)}
.epcchip{display:inline-grid;place-items:center;min-width:20px;height:18px;padding:0 4px;border-radius:4px;color:#fff;font-weight:700;font-size:.7188rem;vertical-align:1px}
.facts>.epcchip::before{content:""}
.facts>span+.epcchip{margin-left:6px}.facts>.epcchip+span::before{content:" "}

/* one home: the place and the price on one line, the facts on the next. The facts at the
   size they have in a row: with the town in them they still hold on one line, which leaves his
   answers room on the first screen */
.idl{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px;margin-top:10px}
.d .idl h1{flex:1 1 0;min-width:min(100%,5.5em);margin:0;overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto}
.idl .big{flex:0 1 auto;min-width:0;margin:0;text-align:right}
.idl .was,.idl .state{display:block;margin:0;font-size:.8125rem}
.sub1{margin-top:2px;font-size:.8125rem}
.sub1 .sub{margin:0}
/* The line under the price: the first place's km, in bold. */
.near{margin-top:4px;font-size:.9375rem;line-height:1.35;color:var(--soft);overflow-wrap:anywhere}
.near b{color:var(--ink);font-weight:650}
.v{margin-top:14px;padding:14px;border-radius:14px;background:var(--wash)}
/* The panel's header for two or more hunts: only the h2 sticks, a direct child of the
   panel, so it holds while the panel is on screen; who answers there scrolls with the page. */
.v>h2.for{position:sticky;top:0;z-index:3;margin:-6px -14px 0;padding:6px 14px;background:var(--wash);font-size:1.0625rem;line-height:1.3;font-weight:650;overflow-wrap:anywhere}
.v>p.crew{margin:0 0 10px;color:var(--soft);font-size:.9375rem;line-height:1.35;overflow-wrap:anywhere}
body.no-stick .v>h2.for{position:static}
.v .tierline{justify-content:space-between;font-size:.875rem}
.v .tierline .t{font-size:1.0625rem;font-weight:600}
.v .tierline .t.opportunity{color:var(--green)}.v .tierline .t.maybe{color:var(--amber)}.v .tierline .t.none,.v .tierline .t.no{color:var(--soft)}
.v .say{font-size:1rem;margin-top:8px}
.tags{display:grid;gap:8px;margin-top:12px}
.tag{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;font-size:.9375rem;line-height:1.35}
.tag i{flex:none;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;color:#fff;font-style:normal;font-weight:700;font-size:.8125rem}
.tag.m{background:var(--abg)}.tag.m i{background:var(--amber)}
.tag.q{background:var(--sel)}.tag.q i{background:var(--blue)}
.tag.r{background:var(--del)}.tag.r i{background:var(--red)}
@media (prefers-color-scheme:dark){.tag i{color:#0f1115}.spark .off,.fitr .off,.bfly .off{fill:var(--line2)}}
.cmp{display:grid;gap:8px;margin-top:12px}
.cmp .btn{justify-content:flex-start}
.btn.line{background:none;border:1px solid var(--line2);color:var(--ink);font-weight:500}
.nums .inst{padding:12px 0;border-top:1px solid var(--line)}
.inst .l{display:flex;justify-content:space-between;gap:12px;font-size:.9375rem;margin-bottom:6px}
.inst .l span{color:var(--soft)}.inst .l b{font-weight:600}
.inst svg{display:block;max-width:420px;overflow:visible}
.cap{font-size:.8125rem;color:var(--soft);margin-top:4px}
.d h2{font-size:.9375rem;color:var(--ink);margin:26px 0 8px}
/* How far, in a straight line: a row a place, its number, name and
   km on one line, under the name its nearest location and its limit, red past it. The section is a container: narrower
   than 14 times its text, the km goes under the name, so a long name or a large text never pushes it out of the row. */
.hf{container-type:inline-size}
.hf ol{list-style:none;margin:0;padding:0}
.hf li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"no nm k" ". lw lw";gap:2px 10px;align-items:baseline;padding:10px 0;border-top:1px solid var(--line)}
.hf li:first-child{border-top:0}
.hf .no{grid-area:no;display:inline-grid;place-items:center;min-width:1.5rem;height:1.5rem;padding:0 .3em;border-radius:999px;background:var(--ink);color:var(--bg);font-size:.8125rem;font-weight:700;line-height:1}
.places .who{font-size:1rem;margin-top:.25rem}
.places .pl{margin-top:1.25rem}
.places .pl h2{display:flex;align-items:baseline;gap:.5rem;margin:0 0 .25rem;overflow-wrap:anywhere}
.places .pl .no{flex:none;display:inline-grid;place-items:center;min-width:1.5rem;height:1.5rem;padding:0 .3em;border-radius:999px;background:var(--ink);color:var(--bg);font-size:.8125rem;font-weight:700;line-height:1}
.places .pl p{margin:.25rem 0}
.hf .nm{grid-area:nm;font-weight:600;overflow-wrap:anywhere}
.hf .k{grid-area:k;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.hf .lw{grid-area:lw;font-size:.875rem;line-height:1.35;color:var(--soft);overflow-wrap:anywhere}
.hf li.far .lw{color:var(--red)}
@container (max-width:14em){.hf li{grid-template-columns:auto minmax(0,1fr);grid-template-areas:"no nm" ". k" ". lw"}}
.odd{margin-top:4px;font-size:.9375rem;line-height:1.42;font-weight:500;color:var(--amber);overflow-wrap:anywhere}
.v .moved{margin-top:8px;font-size:.9375rem;line-height:1.42;overflow-wrap:anywhere}
/* A street is Dutch: a screen reader says it so, and a long one breaks where Dutch breaks it. */
[lang=nl]{hyphens:auto;-webkit-hyphens:auto}

/* side by side */
.cmpp{padding:6px 16px 32px;max-width:760px}
.cmpp h2{font-size:.9375rem;font-weight:600;margin:22px 0 8px}
.cmp-h{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
.cmp-h .one{display:block;min-width:0}
.cmp-h .ph{display:block;width:100%;height:auto;aspect-ratio:4/3;border-radius:12px}
.cmp-h b{display:flex;align-items:flex-start;gap:6px;font-size:.9375rem;margin-top:7px;line-height:1.25}
.cmp-h .one>span:last-child{font-size:.875rem;color:var(--soft)}
.key{flex:none;display:inline-block;width:12px;height:12px;border-radius:50%;margin-top:3px}
.key.k1{background:var(--ink)}.key.k2{border:2.5px solid var(--ink)}
.bfly li{display:grid;grid-template-columns:1fr 96px 1fr;align-items:center;min-height:32px;font-size:.875rem}
.bfly .a{display:flex;justify-content:flex-end}.bfly .k{text-align:center;color:var(--soft)}
.bfly .on{fill:var(--ink)}.bfly .ring{fill:none;stroke:var(--ink);stroke-width:1.6}

@media (min-width:960px){
 .nums{display:grid;grid-template-columns:1fr 1fr;column-gap:28px}
 .cmpp{padding:24px 32px 40px}
}

/* ---- a tap answers at once ----
   The system's own tap highlight is off (html), so every control says itself that it was
   pressed; a control whose save is on its way says so (.wait, set by the page's script, and
   aria-busy on its section), and a save that did not land says so in place (p.unsaved). */
.btn,.ans button,.then button,.pm button,.link,.tabs a,.row>a,.back,.opt>span{touch-action:manipulation}
.btn,.ans button,.then button,.pm button{-webkit-user-select:none;user-select:none}
.btn,.ans button,.then button,.pm button{transition:transform .08s ease-out}
.btn:active{transform:scale(.97);opacity:.78}
.btn.quiet:active,.btn.line:active{opacity:1;background:var(--line)}
.ans button:active,.then button:active,.pm button:active{transform:scale(.96);background:var(--line)}
.ans button.on:active{background:var(--soft);border-color:var(--soft)}
.pm button.on:active{opacity:.8}
.link:active,.back:active{opacity:.5}
.tabs a:active{opacity:.55}
.wait{cursor:progress}
[data-part] button.wait{box-shadow:inset 0 0 0 2px var(--blue)}
[data-part] button.btn.wait{opacity:.8}
[data-part] button.link.wait{box-shadow:none;opacity:.5}
[aria-busy=true]{cursor:progress}
.row.wait>a{background:var(--sel)}
button:disabled{opacity:.45;cursor:default;transform:none}
@media (prefers-reduced-motion:reduce){.btn,.ans button,.then button,.pm button{transition:none}.btn:active,.ans button:active,.then button:active,.pm button:active{transform:none}}
p.unsaved{display:flex;align-items:center;gap:10px;margin:8px 0 0;font-size:.875rem;font-weight:500;color:var(--red)}
p.unsaved .link{position:relative;font-weight:600;color:var(--blue)}
p.unsaved .link::after{content:"";position:absolute;inset:-12px -8px}

/* ---- the panel where he answers a home, and the pages he writes on ---- */
/* the answer: two equal buttons, neither suggested; the chosen one filled */
.ans{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}
.ans button{min-height:46px;border-radius:10px;border:1px solid var(--line2);background:var(--bg);font-weight:600;cursor:pointer;padding:0 8px}
.ans button.on{background:var(--ink);border-color:var(--ink);color:var(--bg)}
/* Opened, the question brings itself into view clear of the tab bar (html.ts ask). */
.ask{display:grid;gap:.5rem;margin-top:.75rem;scroll-margin:.75rem 0 calc(var(--tabs) + .75rem)}
.ask[hidden]{display:none}
.ask p{margin:0;font-weight:600}
.ask form{width:100%}
.ask .btn{width:100%;min-height:2.75rem;padding:.5rem 1rem;white-space:normal;text-align:center;line-height:1.25}
/* after a yes: how far he got */
.then{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:8px}
.then>span{font-size:.8125rem;color:var(--soft);margin-right:4px}
.then button{display:inline-flex;align-items:center;gap:7px;min-height:36px;padding:0 13px 0 10px;border-radius:999px;border:1px solid var(--line2);background:var(--bg);font-size:.875rem;font-weight:500;cursor:pointer;position:relative}
.then button::after{content:"";position:absolute;inset:-4px 0}
.then i{width:10px;height:10px;border-radius:50%;border:1.5px solid var(--faint)}
.then button.on{border-color:var(--ink)}
.then button.on i{background:var(--ink);border-color:var(--ink)}
/* the panel's one status line: what his answer did; saving, saved, not saved */
.sv{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:8px;font-size:.8125rem;color:var(--soft)}
.sv .said{display:grid;gap:2px}
.sv .said:empty{display:none}
.sv .said .no{color:var(--red);font-weight:500}
.sv .said .by{font-size:1rem;line-height:1.35;color:var(--ink)}
.sv form{display:contents}
.sv .link{position:relative;font-weight:600;min-height:2.75rem}
.sv .link::after{content:"";position:absolute;inset:-6px -8px}
.sv[data-state] .said,.sv[data-state] form{display:none}
.sv.unsaved{color:var(--red);font-weight:500}
@keyframes fadeout{to{opacity:0}}
.sv[data-state=saved] .now{animation:fadeout .5s ease-in 1.5s forwards}
/* his marks: the judge's rows, each answered in place */
.mk{margin-top:14px;padding-top:12px;border-top:1px solid var(--line2)}
.mk h3{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:.9375rem;font-weight:600;margin-bottom:4px}
.mk h3 small{font-weight:400;font-size:.8125rem;color:var(--soft)}
.d ul.mkr li,ul.mkr li{display:grid;grid-template-columns:84px 74px minmax(0,1fr) auto;grid-template-areas:"k d . pm" "n n n pm";column-gap:10px;row-gap:1px;align-items:center;padding:7px 0;border:0;border-bottom:1px solid var(--line2);font-size:.9375rem}
.d ul.mkr li:last-child{border-bottom:0}
.mkr .k{grid-area:k;color:var(--soft)}
.mkr svg{grid-area:d;display:block}
/* Parking's word where the judge's rows draw their dots (pages/property.ts parkingSays): on a phone it may run into the empty column after them */
.mkr .val{grid-column:2 / 4;grid-row:1;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mkr .n{grid-area:n;font-size:.8125rem;line-height:1.3;color:var(--soft);padding-right:4px}
.mkr .n.q{color:var(--faint)}
.mkr .pm{grid-area:pm}
.mkr li.bare{grid-template-areas:"k k . pm";min-height:52px}
.mkr .on{fill:var(--ink)}.mkr .off{fill:var(--line)}.mkr .q{fill:none;stroke:var(--line2);stroke-width:1.5;stroke-dasharray:2.5 2}
.mkr li.p .k,.mkr li:has(.bp[aria-pressed=true]) .k{color:var(--green);font-weight:600}
.mkr li.m .k,.mkr li:has(.bm[aria-pressed=true]) .k{color:var(--red);font-weight:600}
.mkr li:has(.bp[aria-pressed=false]):has(.bm[aria-pressed=false]) .k{color:var(--soft);font-weight:400}
.pm{display:flex;gap:6px}
.pm button{display:grid;place-items:center;width:44px;height:44px;border-radius:50%;border:1px solid var(--line2);background:var(--bg);color:var(--soft);font-size:1.1875rem;font-weight:500;line-height:1;cursor:pointer;position:relative;padding:0}
.pm .bp.on{background:var(--green);border-color:var(--green);color:var(--bg)}
.pm .bm.on{background:var(--red);border-color:var(--red);color:var(--bg)}
/* a tap not saved: still lit, outlined */
[data-part] button.unsent{outline:2px dashed var(--red);outline-offset:2px}
/* notes for the judge */
.nt{margin-top:14px;padding-top:12px;border-top:1px solid var(--line2)}
.nt label{display:block;font-size:.9375rem;font-weight:600;margin-bottom:6px}
.nt label .rd{display:block;margin-top:2px;font-size:1rem;font-weight:400;line-height:1.35}
.nt ul li b.who{font-weight:700}
.nt textarea{background:var(--bg);border-color:var(--line2);min-height:46px;line-height:1.4;field-sizing:content;max-height:40vh}
.d .nt ul li{padding:0 0 8px;margin-bottom:8px;border-bottom:1px solid var(--line2);font-size:.9375rem;white-space:pre-line}
.nb{display:flex;justify-content:flex-end;margin-top:8px}
.nb .btn{min-height:40px;background:var(--bg);border:1px solid var(--line2);color:var(--ink)}
.nt textarea:placeholder-shown~.nb{display:none}
/* each of his notes has its Remove; a note on its way to the server is shown at once, soft, and dashed if it could not be sent */
.d .nt ul li form{display:inline;margin-left:8px}
.d .nt ul li .link{font-size:.8125rem;position:relative}
.d .nt ul li .link::after{content:"";position:absolute;inset:-10px -8px}
.d .nt ul li.wait{color:var(--soft)}
.d .nt ul li.unsent{color:var(--soft);outline:2px dashed var(--red);outline-offset:2px}
@media (prefers-color-scheme:dark){.mkr .off{fill:var(--line2)}.pm .bp.on,.pm .bm.on,.ans button.on{color:#0f1115}}
@media (prefers-reduced-motion:reduce){.sv[data-state=saved] .now{animation:none}}

/* Settings: the state of each row; a suggestion waiting says so in blue */
.group .item small.sug{color:var(--blue);font-weight:500}
/* pages he writes on: his guidance, the search */
.page .lead2{color:var(--soft);margin-top:4px;font-size:.9375rem}
.guide{margin-top:10px;min-height:300px;padding:14px;font-size:1rem;line-height:1.5;background:var(--bg);border-color:var(--line2)}
.guide.start{color:var(--soft)}
.gstate{font-size:.8125rem;color:var(--soft);margin-top:14px}
.gstate b{color:var(--ink);font-weight:600}
.gsave{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px}
.gsave p{font-size:.8125rem;color:var(--soft)}
.gsave p.bad,.errs p{color:var(--red);font-weight:500}
.errs{margin-top:14px;display:grid;gap:4px;font-size:.875rem}
.sugbar{display:flex;align-items:center;gap:12px;margin-top:14px;padding:12px 14px;border-radius:12px;background:var(--sel)}
.sugbar .txt{flex:1;min-width:0}
.sugbar b{display:block;font-weight:600;color:var(--blue)}
.sugbar small{display:block;font-size:.8125rem;color:var(--soft)}
.sugbar svg{color:var(--blue);flex:none}
.page h2.sec{font-size:.9375rem;font-weight:600;margin:28px 0 6px}
.vers li a{display:flex;justify-content:space-between;align-items:baseline;gap:12px;min-height:48px;padding:12px 0;border-bottom:1px solid var(--line);font-size:.9375rem}
.vers li:first-child a{border-top:1px solid var(--line)}
.vers .who{color:var(--soft);font-size:.8125rem;text-align:right}
.vers .now{font-size:.75rem;font-weight:600;color:var(--green);margin-left:6px;white-space:nowrap}
.kind{display:block;margin-top:6px;font-size:.8125rem;font-weight:600;color:var(--blue)}
.why2{margin-top:8px;font-size:.9375rem;line-height:1.4}
.diffw{margin-top:14px;padding:14px;border:1px solid var(--line2);border-radius:12px;font-size:.9375rem;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--bg)}
.diffw del{background:var(--del);color:var(--soft);text-decoration-color:var(--red)}
.diffw ins{background:var(--add);text-decoration:none;border-bottom:2px solid var(--green)}
.diffw .faint{color:var(--faint)}
.sugact{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:18px}
.sugact .btn.quiet{background:var(--bg);border:1px solid var(--line2)}
.sugact .btn:only-child{grid-column:1/-1}
.sugedit{display:block;text-align:center;margin-top:12px;color:var(--blue);min-height:44px;line-height:44px}
.cap2{font-size:.8125rem;color:var(--soft);margin-top:6px}
.not{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--wash);font-size:.8125rem;color:var(--soft)}
.btn.again{margin-top:14px}
.pcs li{display:flex;align-items:center;gap:10px;min-height:48px;border-bottom:1px solid var(--line);font-size:.9375rem}
.pcs li:first-child{border-top:1px solid var(--line)}
.pcs .pl b{font-weight:600;margin-right:6px}
.pcs li.old .pl{text-decoration:line-through;color:var(--faint)}
.pcs li.new{background:var(--add)}
.pcs .tw{margin-left:auto;font-size:.8125rem;font-weight:600;color:var(--soft)}
.pcs li.new .tw{color:var(--green)}.pcs li.old .tw{color:var(--red)}
.eur{position:relative;display:block}.eur input{padding-left:28px}.eur::before{content:"€";position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--soft)}
.sticky{position:sticky;bottom:var(--tabs);display:flex;align-items:center;justify-content:space-between;gap:12px;margin:22px -16px 0;padding:12px 16px;background:var(--bg);border-top:1px solid var(--line)}
.sticky p{font-size:.8125rem;color:var(--soft)}
.chg li{padding:8px 0;border-bottom:1px solid var(--line);font-size:.9375rem}

@media (min-width:960px){
 .d ul.mkr li,ul.mkr li{grid-template-columns:96px 74px minmax(0,1fr) auto;grid-template-areas:"k d n pm";min-height:50px}
 .mkr li.bare{grid-template-areas:"k k k pm"}
 .mkr .n{font-size:.875rem}
 .mkr .val{grid-area:d;font-size:.875rem}
 .d ul.mkr li:has(>.val),ul.mkr li:has(>.val){grid-template-columns:96px minmax(74px,max-content) minmax(0,1fr) auto}
 .gwrap{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:40px;align-items:start;max-width:1100px}
 .gwrap .side{border-left:1px solid var(--line);padding-left:32px;margin-top:8px}
 .gwrap .side h2.sec{margin-top:14px}
 .page.wide{max-width:none}
 .guide{min-height:420px}
 .sticky{position:static;margin:22px 0 0;padding:16px 0 0}
}
.draftnote{display:flex;align-items:center;gap:10px;margin:6px 0;font-size:.8125rem;color:var(--amber)}
.draftnote[hidden]{display:none}
.draftnote .link{position:relative;font-weight:600;min-height:32px}
/* the page's own line (set by the page's script): taps that wait unsent for a section not on
   this screen, and taps the server did not apply. It stays in view at the top. */
.pend{position:sticky;top:0;z-index:25;display:grid;gap:4px;margin:0;padding:10px 16px;background:var(--wash);border-bottom:1px solid var(--line);font-size:.8125rem;font-weight:500;color:var(--red)}
.pend .link{position:relative;font-weight:600;margin-left:4px}
.pend .link::after{content:"";position:absolute;inset:-10px -8px}
.sv [data-login]{font-weight:600}

/* ---- small things ---- */
/* a link in a line of text: a 44 px target round it, its place in the line kept */
.hit{position:relative}
.hit::after{content:"";position:absolute;inset:-14px -8px}
/* the sources in one quiet line, with a red dot when one is not fine */
.warn{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--red);margin-right:7px;vertical-align:1px}
/* every row in one grid: the word at the end of the facts' line, judged or not */
.l2 .tw.none{font-weight:400}
/* the judges' reasons, above the rows he teaches with, each kind under its heading */
.reasons{margin-top:14px;padding-top:12px;border-top:1px solid var(--line2)}
.reasons h3{font-size:.8125rem;font-weight:600;color:var(--soft);margin:12px 0 6px}
.reasons h3:first-child{margin-top:0}
.reasons .tags{margin-top:0}
/* the things to check: what it is, what to do about it, and the ad's words or the photo that show it */
.d ul.chk{list-style:none;margin:0;padding:0}
.d ul.chk li{padding:12px 0;border:0;border-top:1px solid var(--line2)}
.d ul.chk li:first-child{border-top:0;padding-top:2px}
.d ul.chk li:last-child{padding-bottom:0}
.chk p{font-size:.9375rem;line-height:1.42;color:var(--soft);overflow-wrap:anywhere}
.chk .rk{color:var(--ink);font-weight:500}
.chk .ev{margin-top:6px;padding-left:10px;border-left:2px solid var(--line2);font-size:.875rem}
.chk .ev span{color:var(--faint);white-space:nowrap}
.chk .pics{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.chk .pics a{display:block;width:132px;font-size:.8125rem;color:var(--blue)}
.chk .pics img{display:block;width:100%;height:99px;object-fit:cover;border-radius:8px;background:var(--wash);margin-bottom:4px}
.chk .lost{font-size:.8125rem;color:var(--faint)}
/* the score in words, under his answers */
.v .cap.rank{margin-top:12px;font-size:.875rem}
/* the back link where it sits on every page */
@media (max-width:959px){.page>.back{margin:-8px 0 0 -16px}}

/* ---- Today: the title, one quiet line about the sources, then what
   is new, his shortlist with Compare, and the rest of his list, each under its heading ---- */
.list>.quiet{padding:0 16px 4px;font-size:.8125rem;color:var(--soft)}
.list>.quiet a{color:var(--blue)}
.sect h2{margin:0;font:inherit;color:inherit}
.sect .link{font-weight:500;font-size:.875rem}

/* ---- a push opens a decision: his two answers kept in reach ----
   The same two answers in a compact bar above the tab bar, shown by the page's script (html.ts
   BAR) only while the inline ones are out of view. Inside the safe areas; it slides in, unless he
   has asked for less motion. On a desktop it sits at the foot of the home. */
.ansbar{position:sticky;bottom:var(--tabs);z-index:20;margin:0 calc(-16px - env(safe-area-inset-right)) 0 calc(-16px - env(safe-area-inset-left));padding:10px calc(16px + env(safe-area-inset-right)) 10px calc(16px + env(safe-area-inset-left));background:var(--bg);border-top:1px solid var(--line)}
.ansbar[hidden]{display:none}
.ansbar .ans{margin:0}
/* For two or more hunts: the bar says whose, for the eye (its group and buttons say it
   to a screen reader); its one button for the first stage; each stage, as html.ts BAR takes it. */
.ansbar .bfor{margin:0 0 6px;font-size:.8125rem;line-height:1.3;font-weight:600;color:var(--soft);overflow-wrap:anywhere}
.ansbar .one{display:none}
body.bar-one .ansbar .ans,body.bar-one .ansbar .bfor{display:none}
body.bar-one .ansbar .one{display:flex;align-items:center;justify-content:center;width:100%;min-height:2.75rem;padding:6px 8px;border-radius:10px;border:1px solid var(--line2);background:var(--bg);font-weight:600;overflow-wrap:anywhere;cursor:pointer}
body.no-bar .ansbar{display:none!important}
.afor{display:none}
body.no-bar .afor{display:block;margin-top:12px;font-size:.9375rem;line-height:1.3;font-weight:600;overflow-wrap:anywhere}
.ansbar button.wait{box-shadow:inset 0 0 0 2px var(--blue)}
.ansbar button.unsent{outline:2px dashed var(--red);outline-offset:2px}
@keyframes barup{from{transform:translateY(100%);opacity:0}}
@media (prefers-reduced-motion:no-preference){.ansbar{animation:barup .18s ease-out}}
@media (min-width:960px){.ansbar{bottom:0;margin:0 -24px;padding:10px 24px}}

/* ---- How the judges do: a strip at the top of Today, with a page
   of its own in Settings behind it. Amber is a week over his line of alerts, green under it;
   green is an answer that agrees with the judges, red one that does not ---- */
/* the strip: three figures, one link */
.jstrip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:10px 16px 2px;border-radius:14px;background:var(--wash);color:var(--ink);touch-action:manipulation}
.jstrip:focus-visible{border-radius:14px}
.jstrip:active{background:var(--line)}
@media (hover:hover){.jstrip:hover{background:var(--sel)}}
.jstrip .jc{display:flex;flex-direction:column;gap:2px;min-width:0;padding:12px 6px 12px 10px}
.jstrip .jc:first-child{padding-left:12px}
.jstrip .jc+.jc{border-left:1px solid var(--line)}
.jstrip .jlab,.jstrip .jsub{font-size:.75rem;line-height:1.3;color:var(--soft);text-wrap:balance}
.jstrip .jnum{font-size:1.625rem;font-weight:700;letter-spacing:-.02em;line-height:1.1}
.jstrip .jr{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;margin:2px 0}
.jstrip .jr .jnum{font-size:1.375rem}.jstrip .jr .jnum.long{font-size:1.125rem}
.jstrip svg{display:block;flex:none}
.jstrip .jspark,.jstrip .jmed{margin-top:2px}
.jmed{max-width:120px;height:auto}
.jnum.a,.jline b.a{color:var(--amber)}.jnum.g,.jline b.g{color:var(--green)}
.jspark .a,.jweek .a,.jline i.a{fill:var(--amber);background:var(--amber)}
.jspark .g,.jweek .g,.jline i.g{fill:var(--green);background:var(--green)}
.jspark .none{fill:var(--line2)}
.jring circle{fill:none;stroke-width:5.5}.jring .rt{stroke:var(--del)}.jring .ra{stroke:var(--green)}
.jring .q{stroke:var(--line2);stroke-width:2;stroke-dasharray:3 3}
.jmed .ax{stroke:var(--line2);stroke-width:2;stroke-linecap:round}.jmed .q{stroke:var(--line2);stroke-width:2;stroke-dasharray:3 3}
.jmed .half{fill:var(--blue)}.jmed .mk{stroke:var(--ink);stroke-width:2}
/* the page */
.judges .jsec{margin-top:28px}
.judges .jsec h2{font-size:.8125rem;font-weight:600;color:var(--soft);margin:0 0 10px}
.judges .cap{margin-top:10px}
.judges .cap.note{font-size:.75rem;color:var(--faint)}
.jline{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px 10px;align-items:center;max-width:400px;font-size:.8125rem;color:var(--soft)}
.jline .tr{display:block;height:14px;border-radius:7px;background:var(--wash);overflow:hidden}
.jline i{display:block;height:100%;border-radius:7px}
.jline b{min-width:2.4em;font-size:1.25rem;font-weight:700;line-height:1.2;text-align:right}
.jweek{display:block;max-width:400px;margin-top:16px;overflow:visible}
.jweek .none{stroke:var(--line2);stroke-width:2;stroke-linecap:round}
.jweek text{font:12px system-ui,-apple-system,sans-serif;fill:var(--soft)}.jweek text.today{fill:var(--ink);font-weight:600}
.jweek text.n{fill:var(--ink);font-weight:600}
.jbig{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;font-size:.9375rem}
.jbig b{font-size:2.5rem;font-weight:700;letter-spacing:-.02em;line-height:1.05}
.jbig b.g{color:var(--green)}
.jnone{font-size:.9375rem;color:var(--soft)}
table.jtiers{border-collapse:separate;border-spacing:6px;table-layout:fixed;width:calc(100% + 12px);margin:8px -6px 0;font-size:.8125rem}
.jtiers th{padding:0 2px;font-weight:400;font-size:.75rem;color:var(--soft);text-align:left;vertical-align:bottom}
.jtiers tbody th{width:6.5em;font-size:.8125rem;vertical-align:middle}
.jtiers tbody th small{display:block;font-size:.75rem;line-height:1.2}
.jtiers td,.jtiers td:last-child{padding:10px 12px;border:0;border-radius:10px;vertical-align:top;line-height:1.25}
.jtiers td b{display:block;font-size:1.5rem;font-weight:700;line-height:1.1}
.jtiers td span{display:block;font-size:.75rem}
.jtiers td.ok{background:var(--add);color:var(--green)}
.jtiers td.miss{background:var(--del);color:var(--red)}
.jtiers td.zero{background:var(--wash);color:var(--soft)}.jtiers td.zero b{color:var(--faint)}
.jmore{display:flex;align-items:center;gap:12px;min-height:56px;margin-top:14px;padding:12px 14px;border-radius:12px;background:var(--wash);touch-action:manipulation}
.jmore:focus-visible{border-radius:12px}
.jmore:active{background:var(--line)}
@media (hover:hover){.jmore:hover{background:var(--sel)}}
.jmore .txt{flex:1;min-width:0}
.jmore b{display:block;font-weight:600;color:var(--blue)}
.jmore small{display:block;margin-top:2px;font-size:.8125rem;color:var(--soft)}
.jmore svg{flex:none;color:var(--faint)}
.jdone{margin-top:14px;font-size:.9375rem}
.jhours{display:block;max-width:400px;margin-top:14px;overflow:visible}
.jhours .on{fill:var(--blue)}.jhours .none{fill:var(--line2)}
.jhours .med{stroke:var(--ink);stroke-width:2;stroke-dasharray:4 3}
.jhours text{font:12px system-ui,-apple-system,sans-serif;fill:var(--faint)}
.jvers li{display:grid;grid-template-columns:minmax(0,1fr) 96px auto;gap:0 12px;align-items:center;min-height:46px;padding:10px 0;border-bottom:1px solid var(--line);font-size:.9375rem}
.jvers .tr{display:block;height:8px;border-radius:4px;background:var(--del);overflow:hidden}
.jvers .tr i{display:block;height:100%;border-radius:4px;background:var(--green)}
.jvers .n{min-width:4.4em;font-size:.875rem;color:var(--soft);text-align:right}
@media (min-width:960px){
 .page.judges{max-width:1080px}
 .jcols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:48px;align-items:start}
}

/* ---- what he has read, with Mail's dot ----
   A list with dots (.rows[data-read]) gives each row a leading gutter, the dot's place, as Mail
   does. The reason starts the facts line: said while the home is unread; in Today's Unread
   ([data-read=unread]) greyed once read, until he leaves Today; elsewhere gone once read. A status
   the reason names is not said twice (.dup). A row of several homes at one address has each
   home's dot and reason, the unread first and the newest news first (pages/list.ts readOf): one
   dot shows, and the first reason. A swipe slides the row over the blue of its mark
   (.swact, lib/html.ts SWIPE); the rows let the browser scroll them up and down, and keep the
   sideways move for the swipe. */
:root{--badge:#ff3b30}
@media (prefers-color-scheme:dark){:root{--badge:#ff453a}}
.rows[data-read] .row{position:relative;overflow:hidden}
.rows[data-read] .row>a{padding-left:28px;position:relative;z-index:1;transition:transform .25s ease;touch-action:pan-y pinch-zoom}
.rows[data-read] .row.drag>a{transition:none}
.rows[data-read] .row.swiping>a{background:var(--bg)}
.rows[data-read] .row.swiping.sel>a{background:var(--sel)}
.rm{display:contents}
.udot{position:absolute;left:10px;top:21px;width:10px;height:10px;border-radius:50%;background:var(--blue);z-index:2;pointer-events:none}
.ureason{font-weight:600}
.ureason:empty{display:none}
.ureason::after{content:", ";font-weight:400;color:var(--soft)}
.rm:has(.udot)~.rm .udot,.ureason:not(:empty)~.ureason{display:none}
.u-opp{color:var(--blue)}.u-opt{color:var(--amber)}.u-price{color:var(--green)}.u-mark{color:var(--soft)}.u-gone{color:var(--ink)}
.rows[data-read] .row:not(:has(.udot)) .ureason{color:var(--soft);font-weight:500}
.rows[data-read]:not([data-read=unread]) .row:not(:has(.udot)) .ureason{display:none}
/* Someone else's answer in place of his, or his taken back: a sentence of its own
   after the facts, at body size, wrapping, never cut; shown and greyed as the reason is. */
.uline{display:block;margin-top:.375rem;font-size:1rem;font-weight:600;line-height:1.35;color:var(--ink);white-space:normal;overflow-wrap:break-word;hyphens:auto;-webkit-hyphens:auto}
.rows[data-read] .row:not(:has(.udot)) .uline{color:var(--soft);font-weight:500}
.rows[data-read]:not([data-read=unread]) .row:not(:has(.udot)) .uline{display:none}
/* At large text the told line beside the photo had a few words a line and
   broke them, and the street that says which home was cut to a letter. A row is a container: narrower
   than 17 times its own text, a row with a told line puts its words under the photo, and its street
   wraps. At the sizes most people read, its words stay beside the photo. */
.rows .row{container-type:inline-size}
@container (max-width:17em){.row:has(.kml)>a{grid-template-columns:minmax(0,1fr)}.row:has(.uline)>a{grid-template-columns:minmax(0,1fr)}.row:has(.uline) .top{flex-wrap:wrap}.row:has(.uline) .top .street{flex-wrap:wrap;white-space:normal}.row:has(.uline) .top .sn{overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto}.row:has(.kml) .top{flex-wrap:wrap}.row:has(.kml) .top .street{flex-wrap:wrap;white-space:normal}.row:has(.kml) .top .sn{overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto}}
.rows[data-read] .row:has(.udot) .state.dup,.rows[data-read=unread] .state.dup{display:none}
.swact{position:absolute;inset:0 auto 0 0;width:100%;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:4px;padding-left:22px;
  background:var(--blue);color:#fff;font:600 13px/1.2 system-ui,-apple-system,sans-serif}
.swact span{min-width:44px;text-align:center}
.swact svg{flex:none;margin-left:11px}
.swact.full{font-size:14px}
@media (prefers-reduced-motion:reduce){.rows[data-read] .row>a{transition:none}}
.sect .cnt{font-weight:400;margin-left:6px}
.sect .link{font-weight:500;font-size:.875rem}
.tabs a{position:relative}
.tbadge{position:absolute;top:1px;left:calc(50% + 5px);min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--badge);color:#fff;
  font:600 11px/18px system-ui,-apple-system,sans-serif;text-align:center;box-shadow:0 0 0 2px var(--bg);font-variant-numeric:tabular-nums}
.tbadge:empty{display:none}
/* a home's page: the way back, and Mark as unread across from it */
.hbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding-right:16px}
.hbar .acts{margin-left:auto}
/* Share: beside Mark as unread, shown by the page's script; the bar wraps at large text. */
.hbar .share{margin-left:auto;display:inline-flex;align-items:center;gap:.375rem;min-height:2.75rem;font-size:.9375rem}
.hbar .share[hidden]{display:none}
.hbar .share:not([hidden])+.acts{margin-left:0}
.share svg{width:1.125rem;height:1.125rem;flex:none}
.elsewhere{margin:.5rem 0 0;font-size:1rem;line-height:1.35;color:var(--ink)}
/* A home's strip, a line per hunt: one column at every size, each line's
   parts on their own lines but the name and its judge's word, wrapping anywhere; the panel's line raised,
   another hunt's a link in the links' blue, and the fold's summary as tall as a line. */
.hstrip{margin-top:.875rem}
.hstrip ul{display:grid;gap:2px;margin:0;padding:3px;list-style:none;border-radius:.875rem;background:var(--wash)}
.hstrip .fold ul{padding:0;background:none}
.hstrip ul li{margin:0;padding:0;border:0}
.hstrip li>a,.hstrip li.on>span{display:block;min-height:2.75rem;padding:.5625rem min(.75rem,3vw);border-radius:.6875rem;font-size:1rem;line-height:1.35;overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto;color:var(--ink);text-decoration:none}
.hstrip li.on>span{background:var(--raise);box-shadow:0 1px 2px rgba(20,24,31,.12)}
.hstrip [role=text]{display:block}
.hstrip .nm{font-weight:700}
.hstrip .nm small{font-size:.8125rem;font-weight:400;color:var(--soft)}
.hstrip .why,.hstrip .an,.hstrip .nw,.hstrip .see{display:block;font-size:.9375rem}
.hstrip .nw{color:var(--blue);font-weight:700}
.hstrip .see{color:var(--blue);font-weight:600}
/* The summary keeps its own display (list-item): WebKit has stopped telling one as a button once it was changed. */
.hstrip summary{min-height:2.75rem;padding:.5625rem min(.75rem,3vw);border-radius:.6875rem;line-height:1.35;overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto;text-decoration:none;color:var(--blue);font-size:.9375rem;font-weight:600;cursor:pointer;list-style:none}
.hstrip summary::-webkit-details-marker{display:none}
.hstrip summary::after{content:"";display:inline-block;width:.5rem;height:.5rem;margin:0 0 .1875rem .5rem;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg)}
.hstrip details[open]>summary::after{margin-bottom:-.0625rem;transform:rotate(-135deg)}
/* The welcome after a first sign-in: a card, in rem. In Today's list it
   keeps the list's gutter; on a home's page, the page's own. */
.hello{display:grid;grid-template-columns:minmax(0,1fr);gap:.75rem;margin:.25rem min(1rem,4vw) .75rem;padding:.875rem min(.875rem,4vw);border-radius:.875rem;background:var(--wash)}
.d .hello{margin:.75rem 0 .25rem}
.hello p{margin:0;font-size:1rem;line-height:1.4;overflow-wrap:break-word}
.hello form{margin:0}
.hello .btn{min-height:3rem}
/* a rename's card, in a list's header after its h1: a row of its own, in the card's words' size and ink */
.head .hello{flex:1 0 100%;margin:.25rem 0 0}
.head .hello p{color:var(--ink)}
.hbar .acts .link{min-height:44px;font-size:.9375rem}
.news{margin:6px 0 0;font-size:.875rem;font-weight:600}
.news.u-over{font-size:1rem;line-height:1.35;color:var(--ink)}
/* What someone else took off the shortlist this week: full-width links at body size. */
.trace{list-style:none;margin:0;padding:0}
.trace a{display:flex;flex-wrap:wrap;align-items:center;gap:0 .3em;box-sizing:border-box;min-height:3rem;padding:.375rem min(1rem,4vw);border-bottom:1px solid var(--line);font-size:1rem;line-height:1.35;color:var(--ink);text-decoration:none;overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto}
.trace a b{font-weight:600}
@media (min-width:960px){
 .tabs a .tbadge{position:static;margin-left:auto;box-shadow:none}
 .hbar{padding:8px 24px 0}
}
` + SAME_CSS + BUILDING_CSS;
