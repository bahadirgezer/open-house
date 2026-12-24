// The page of rooms' own styles (pages/rooms.ts), poured in after the site's on that page alone. A phone has one column: the bar, the map, the names of
// the rooms, the photos; the one place that asks lies under the map and over the photos, so nothing under it moves. Where the photos are not sorted by
// room yet the names stand over the question and the photos begin under it (`loose`). From 960 px, and on a phone on its side, the question and the map
// stand beside the photos and stay. Without a building there is neither (`bare`). Of photos each is whole: a row has one height, and a photo is as wide
// as its shape asks. --dk is the height of the home's tallest question, --top what stands over the photos on a wide
// screen, --pad how much lower a phone's list begins under a question at its very top, --over how much of the window is stuck over the list (map/rooms-client.ts).

/** The question and the map beside the photos: a computer, a tablet on its side, a phone on its side. */
export const BESIDE = '(min-width:960px),(min-width:640px) and (max-height:520px)';
/** A phone on its side: too low for a map and a question that both stay whole. */
const LOW = '(min-width:640px) and (max-height:520px)';
/** A window too low for anything to stay in it: a page made four times as large, a small phone on its side. */
export const FLAT = '(max-width:639px) and (max-height:480px)';

export const ROOMS_CSS = `
:root{--line2:#c9ced6}@media (prefers-color-scheme:dark){:root{--line2:#3a4049}}
body.rooming{overflow-anchor:none}body.rooming .main{padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left)}
.rms{--bar:3rem;--map:max(28vh,186px);position:relative}@supports (height:1dvh){.rms{--map:max(28dvh,186px)}}
.rms h1,.rms h2,.rms h3,.rms p{margin:0}
/* Where one is shows for the keyboard; a finger or a mouse gets no ring for what the page itself goes to. */
.hand :focus-visible,.hand .mend:focus-within{outline:0}.rms:not(.hand) :is(.dock,.film):focus-visible{outline:2px solid var(--blue);outline-offset:-2px}

/* the bar, the names of the rooms, the map and the question */
.rm-top{position:sticky;top:0;z-index:12;display:flex;flex-direction:column}
.rm-bar{height:var(--bar);display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px;padding:0 16px;background:var(--bg);border-bottom:1px solid var(--line)}
.rm-bar h1{font-size:1rem;line-height:1.15;text-align:center;letter-spacing:0;min-width:0}.rm-bar h1 small{display:block;max-width:46vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400;font-size:.8125rem;color:var(--soft)}
.rm-bar .back{justify-self:start;max-width:100%;margin-left:-6px;padding:0;white-space:nowrap;overflow:hidden}
.rm-u{justify-self:end;max-width:100%}.un{display:grid;justify-items:end;align-content:center;min-height:44px;max-width:100%;padding:0;border:0;background:none;color:var(--blue);font-size:.9375rem;line-height:1.15;cursor:pointer;touch-action:manipulation}
.un small{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.8125rem;color:var(--soft)}
.rm-say{order:1;display:flex;flex-wrap:wrap;gap:2px 16px;padding:9px 16px;background:var(--wash);border-bottom:1px solid var(--line);font-size:.9375rem;line-height:1.35}.rm-say:empty{display:none}.rm-say p{max-width:44rem}
.side{order:2;position:relative;z-index:9}.mp{position:relative;height:var(--map);background:var(--land);overflow:hidden;-webkit-user-select:none;user-select:none}
.dock{position:absolute;inset:100% 0 auto;max-height:45vh;overflow:auto;overscroll-behavior:contain;padding:9px 16px 0;background:var(--bg);border-bottom:1px solid var(--line2);box-shadow:0 10px 18px -14px rgba(0,0,0,.45);outline:0}.dock:empty{display:none}.dock:has([data-side]){min-height:var(--dk)}@supports (height:1dvh){.dock{max-height:45dvh}}
.jump{order:3;z-index:7;display:flex;gap:6px;overflow-x:auto;padding:8px 16px;background:var(--bg);border-bottom:1px solid var(--line);scrollbar-width:none}.jump::-webkit-scrollbar{display:none}
.jump a{position:relative;flex:none;display:inline-flex;align-items:center;min-height:34px;padding:0 13px;border:1px solid var(--line2);border-radius:18px;background:var(--bg);font-size:.875rem;white-space:nowrap;touch-action:manipulation}
.jump a[aria-current=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}.jump a::before{content:"";position:absolute;inset:-6px -4px}.jump .q::after{content:"";width:7px;height:7px;border-radius:4px;background:var(--blue);margin-left:7px}
.dq:has(>.ends:empty){padding-bottom:6px}
.dq-t{display:flow-root;min-height:3.75rem}.skt{float:right;width:72px;height:60px;margin-left:12px;border:1px solid var(--line2);border-radius:6px;background:#fff;overflow:hidden}.skt img{display:block;width:100%;height:100%;object-fit:contain}.vw-d .skt{display:none}.dq .q{line-height:1.3}.dq .q b{font-weight:600}.dq .h{font-size:.875rem;color:var(--soft);line-height:1.35}
.pick{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:4px}.pick.three{grid-template-columns:repeat(3,minmax(0,1fr))}.pick.three button{padding-inline:6px}.pick.three span{gap:4px}@media (max-width:350px){.pick.three{grid-template-columns:repeat(2,minmax(0,1fr))}}
.pick button{display:grid;align-content:center;gap:1px;min-width:0;min-height:50px;padding:5px 10px;border:1px solid var(--line2);border-radius:9px;background:var(--bg);text-align:left;overflow-wrap:anywhere;cursor:pointer;touch-action:manipulation}
.pick b{font-size:.9375rem;font-weight:600;line-height:1.2}.pick span{display:flex;align-items:center;gap:5px;color:var(--soft);font-size:.8125rem;line-height:1.25}.pick em{font-style:normal;font-size:.8125rem;line-height:1.25;font-weight:400;color:var(--soft)}
.pick i{flex:none;width:13px;height:15px;background:currentColor;clip-path:polygon(50% 0,92% 48%,64% 48%,64% 100%,36% 100%,36% 48%,8% 48%)}
.pick.alike span{color:var(--ink);font-weight:600}.pick [aria-pressed=true]{background:#1f5fbf;border-color:#1f5fbf;color:#fff}.pick [aria-pressed=true] :is(span,em){color:rgba(255,255,255,.92)}.pick .going{border:1px dashed #fff}.pick button:disabled{opacity:1;cursor:default}
.pick.who button{grid-template-columns:72px minmax(0,1fr);align-items:center;gap:10px;padding:5px}.pick.who img{width:72px;height:50px;object-fit:cover;border-radius:6px}
.dq-t>.link[data-undo]{float:right;position:relative;height:1.3rem;margin-left:16px;font-size:.9375rem;line-height:1.3rem}.dq-t>.link[data-undo]::after{content:"";position:absolute;inset:-9px -16px -15px -14px}
.cut::after{content:"";position:sticky;bottom:0;display:block;height:34px;margin:-34px -16px 0;background:linear-gradient(transparent,var(--bg) 88%);pointer-events:none}
.ends{display:flex;flex-wrap:wrap;align-items:center;gap:0 16px;font-size:.875rem}.ends [data-next]{margin-left:auto}@media (min-width:375px){.loose .ends .mend{margin-left:auto}.loose .ends [data-next]~.mend{margin-left:0}}.ends .link{position:relative;min-height:44px;display:inline-flex;align-items:center;font-size:inherit}.ends .link::after{content:"";position:absolute;inset:0 -8px}.ends .mend{display:inline-flex;align-items:center;min-height:44px}.dock .ends .mend select{inset-block:0;height:100%;min-height:0}
@media (hover:hover){.pick button[aria-pressed=false].hv{border-color:var(--blue);box-shadow:inset 0 0 0 1px var(--blue)}.lb:not(.on).hv{color:var(--blue)}.jump a:not([aria-current]):hover{border-color:var(--faint)}}

/* the map */
.mp svg{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:manipulation}.mp.asks svg{cursor:pointer}
.mp .st{fill:var(--road)}.mp .bd{fill:var(--roof);stroke:var(--land)}.mp .me{fill:var(--home)}
.mp .w,.mp .wb,.mp .no,.mp .ld{fill:none;stroke-linecap:round;stroke-linejoin:round}.mp .w{stroke:var(--wall)}.mp.air .w{stroke:#fff}.mp .wb{stroke:rgba(10,14,20,.55)}.mp .w.dim{opacity:.5}.mp .w.on{stroke:#2f7df0}.mp .w.hv:not(.on){stroke:#8fbaff;opacity:1}
.mp .no{stroke:var(--faint);opacity:.8}.mp.air .no{stroke:#c3c8cf}.mp .ld{stroke:var(--wall);stroke-width:1.5}.mp.air .ld{stroke:#fff;opacity:.9}
.lb{position:absolute;transform:translate(-50%,-50%);z-index:2;padding:6px 10px;border-radius:8px;background:var(--raise);color:var(--ink);font-size:.8125rem;font-weight:600;line-height:1.2;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.28)}
.lb.can{cursor:pointer;touch-action:manipulation}.lb.can::after{content:"";position:absolute;inset:-9px -4px}.lb.on{background:#1f5fbf;color:#fff}
.mp-t{position:absolute;right:10px;top:10px;z-index:3;display:flex;border-radius:8px;background:var(--raise);box-shadow:0 1px 3px rgba(0,0,0,.28)}
.mp-t button{position:relative;border-radius:8px;min-height:34px;padding:0 11px;border:0;background:none;font-size:.8125rem;cursor:pointer;touch-action:manipulation}.mp-t button::after{content:"";position:absolute;inset:-10px 0 0}.mp-t :first-child::after{left:-6px}.mp-t :last-child::after{right:-10px}.mp-t [aria-pressed=true]{background:var(--sel);color:var(--blue);font-weight:600}
.north{position:absolute;right:12px;bottom:10px;z-index:2;font:600 .8125rem/1 system-ui;text-align:center;pointer-events:none}.north::before{content:"▲";display:block;font-size:.6875rem}.mp.air .north{color:#fff;text-shadow:0 0 3px #000}
.by{position:absolute;left:8px;right:36px;bottom:6px;z-index:2;font-size:.6875rem;line-height:1.2;color:var(--soft);pointer-events:none}.mp.air .by{color:#fff;text-shadow:0 0 3px #000,0 0 3px #000}.mp.full .by{left:166px;text-align:right}

/* the rooms, and what is said of each */
.ls{padding:var(--pad,0px) 16px max(48px,calc(100vh - var(--bar) - var(--map) - 201px))}.bare .mp{display:none}.bare .side{height:0;border:0;overflow:visible}.bare .dq-t{min-height:0}.bare .ls,.loose .ls{padding-bottom:calc(48px + env(safe-area-inset-bottom))}
.sec{padding:18px 0 24px;border-bottom:1px solid var(--line)}.sec-h{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;align-items:baseline}
.sec h2{font-size:1.1875rem;line-height:1.25;overflow-wrap:anywhere}.sec-h small{display:inline-block;font-size:.875rem;font-weight:400;color:var(--soft)}
.sec .ln{margin-top:3px;font-size:.9375rem;line-height:1.4}.sec .ln b{font-weight:600}.sec .ln span{color:var(--soft)}.ls .wy{margin-top:3px;max-width:44rem;color:var(--soft);font-size:.875rem;line-height:1.45}.ls .wy.over{padding-top:14px}.wy.over b{font-weight:600;color:var(--ink)}
.ls :is(a,button,select,input,summary){scroll-margin-top:var(--over,0px)}.ls .link,.rm-say .link,.dq .link{font-size:inherit;min-height:0;padding:0}.ends .link.link{min-height:44px}.ls [data-ask]{position:relative}.ls [data-ask]::after{content:"";position:absolute;inset:-11px -8px}.ls .wy a{position:relative;z-index:1}
.np{padding:12px 0 2px;margin-top:10px;border-top:1px solid var(--line)}.np h3{font-size:1rem;line-height:1.3;font-weight:600;overflow-wrap:anywhere}
.nm{width:100%;padding:0;border:0;border-bottom:2px solid var(--blue);border-radius:0;background:none;color:var(--ink);font:inherit;font-weight:700;outline:0}.dq .nm{font-size:1rem}
.mend{position:relative;color:var(--blue);font-size:.875rem;white-space:nowrap;cursor:pointer}.mend select{position:absolute;inset:-9px -8px;width:calc(100% + 16px);height:calc(100% + 18px);opacity:0;font-size:16px;cursor:pointer}.mend:focus-within{outline:2px solid var(--blue);outline-offset:3px;border-radius:3px}
.add{padding:18px 0;border-bottom:1px solid var(--line)}.add .mend{font-size:.9375rem}.ls .rest{padding-top:14px;font-size:.875rem;color:var(--soft)}
.st{display:flex;align-items:center;gap:8px;margin-top:6px;font-size:.9375rem;line-height:1.35}.st p{order:1;min-width:0;margin-left:6px}.step{flex:none;align-self:flex-start;width:44px;height:44px;border:1px solid var(--line2);border-radius:8px;background:var(--bg);font-size:1.125rem;cursor:pointer;touch-action:manipulation}.step:disabled{opacity:.35;cursor:default}

/* its photos */
.shots{--h:113px;--g:10px;display:flex;flex-wrap:wrap;gap:var(--g);margin-top:12px}.shot.lg{--h:226px}
.shot{margin:0;flex:var(--r) 1 calc(var(--r)*var(--h));max-width:min(100%,calc(var(--r)*var(--h)*1.35));min-width:0}
.shot .im{display:block;position:relative;width:100%;aspect-ratio:var(--r);border-radius:6px;overflow:hidden;background:var(--wash);cursor:zoom-in;touch-action:manipulation}.shot .im img{display:block;width:100%;height:100%;object-fit:cover}.shot.any .im img{object-fit:contain}
.shot .im i{position:absolute;left:6px;bottom:6px;padding:3px 6px;border-radius:4px;background:rgba(14,18,24,.72);color:#fff;font:600 .8125rem/1 system-ui}.shot figcaption{padding-top:4px;font-size:.8125rem;line-height:1.3;color:var(--soft);overflow-wrap:anywhere}
.lost img{visibility:hidden}.im .gone{position:absolute;inset:0;display:grid;place-items:center;padding:8px 10px 26px;color:var(--soft);font-size:.8125rem;line-height:1.3;text-align:center}
.loose .shots{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}.loose .shot{max-width:none}

/* a photo, large: a page of its own on a phone, with the question under it; over the photos where the map stands beside them */
.vw{position:fixed;inset:0;z-index:30;display:flex;flex-direction:column;background:var(--bg)}
.vw header{flex:none;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px;height:var(--bar);padding:0 16px;border-bottom:1px solid var(--line)}.vw header .link{justify-self:start;min-height:44px;font-size:.9375rem;white-space:nowrap}
.vw h2{min-width:0;font-size:1rem;line-height:1.15;text-align:center}.vw h2 small{display:block;max-width:46vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400;font-size:.8125rem;color:var(--soft)}.vw header em{justify-self:end;font-style:normal;font-size:.8125rem;color:var(--soft)}
.vw .jump{order:0;flex:none}.film{position:relative;flex:1 1 0;min-height:40vh;display:flex;gap:8px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:none;background:var(--wash);outline:0}.film::-webkit-scrollbar{display:none}
.pg{position:relative;flex:none;height:100%;aspect-ratio:var(--r);max-width:100vw;touch-action:manipulation}.pg.up{max-width:none}@media (hover:none){.film{scroll-snap-type:x mandatory}.pg{scroll-snap-align:center}}.pg:first-child{margin-left:auto}.pg:last-child{margin-right:auto}.pg img{display:block;width:100%;height:100%;object-fit:contain;-webkit-user-select:none;user-select:none;-webkit-user-drag:none}
.vw-f{flex:none;display:flex;justify-content:space-between;align-items:center;gap:18px;min-height:3.75rem;padding:8px 16px;font-size:.875rem;line-height:1.3;color:var(--soft)}.vw-f p{margin:0;min-width:0;overflow-wrap:anywhere}.vw-f .mend{display:inline-block;padding:9px 0}
.vw-d{flex:0 1 var(--dk,0px);min-height:0;overflow:auto;overscroll-behavior:contain;border-top:1px solid var(--line)}.bare .vw-d{flex:none}.vw-d .dock.dock{position:static;min-height:0;max-height:none;overflow:visible;border:0;box-shadow:none;padding-bottom:max(6px,env(safe-area-inset-bottom))}
.nx{position:absolute;top:calc(var(--bar) + 38%);display:none;width:44px;height:44px;border:0;border-radius:22px;background:var(--raise);color:var(--ink);font-size:1.5rem;line-height:1;box-shadow:0 1px 4px rgba(0,0,0,.3);cursor:pointer}.nx.l{left:12px}.nx.r{right:12px}.nx:disabled{display:none!important}@media (hover:hover){.nx{display:block}.film{cursor:grab}.pg{cursor:zoom-in}.pg.up{cursor:zoom-out}}

/* a page without script: each question as a form where its room is */
.nos{display:grid;gap:8px;padding:10px 0;font-size:.9375rem}.nos form{display:flex;flex-wrap:wrap;gap:6px}.nos button{min-height:44px;padding:4px 12px;border:1px solid var(--line2);border-radius:9px;background:var(--bg);text-align:left}.nos button small{display:block;color:var(--soft)}
.nos [aria-pressed]{background:#1f5fbf;border-color:#1f5fbf;color:#fff}.nos [aria-pressed] small{color:inherit}.nos summary{min-height:44px;display:flex;align-items:center;color:var(--blue)}.nos :is(input[type=text],select){min-height:44px;padding:0 10px;border:1px solid var(--line2);border-radius:9px;background:var(--bg);font:inherit}

/* A phone: the map takes what the home's tallest question leaves of the screen, and 200 px under it stay a photo's. By the small height of the screen, for the browser's own bars come and go. */
@media (max-width:959px) and (min-height:521px),(max-width:639px){
.rms{--map:clamp(117px,calc(100vh - var(--bar) - 200px - var(--dk)),max(28vh,186px))}@supports (height:1svh){.rms{--map:clamp(117px,calc(100svh - var(--bar) - 200px - var(--dk)),max(28svh,186px))}}
.loose .side{position:static}.loose .jump{z-index:10}.loose .dock{min-height:var(--dk)}.loose{--map:clamp(96px,min(28vh,calc(100vh - var(--bar) - 313px - var(--dk))),40vh)}.loose:not(.bare) .ls{padding-top:var(--dk)}
@supports (height:1dvh){.loose{--map:clamp(96px,min(28dvh,calc(100dvh - var(--bar) - 313px - var(--dk))),40dvh)}}}
@media (max-width:639px) and (max-height:720px){.pick:not(.three):has(>:nth-child(5)) button{min-height:46px;padding-block:3px}.loose .dq-t{min-height:3.5625rem}.loose .pick button{min-height:46px;padding-block:3px}.loose .dock{padding-top:6px}.loose .dq{padding-bottom:2px}.loose .dq .q{line-height:1.2}}
@media (min-width:640px){.shots{--h:180px}.shot.lg{--h:364px}.pick:not(.three,.who){grid-template-columns:repeat(4,minmax(0,1fr))}.pick:not(.three,.who):has(>:nth-child(5)){grid-template-columns:repeat(3,minmax(0,1fr))}.loose .shots{grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}}
@media ${BESIDE}{
.rms{display:grid;grid-template-columns:minmax(0,1fr) clamp(300px,36vw,620px);grid-template-rows:auto auto auto 1fr}.rm-top{display:contents}.bare .none{max-width:44rem}
.rm-bar,.rm-say,.jump{grid-column:1/3;position:sticky;padding-inline:24px}.rm-bar{grid-row:1;top:0;z-index:12}.rm-say{grid-row:2;top:var(--bar);z-index:11}.jump{grid-row:3;top:calc(var(--bar) + var(--say,0px));z-index:10}
.side{grid-column:2;grid-row:4;position:sticky;top:var(--top,6.1875rem);height:calc(100vh - var(--top,6.1875rem));border-left:1px solid var(--line)}.mp{position:absolute;inset:0;height:auto}
.dock{position:relative;inset:auto;z-index:4;padding:16px 18px 0;max-height:80%;overscroll-behavior:auto}.dq{padding-bottom:8px}.sec-h{grid-template-columns:auto auto;justify-content:start;column-gap:18px}.dq .q{font-size:1.0625rem}.dq .h{margin-top:2px}.dq-t{min-height:4.125rem}
.mp.full .mp-t{right:auto;left:10px;top:auto;bottom:10px}.mp.full .mp-t button::after{top:0;bottom:-10px}
.pick,.pick:not(.three,.who),.pick:not(.three,.who):has(>:nth-child(5)){grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px}.pick.three{gap:8px}.pick button{min-height:56px;padding:7px 12px}.pick.who{grid-template-columns:minmax(0,1fr)}
.ls{grid-column:1;grid-row:4;min-width:0;padding:0 24px 55vh}.shots,.loose .shots{--g:12px}.bare .ls{grid-column:1/3}.bare .dock{position:absolute;inset:0 0 auto;max-height:none;border-left:1px solid var(--line2);border-radius:0 0 0 12px}
.vw{inset:auto;left:var(--l);width:var(--w);top:var(--t);bottom:0;z-index:8}.vw-d{display:none}.vw header,.vw-f{padding-inline:24px}.film{min-height:0}.pg:not(.up){max-width:var(--w)}
@supports (height:1dvh){.side{height:calc(100dvh - var(--top,6.1875rem))}}}
@media (min-width:960px){.jump{flex-wrap:wrap;overflow:visible;row-gap:10px}.shots{--h:150px}.shot.lg{--h:330px}.lb{padding:8px 12px;font-size:.875rem}}
@media (min-width:1700px){.shots{--h:200px}.shot.lg{--h:340px}.loose .shots{grid-template-columns:repeat(auto-fill,minmax(330px,1fr))}}
@media ${LOW}{.side{display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain}.mp{position:relative;inset:auto;flex:1 0 180px}.dock{order:-1;flex:none;max-height:none;overflow:visible;box-shadow:none;border-bottom:1px solid var(--line);padding:8px 14px 0}.dq .q{font-size:.9375rem}.dq-t{min-height:0}
.pick,.pick:not(.three,.who){margin-top:6px;gap:6px}.pick button{min-height:42px;padding:3px 9px}.pick.three span{font-size:.75rem}.ends{gap:0 12px;font-size:.8125rem}.ends .link.link,.ends .mend{min-height:32px;font-size:inherit}.rms{grid-template-columns:minmax(0,1fr) 42vw}.jump{position:static;flex-wrap:nowrap;overflow-x:auto}.shots{--h:120px}.shot.lg{--h:210px}}
@media ${FLAT}{.rm-top{position:relative}.side,.bare .side{height:auto}.side .dock.dock{position:relative;inset:auto;min-height:0;max-height:none;box-shadow:none}.loose .side{display:contents}.loose .mp{order:2}.loose .side .dock.dock{order:4}.rms .ls.ls{padding-top:0}
.vw{overflow:auto}.film{flex:none;height:62vh}.vw-d.vw-d{flex:none;overflow:visible}}
@media (forced-colors:active){.pick [aria-pressed=true],.jump a[aria-current=true],.mp-t [aria-pressed=true],.lb.on{background:Highlight;color:HighlightText;forced-color-adjust:none}.pick [aria-pressed=true] :is(span,em){color:inherit}.jump .q::after{background:Highlight;forced-color-adjust:none}}
@media (prefers-reduced-motion:no-preference){.mp .w,.lb{transition:stroke .15s,background .15s,color .15s}}
`;

/** For a page without script: what only a script can do is not there. */
export const NO_SCRIPT = '<noscript><style>.rms{--dk:0px!important;--pad:0px!important}.side,.mend,.un[data-undo],.step[data-floor],[data-ask]{display:none}</style></noscript>';
