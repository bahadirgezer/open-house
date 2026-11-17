// The search's own styles: its map and its three screens, added to the site's one stylesheet on those pages only
// (lib/html.ts, PageOptions.css). Light and dark follow the system, as everywhere on the site.
//
// His search is a quiet tint on the map, and strong where a home can be; a limit is a thin ring, a home a small dot, one that
// would leave a hollow red one, one that would come in green. What is outlined is drawn twice, a halo in the page's colour
// under the line, and labels sit on a halo too, so both read on any fill in both themes.
//
// On a wide screen, and on a phone held sideways, the map is a pane of its own beside the search; on a phone it stands in
// the page, and on one place's page it stays at the top while the rest scrolls under it. Every size a person reads or
// touches is in rem, so the phone's text size counts.
//
// `plain` is what only a page without script shows, `live` what only the script works (search-kit.ts): told apart before
// the script runs by the browser itself (the scripting media feature), so nothing jumps; and a script that fails leaves the
// plain page (html.srchdead).

export const MAP_STYLE = `
:root{--soft2:color-mix(in srgb,var(--faint) 78%,var(--bg));--m-land:#f3f4f1;--m-line:#dcdfe0;--m-country:#b9bec5;--m-pale:#e5e9ef;--m-strong:#c8d4e5;--m-edge:#fff;--m-home:#5b6676;--m-gone:#bfc5cd;--m-hatch:#e3e5e2;--m-in:#14181f;
--m-s0:#d4ecec;--m-s1:#94cfd0;--m-s2:#4ea7a9;--m-s3:#1f7477;--m-p0:#f1e6f6;--m-p1:#dcc0e9;--m-p2:#c194d8;--m-p3:#9d62bf;--m-p4:#71399a;--m-ay:#9fd8b4;--m-ae:#f1d9a0;--m-an:#f0b2ac}
@media (prefers-color-scheme:dark){:root{--m-land:#16191d;--m-line:#2a2f36;--m-country:#444b56;--m-pale:#222831;--m-strong:#34435a;--m-edge:#0f1115;--m-home:#9aa5b5;--m-gone:#414853;--m-hatch:#22262b;--m-in:#e9ebef;
--m-s0:#1d3637;--m-s1:#22595b;--m-s2:#2f8385;--m-s3:#5bb8ba;--m-p0:#2d2234;--m-p1:#4a3158;--m-p2:#68457e;--m-p3:#8c61a6;--m-p4:#b98bd3;--m-ay:#2c5e40;--m-ae:#6b5427;--m-an:#73332e}}
.srch [hidden]{display:none!important}
@media (scripting:none){.srch .live,.cgx .ch{display:none!important}}
@media (scripting:enabled){html:not(.srchdead) .srch .plain{display:none!important}}
html.srchjs:not(.srchdead) .srch .plain{display:none!important}
html.srchdead .srch .live{display:none!important}

/* the page: its head, the map, its screen, its versions, and the bar at its foot */
.srch{display:flex;flex-direction:column;max-width:47.5rem;min-height:calc(100svh - var(--tabs));padding:14px 16px 0}
.sh>.back{margin:-8px 0 0 -16px}
.sh h1:focus,.bt:focus{outline:none}
.sb{padding-bottom:1.5rem}
.srch h2{display:flex;align-items:center;margin:1.25rem 0 .125rem;min-height:2rem;color:var(--ink);font-size:1rem;font-weight:600}
.srch .hint{margin:.25rem 0 0;color:var(--soft);font-size:.8125rem;line-height:1.4}
.sum{margin-top:.625rem;color:var(--soft);font-size:.9375rem}
.srch:not([data-screen=rest]) .sfoot{display:none}
.sfoot{padding:1rem 0 1.5rem;border-top:1px solid var(--line)}

/* a row that opens a screen: what it is, what it is set to, and under it the particulars */
.rw{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 .75rem;align-items:center;min-height:3.25rem;padding:.5rem 0;border-bottom:1px solid var(--line)}
.rw.r1,.rows2>.rw:first-child,form>.rw.pick{border-top:1px solid var(--line)}
.rw .n{grid-column:1;grid-row:1;overflow-wrap:anywhere}
.rw .w{grid-column:2;grid-row:1;display:flex;align-items:center;gap:.25rem;color:var(--soft);text-align:right}
.rw:has(small) .w{grid-row:1/span 9}
.rw small{grid-column:1;color:var(--soft);font-size:.875rem;line-height:1.35;overflow-wrap:anywhere}
.rw small.was{grid-column:2;grid-row:2;align-self:start;color:var(--soft);text-align:right}.rw:has(small.was) .w{grid-row:1}
.rw .ch,.addl .ch,.cgx .ch{flex:none;color:var(--faint)}
.rw.pick{margin-top:1rem}
.rw.pick select{appearance:none;-webkit-appearance:none;border:0;background:none;padding:0;min-height:2.75rem;width:auto;max-width:11rem;color:var(--soft);text-align:right;text-align-last:right;cursor:pointer}
.addl{display:flex;align-items:center;gap:.25rem;width:100%;min-height:3.25rem;border:0;background:none;padding:0;color:var(--blue);text-align:left;cursor:pointer}
.srch .opts{gap:.5rem;margin-top:.25rem}
.srch .opt>span{min-height:2.75rem;padding:0 1rem;font-size:.9375rem;border-radius:2rem;border-color:var(--soft2)}
.srch .opt input:checked+span{border-color:var(--ink);font-weight:600}
.srch .range{margin-top:.25rem;grid-template-columns:repeat(auto-fit,minmax(min(8rem,100%),1fr))}
.srch .range input,.srch .find input,.srch .nm input,.srch .km input{min-height:2.875rem;border-color:var(--soft2);background:var(--bg)}
.srch .range input{padding-left:max(1.75rem,28px);color:var(--ink);font-size:1rem}
.srch .sv{margin:1.25rem 0 0}

/* the search box and what it finds */
.find{margin-top:.625rem}
.find input{border-radius:.75rem}
.find li{display:flex;align-items:center;justify-content:space-between;gap:.75rem;min-height:2.875rem;padding:.25rem .125rem;border-bottom:1px solid var(--line);cursor:pointer}
.find li small{color:var(--soft);font-size:.8125rem;text-align:right}
.find li[aria-selected=true]{background:var(--sel)}
.find li[aria-disabled=true]{color:var(--soft)}
.find #pfs{color:var(--ink)}

/* while he types on a phone, the keyboard takes half the screen: the tabs make room, and the bar too for what is found or named */
@media (max-width:959px) and (pointer:coarse){html:has(.srch input[type=text]:focus) nav.tabs{display:none}.srch:has(input[type=text]:focus) .sbar{bottom:0}.srch:has(#pf:focus,#nm:focus) .sbar{position:static}.srch:has(#pf:focus,#nm:focus) .sb{padding-bottom:65svh}}

/* where: a tick a city, its postcodes folded under it */
.whd{margin-top:.375rem;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 1rem}
.whd p{color:var(--soft);font-size:.9375rem}
.whd .lay{display:flex;flex-wrap:wrap;max-width:100%;align-items:center;gap:.375rem;color:var(--soft);font-size:.875rem}
.whd .lay select{width:auto;max-width:100%;min-height:2.75rem;border:0;background:none;padding:0;color:var(--ink);font-size:.875rem;font-weight:500;cursor:pointer}
#groups{margin-top:.75rem;border-top:1px solid var(--line)}
.cgh{display:flex;flex-wrap:wrap;align-items:center;gap:0 .75rem;min-height:3.25rem;border-bottom:1px solid var(--line)}
.cgh .tk{flex:1 1 auto;display:flex;align-items:center;gap:.75rem;min-width:min-content;min-height:3.25rem;cursor:pointer}
.cgh input,.srch .pcs input{flex:none;width:1.25rem;height:1.25rem;margin:0;accent-color:var(--ink)}
.cgx{display:flex;align-items:center;gap:.25rem;min-height:3.25rem;border:0;background:none;padding:0;color:var(--soft);cursor:pointer}
.cg.out .cgx .ch{transform:rotate(180deg)}
@media (scripting:enabled){html:not(.srchdead) .cg:not(.out) .pcs{display:none}}
.srch .pcs li,.srch .pcs li:first-child{min-height:0;border-top:0}
.pcs label.pc{display:flex;flex-wrap:wrap;align-items:center;gap:0 .75rem;width:100%;min-height:2.875rem;padding-left:2rem;cursor:pointer}
.pcs label.pc .pl{flex:1;min-width:min-content}
.pcs label.pc:has(small,.lv:not(:empty)){padding-block:.5rem}
.pcs label.pc .lv{flex-basis:100%;margin:0 0 0 2rem;color:var(--soft);font-size:.8125rem}.pcs label.pc .lv:empty{display:none}
.pcs label.pc .st{color:var(--soft);font-size:.9375rem}
.pcs label.pc input:not(:checked)~.pl{color:var(--soft)}
.srch .pcs small{flex-basis:100%;margin:0 0 0 2rem;color:var(--soft);font-size:.8125rem}

/* one place: the limit, its points, its name */
.lim{margin-top:.75rem}
.dist{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 .625rem;font-size:1.3125rem;font-weight:600;letter-spacing:-.01em}
.dist small{color:var(--soft);font-size:.9375rem;font-weight:400;letter-spacing:0}
.eff{min-height:2.75rem;color:var(--soft);font-size:.9375rem}
.eff b{font-weight:600}.eff .r{color:var(--red)}.eff .g{color:var(--green)}
.lim input[type=range]{-webkit-appearance:none;appearance:none;display:block;width:100%;height:2.75rem;margin:.125rem 0 0;padding:0;border:0;background:none;touch-action:pan-y;cursor:pointer}
.lim input[type=range]::-webkit-slider-runnable-track{height:.25rem;border-radius:.125rem;background:linear-gradient(to right,var(--ink) var(--v),var(--soft2) var(--v))}
.lim input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:1.75rem;height:1.75rem;margin-top:-.75rem;border-radius:50%;border:1px solid var(--faint);background:#fff;box-shadow:0 1px 6px rgba(16,20,28,.3)}
.lim input[type=range]::-moz-range-track{height:.25rem;border-radius:.125rem;background:var(--soft2)}
.lim input[type=range]::-moz-range-progress{height:.25rem;border-radius:.125rem;background:var(--ink)}
.lim input[type=range]::-moz-range-thumb{width:1.75rem;height:1.75rem;border-radius:50%;border:1px solid var(--faint);box-sizing:border-box;background:#fff;box-shadow:0 1px 6px rgba(16,20,28,.3)}
.km{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin:.5rem 0}
.km input{width:5rem}
.pts{margin-top:.25rem}
.srch .pt{display:flex;align-items:center;border-bottom:1px solid var(--line)}
.pt .pn{flex:1;display:flex;flex-wrap:wrap;align-items:baseline;align-content:center;gap:0 .5rem;min-width:0;min-height:3rem;padding:.25rem 0;border:0;background:none;text-align:left;overflow-wrap:anywhere;cursor:pointer}
.pt small{color:var(--soft);font-size:.8125rem}
.pt .px{min-height:2.75rem;padding:0 0 0 1rem;border:0;background:none;color:var(--soft);font-size:.9375rem;cursor:pointer}
.nm{display:flex;flex-wrap:wrap;align-items:center;gap:0 .875rem;min-height:3.25rem;margin-top:1rem;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.srch .nm input{flex:1 1 9rem;width:auto;min-width:0;border:0;padding:0 .375rem;text-align:right;outline-offset:-2px}
.del{display:block;width:100%;min-height:3.25rem;border:0;background:none;padding:0;color:var(--red);text-align:left;cursor:pointer}

/* the bar; and what is scrolled to stays clear of it, and of the map at the top of a place's page */
html:has(.srch){scroll-padding-bottom:calc(var(--tabs) + 1rem)}
html:has(.sbar:not([hidden]):not(.flat)){scroll-padding-bottom:calc(var(--tabs) + 6rem)!important}
html:has(.sbar.long:not([hidden]):not(.flat):not(.one)){scroll-padding-bottom:calc(var(--tabs) + 8rem)!important}
@media (max-width:959px) and (min-height:521px){html:has(.srch[data-screen=place]){scroll-padding-top:calc(39svh + 1rem)}}
.srch .sbar{position:sticky;bottom:var(--tabs);z-index:6;display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:.25rem .875rem;margin:auto -16px 0;padding:.625rem 16px;border-top:1px solid var(--line);background:var(--bg);font-size:.9375rem;line-height:1.35}
.srch .sbar.flat{position:static}
.sbar .bt{color:var(--ink)}
.sbar .link{grid-column:2;min-height:2.75rem}
.sbar .btn{grid-column:3;min-height:2.75rem;padding:0 min(1.25rem,28px);border-radius:.75rem}
.sbar .btn[aria-disabled=true]{opacity:.4;cursor:default}
.sbar .bad{grid-column:1/-1;color:var(--red);font-weight:500}
.srch.big .sbar:not(.one){display:flex;flex-wrap:wrap;justify-content:flex-end}.srch.big .sbar:not(.one) .bt{flex:1 0 100%}.srch.big .pcs label.pc{padding-left:0}
.sbar.long .bt{grid-column:1/-1}
.srch .sbar.long:not(.one){display:flex;flex-wrap:wrap;justify-content:flex-end}.sbar.long:not(.one) .bt{flex:1 0 100%}
.didit{display:flex;align-items:center;gap:1rem;min-height:2.75rem}

/* the map */
.pcmap{position:relative;height:min(16.25rem,45svh);margin:.75rem 0 .375rem;border-radius:.875rem;overflow:hidden;background:var(--m-land)}
.pcmap .mv{position:absolute;inset:0;overflow:hidden;border-radius:inherit;touch-action:pan-x pan-y;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;cursor:default}
.pcmap .mv.dragging{cursor:grabbing!important}
.pcmap .mv:focus-visible{outline:2px solid var(--blue);outline-offset:-3px;border-radius:.875rem}
.srch[data-screen=place]{padding-top:0}
.srch[data-screen=place] .pcmap{order:-1;position:sticky;top:0;z-index:5;flex:none;height:39svh;margin:0 -16px .625rem;border-radius:0}
.srch[data-screen=place]:has(#pf:focus) .pcmap,.srch.big[data-screen=place] .pcmap{position:relative}
.srch[data-screen=place] .mv{touch-action:none;border-radius:0}
.pcsvg,.pclabels{position:absolute;inset:0;width:100%;height:100%;display:block}
.pclabels{pointer-events:none}
.pcsvg path{vector-effect:non-scaling-stroke}
.pcsvg .land{fill:var(--m-land)}
.pcsvg .nos,.pcsvg .dots,.pcsvg .rings{pointer-events:none}
.pcsvg .hatch{fill:var(--m-hatch)}
.mesh path{fill:none;stroke:var(--m-line);stroke-width:.8;stroke-linejoin:round}
.mesh .m-country{stroke:var(--m-country);stroke-width:1}
.pcsvg .pale{fill:var(--m-pale);stroke:var(--m-edge);stroke-width:1}
.pcsvg .strong{fill:var(--m-strong);stroke:var(--m-edge);stroke-width:1}
.dots path{fill:none;stroke-linecap:round}
.d-far{stroke:var(--m-gone)}.d-in{stroke:var(--m-home);opacity:.8}.d-go{stroke:var(--red)}.d-come{stroke:var(--green)}.d-edge{stroke:var(--bg)}
.rings .tint{fill:var(--ink);opacity:.05}
.rings .ring{fill:none;stroke:var(--ink);stroke-width:1.75;stroke-linejoin:round}
.fills path{stroke:var(--m-edge);stroke-width:1}
.fills path.f-s0{fill:var(--m-s0)}.fills path.f-s1{fill:var(--m-s1)}.fills path.f-s2{fill:var(--m-s2)}.fills path.f-s3{fill:var(--m-s3)}
.fills path.f-p0{fill:var(--m-p0)}.fills path.f-p1{fill:var(--m-p1)}.fills path.f-p2{fill:var(--m-p2)}.fills path.f-p3{fill:var(--m-p3)}.fills path.f-p4{fill:var(--m-p4)}
.fills path.f-ay{fill:var(--m-ay)}.fills path.f-ae{fill:var(--m-ae)}.fills path.f-an{fill:var(--m-an)}
.pcsvg .halo,.pcsvg .line{fill:none;stroke-linejoin:round;stroke-linecap:round;pointer-events:none}
.pcsvg .halo{stroke:var(--bg);stroke-width:5}
.pcsvg .line.edge{stroke:var(--m-in);stroke-width:2.2}.pcsvg .line.del{stroke:var(--red);stroke-width:1.6;stroke-dasharray:5 4}.pcsvg .halo.del{stroke-width:3.5}
.pcsvg .line.hov{stroke:var(--ink);stroke-width:1.8}.pcsvg .line.foc{stroke:var(--blue);stroke-width:2.6}
.pclabels .pl{font:400 min(.8125rem,20px) system-ui,-apple-system,"Segoe UI",sans-serif;fill:var(--soft);paint-order:stroke;stroke:var(--bg);stroke-width:3.5px;stroke-linejoin:round}
.pclabels .pl.on{fill:var(--ink)}
.pclabels .pl.city{font-weight:600;fill:var(--ink)}
.pclabels .pt{fill:var(--ink);stroke:var(--bg);stroke-width:2}
.pcmap .mzoom,.pcmap .legend,.pcmap .credit,.pcmap .mhint,.pcmap .mload,.pcmap .card,.pcmap .mcity{position:absolute;z-index:2}
.pcmap .mzoom{right:.5rem;top:.5rem;display:grid;border-radius:.625rem;overflow:hidden;background:var(--raise);box-shadow:0 1px 3px rgba(0,0,0,.16),0 0 0 1px var(--line)}
.pcmap .mzoom button{display:grid;place-items:center;width:2.75rem;height:2.75rem;max-width:56px;max-height:56px;border:0;background:none;padding:0;color:var(--ink);font-size:1.25rem;line-height:1;cursor:pointer;touch-action:manipulation}
.pcmap .mzoom button+button{border-top:1px solid var(--line)}
.pcmap .mcity{left:0;top:0;right:min(3.75rem,72px);display:flex;gap:.375rem;padding:.5rem;overflow-x:auto;scrollbar-width:none;pointer-events:none}
.pcmap .mcity button{flex:none;min-height:min(2.75rem,56px);padding:0 .875rem;border:0;border-radius:2rem;background:var(--raise);box-shadow:0 1px 3px rgba(0,0,0,.16),0 0 0 1px var(--line);font-size:min(.875rem,20px);cursor:pointer;pointer-events:auto}
.pcmap .mcity button[aria-pressed=true]{background:var(--ink);color:var(--bg);font-weight:600}
.pcmap .credit{right:.375rem;bottom:.25rem;padding:0 .3125rem;border-radius:.25rem;background:color-mix(in srgb,var(--m-land) 80%,transparent);color:var(--soft);font-size:min(.6875rem,14px)}
.pcmap .mhint{left:50%;bottom:1.75rem;transform:translateX(-50%);width:max-content;max-width:calc(100% - 2rem);padding:.5rem .875rem;border-radius:.875rem;background:var(--ink);color:var(--bg);font-size:.875rem;text-align:center;pointer-events:none}
.pcmap .mload{left:1rem;right:1rem;top:50%;transform:translateY(-50%);color:var(--soft);font-size:.875rem;text-align:center}
.pcmap .legend{left:.5rem;bottom:.5rem;display:flex;flex-wrap:wrap;gap:0 .625rem;max-width:min(26rem,calc(100% - 9rem));padding:.375rem .5rem;border-radius:.5rem;background:var(--raise);box-shadow:0 1px 3px rgba(0,0,0,.16),0 0 0 1px var(--line);color:var(--soft);font-size:.75rem;line-height:1.5;pointer-events:none}
.legend:empty{display:none}
#lgd{display:flex;flex-wrap:wrap;gap:0 .75rem;margin-top:.25rem;color:var(--soft);font-size:.8125rem;line-height:1.6}#lgd:empty,#lgd .lt{display:none}
.pcmap .legend .lt{flex-basis:100%;color:var(--ink);font-weight:600}
.legend i{display:inline-block;width:.625rem;height:.625rem;margin-right:.25rem;border-radius:2px;background:var(--m-land);box-shadow:inset 0 0 0 1px var(--soft2)}
.legend i.hatched{background:repeating-linear-gradient(135deg,var(--m-hatch) 0 1.5px,var(--m-land) 1.5px 4px)}
.legend i.edge{height:0;border-top:2.2px solid var(--m-in);border-radius:0;box-shadow:none;vertical-align:.1875rem}
.legend i.f-s0{background:var(--m-s0)}.legend i.f-s1{background:var(--m-s1)}.legend i.f-s2{background:var(--m-s2)}.legend i.f-s3{background:var(--m-s3)}
.legend i.f-p0{background:var(--m-p0)}.legend i.f-p1{background:var(--m-p1)}.legend i.f-p2{background:var(--m-p2)}.legend i.f-p3{background:var(--m-p3)}.legend i.f-p4{background:var(--m-p4)}
.legend i.f-ay{background:var(--m-ay)}.legend i.f-ae{background:var(--m-ae)}.legend i.f-an{background:var(--m-an)}

/* the card of an area, on Where */
.pcmap .card{left:.5rem;top:.5rem;z-index:3;width:min(18.75rem,calc(100% - 1rem));padding:.6875rem .75rem .75rem;border-radius:.75rem;background:var(--raise);box-shadow:0 10px 30px rgba(0,0,0,.18),0 0 0 1px var(--line);font-size:.875rem}
.pcmap .card.hover{pointer-events:none}
.pcmap .card.sheet{left:.5rem;right:.5rem;top:auto;bottom:.5rem;width:auto;max-height:calc(100% - 1rem);overflow-y:auto}
.card .ch{display:flex;align-items:flex-start;gap:.5rem;color:var(--ink)}
.card .cn{flex:1;min-width:0;font-size:.9375rem;font-weight:600}
.card .cx{position:relative;flex:none;width:1.75rem;height:1.75rem;border:0;border-radius:50%;background:var(--wash);color:var(--soft);font-size:1.125rem;line-height:1;cursor:pointer}
.card .cx::after{content:"";position:absolute;inset:-.5rem}
.card .nms,.card .cs,.card .no{color:var(--soft);font-size:.8125rem}
.card .cs.in{color:var(--ink);font-weight:500}
.card .facts{margin-top:.375rem;font-size:.8125rem}
.card .btn{width:100%;min-height:2.75rem;margin-top:.5rem}

@media (forced-colors:active){.lim input[type=range]::-webkit-slider-runnable-track{border:1px solid CanvasText}.lim input[type=range]::-moz-range-track{border:1px solid CanvasText}.sbar .btn{border:1px solid ButtonText}.pcmap .mcity button[aria-pressed=true]{outline:2px solid Highlight}}
@media (pointer:fine){.pcmap .mzoom button{width:2.25rem;height:2.25rem}}

/* a wide screen, and a phone held sideways: the search in a column, the map a pane beside it */
@media (min-width:960px),(orientation:landscape) and (max-height:520px){
.srch,.srch[data-screen=place]{width:var(--pcform);max-width:none;padding:1.25rem 1.5rem 0}
.srch .pcmap,.srch[data-screen=place] .pcmap,.srch[data-screen=place]:has(#pf:focus) .pcmap,.srch.big[data-screen=place] .pcmap{position:fixed;order:0;z-index:4;top:0;right:0;bottom:0;left:var(--pcleft);height:auto;margin:0;border-radius:0;border-left:1px solid var(--line)}
.srch .pcmap .mv{border-radius:0;touch-action:none}
.srch .sbar{margin:auto -1.5rem 0;padding:.75rem 1.5rem}
.sh>.back{margin:-.5rem 0 0 -.625rem}
}
@media (min-width:960px){
:root{--pcform:26.25rem;--pcleft:calc(216px + var(--pcform))}
.srch{min-height:100vh}
.srch .sbar{bottom:0}
}
@media (orientation:landscape) and (max-height:520px) and (max-width:959px){
:root{--pcform:min(24rem,54vw);--pcleft:calc(var(--pcform) + env(safe-area-inset-left))}
.srch,.srch[data-screen=place]{padding:.25rem 1rem 0}
.srch .pcmap,.srch[data-screen=place] .pcmap{bottom:var(--tabs)}
/* the bar runs under the column and the map both, on one line: beside the column's own words it would cover them */
.srch .sbar{position:fixed;left:0;right:0;z-index:7;margin:0;padding:.375rem max(1rem,env(safe-area-inset-right)) .375rem max(1rem,env(safe-area-inset-left))}
.srch .sbar.long:not(.one){display:grid}.srch .sbar.long .bt{grid-column:1}
.srch:has(.sbar:not([hidden]):not(.flat)){padding-bottom:3.75rem}
.srch:has(.sbar:not([hidden]):not(.flat)) .pcmap,.srch[data-screen=place]:has(.sbar:not([hidden]):not(.flat)) .pcmap{bottom:calc(var(--tabs) + 3.5rem)}
}
`;
