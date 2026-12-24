// The sun map's styles (pages/map-sun.ts, map/sun-tab.ts), poured in after the map tab's own (lib/map-style.ts). Three layouts: on a
// phone the sheet stands at the foot of the map, over the tabs' bar, and is pulled down to its first line; on a phone on its side and
// from 960 px it is a panel at the left, under the switch. Yellow means one thing here too: the sun shines there. Classes begin with
// ms-, the flat map's dots with sp and p0 to p4 (map/sun-sheet.ts state). As in the map tab's styles, nothing here makes a stacking
// context round the filters, so their sheet rises over this one and over the tabs.

/** Where the sheet is a panel beside the map. */
const SIDEWAYS = '(orientation:landscape) and (max-height:520px) and (min-width:560px)', BESIDE = `(min-width:960px),${SIDEWAYS}`;
const EASE = 'cubic-bezier(.22,.8,.26,1)';

export const SUNMAP_CSS = `
/* A dot: yellow in the sun, grey out of it; its edge, and round the yellow a thin dark line, or it is lost on a light map. The noise from
   55 dB (lo) to 75 and more (hi): violet, so that yellow stays the sun's. The floods in the three blues of their own map. */
:root{--sd-yes:#ffc42e;--sd-rim:#8a5a00;--sd-no:#5d6673;--sd-dim:#5d6673;--sd-none:#fff;--sd-edge:#fff;--ns-lo:#d9c6ec;--ns-hi:#4d1177;--grab:#8b929d;--bare:#e6e9ee}
@media (prefers-color-scheme:dark){:root{--sd-yes:#ffd43b;--sd-rim:#ffd43b;--sd-no:#78849a;--sd-dim:#98a2b0;--sd-none:#0f1115;--sd-edge:#0f1115;--ns-lo:#5a3f74;--ns-hi:#eab4ff;--grab:#6b7380;--bare:#465063}}
.sp{fill:none;stroke-linecap:round}.pe{stroke:var(--sd-edge)}.pr{stroke:var(--sd-rim)}.p0{stroke:var(--sd-dim)}.p1,.p3{stroke:var(--sd-no)}.p2,.p4{stroke:var(--sd-yes)}.ph{stroke:var(--sd-none)}

/* Homes or Sun, beside the filters */
.ms-bar{display:flex;flex-wrap:wrap;align-items:center;gap:0 8px}
.ms-bar .fbar{flex:1 1 8rem;min-width:0;margin:0 0 0 -12px;padding:4px 0 4px 12px}
.ms-sw{position:relative;flex:none;margin:4px 0}.ms-sw a{padding:0 12px;font-size:.9375rem;touch-action:manipulation}.ms-sw a.on{font-weight:600}
/* A filter's own pill goes on behind the switch: it fades there, and is not cut. */
@media (max-width:959px){.ms-sw::before{content:"";position:absolute;right:100%;top:-4px;bottom:-4px;width:32px;background:linear-gradient(90deg,transparent,var(--raise) 22px);pointer-events:none}}
.ms-back{flex:1 1 8rem;min-width:0;padding:0 8px 0 0;overflow:hidden;white-space:nowrap}
.tm.from .ms-bar .fbar{display:none}
.tm:not(.insun) .ms,.tm:not(.insun) .ms-btns,.tm:not(.insun) .ms-lay,.tm:not(.insun) .ms-notes,.tm.insun .tm-h,.tm.insun .tm-bar,.tm.insun .tm-lg,.tm.insun .tm-hid,.tm.insun .tm-hist,.tm.insun .tm-ax,.tm.insun .tm-off,.tm.insun .tm-side{display:none}
.tm-acts{flex-wrap:wrap}.tm-acts .btn{flex:1 1 auto;padding:0 12px;white-space:nowrap}
@media (max-width:959px){.tm.insun .tm-vw{padding:2px 12px}}

/* the drawing over the flat map, and what stands on it */
.ms-3d{position:absolute;inset:0;z-index:2;overflow:hidden;opacity:0;visibility:hidden;color:var(--ink);touch-action:none;transition:opacity .22s,visibility 0s .22s}
.ms-3d.up{opacity:1;visibility:visible;transition:opacity .22s}
.ms-3d:focus{outline:none}.ms-3d:focus-visible::after{content:"";position:absolute;inset:3px;z-index:1;border:3px solid var(--blue);border-radius:6px;box-shadow:0 0 0 2px var(--bg),inset 0 0 0 2px var(--bg);pointer-events:none}
.ms-3d canvas{position:absolute;inset:0;width:100%;height:100%;display:block}.ms-3d canvas+canvas{pointer-events:none}
.tm.insun .mfoot{bottom:var(--ms-b,0px);left:var(--ms-l,0px)}.tm.insun:not(:has(.ms.drag)) .mfoot{transition:bottom .36s ${EASE}}
.ms-btns{position:absolute;right:calc(10px + env(safe-area-inset-right));top:76px;display:grid;gap:8px}
.ms-btns button{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:12px;background:var(--bg);color:var(--ink);font-size:min(.9375rem,20px);font-weight:600;box-shadow:var(--tm-shadow);cursor:pointer;touch-action:manipulation}
/* Where a tall sheet leaves too little for a column of them: a row, from the same corner. */
.ms-btns.along{grid-auto-flow:column;direction:rtl}.ms-btns.along+.ms-lay{right:calc(10px + env(safe-area-inset-right));margin-top:52px}
.ms-btns button[hidden]{display:none}.ms-btns [aria-expanded=true]{background:var(--ink);color:var(--bg)}
.ms-btns svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.ms-btns svg:has(.n){width:30px;height:30px;stroke:none}.ms-btns .n{fill:var(--red)}.ms-btns .s{fill:var(--faint)}
.ms-lay{position:absolute;right:calc(62px + env(safe-area-inset-right));top:76px;z-index:6;width:min(15.5rem,calc(100% - 82px));padding:10px 14px;border-radius:14px;background:var(--bg);box-shadow:var(--tm-shadow)}
.ms-lay[hidden]{display:none}.ms-lay p{margin:8px 0 2px;font-size:.8125rem;line-height:1.35;color:var(--soft)}
.ms-two{display:grid;grid-template-columns:1fr 1fr;gap:2px;margin-bottom:6px;padding:3px;border-radius:10px;background:var(--wash)}
.ms-lay button{border:0;background:none;padding:0;cursor:pointer;touch-action:manipulation}
.ms-two button{min-height:44px;border-radius:8px;font-size:.9375rem;color:var(--soft)}.ms-two [aria-pressed=true]{background:var(--raise);color:var(--ink);font-weight:600;box-shadow:0 1px 2px rgba(20,24,31,.12)}
.ms-tog{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:44px;font-size:.9375rem;text-align:left}.ms-tog+.ms-tog{border-top:1px solid var(--line)}
/* The app's own switch (lib/style.ts, Pushes), smaller: on a full one, off an outline. */
.ms-tog i{position:relative;flex:none;width:42px;height:26px;border-radius:13px;box-shadow:inset 0 0 0 2px var(--soft)}.ms-tog i::after{content:"";position:absolute;left:5px;top:5px;width:16px;height:16px;border-radius:50%;background:var(--soft)}
.ms-tog[aria-checked=true] i{background:var(--ink);box-shadow:none}.ms-tog[aria-checked=true] i::after{left:19px;top:3px;width:20px;height:20px;background:var(--bg)}
.ms-scale{display:flex;flex-wrap:wrap;justify-content:space-between;margin:0;padding:0 0 10px;list-style:none;font-size:.8125rem;line-height:1.35;color:var(--soft)}.ms-scale+.ms-tog{border-top:1px solid var(--line)}
.ms-scale .n{flex:1 0 100%;height:12px;margin-bottom:4px;border-radius:3px;background:linear-gradient(90deg,var(--ns-lo) 20%,color-mix(in srgb,var(--ns-lo) 75%,var(--ns-hi)) 20% 40%,color-mix(in srgb,var(--ns-lo),var(--ns-hi)) 40% 60%,color-mix(in srgb,var(--ns-lo) 25%,var(--ns-hi)) 60% 80%,var(--ns-hi) 80%)}
.ms-scale li{flex:1 0 100%;display:flex;gap:8px;padding:1px 0}.ms-scale li i{flex:none;width:12px;height:12px;margin-top:.2em;border-radius:3px}.f0{background:#8abcf9}.f1{background:#2b76e3}.f2{background:#00458a}
.ms-notes{position:absolute;left:calc(var(--ms-l,0px) + 12px);bottom:calc(var(--ms-b,0px) + 56px);z-index:3;display:grid;gap:8px;justify-items:start;max-width:calc(100% - var(--ms-l,0px) - 90px);pointer-events:none}.ms-notes>*{pointer-events:auto}
.ms-find{min-height:44px;padding:0 14px;border:0;border-radius:12px;background:var(--bg);color:var(--ink);font-size:.9375rem;font-weight:600;box-shadow:var(--tm-shadow);cursor:pointer;touch-action:manipulation}.ms-find[hidden]{display:none}
.ms-note{display:flex;flex-wrap:wrap;align-items:center;gap:0 12px;padding:0 14px;border-radius:12px;background:var(--ink);color:var(--bg);font-size:.875rem;line-height:44px}.ms-note[hidden]{display:none}
.ms-note button{min-height:44px;padding:0;border:0;background:none;color:inherit;font-size:inherit;font-weight:600;text-decoration:underline;text-underline-offset:.18em;cursor:pointer}

/* the sheet */
.ms{--ms-h:152px;container-type:inline-size;position:fixed;left:0;right:0;bottom:var(--tabs);z-index:5;display:flex;flex-direction:column;max-height:calc(100vh - var(--tabs) - clamp(56px,22vh,150px));max-height:calc(100dvh - var(--tabs) - clamp(56px,22dvh,150px));padding:0 16px 6px;border-radius:18px 18px 0 0;background:var(--bg);box-shadow:0 -1px 0 var(--line),0 -6px 18px rgba(16,24,40,.12);transition:transform .36s ${EASE}}
.ms.drag{transition:none}
.ms-hd{position:relative;flex:none;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 12px;align-items:center;min-height:66px;padding-top:18px;touch-action:none;-webkit-user-select:none;user-select:none}
.ms-grab{position:absolute;left:-16px;right:-16px;top:0;height:26px;padding:0;border:0;background:none;cursor:pointer;touch-action:none}.ms-grab::after{content:"";position:absolute;left:50%;top:7px;width:36px;height:5px;margin-left:-18px;border-radius:3px;background:var(--grab)}
/* Its street gives way, never its number and box: they tell the homes of one building apart. */
.ms-ln{display:flex;align-items:center;gap:0 12px}
.ms-name{position:relative;flex:0 1 auto;min-width:0;display:flex;align-items:center;gap:0 4px;font-size:1rem;line-height:1.3;font-weight:600}.ms-name:last-child{flex:1 1 auto}
.ms-name b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.ms-name .no{flex:none;max-width:100%}
a.ms-name::after{content:"";position:absolute;inset:-6px 0 -24px}.ms-name svg{flex:none;margin-left:-1px;color:var(--faint)}
.ms-next{position:relative;flex:none;font-size:.9375rem;line-height:1.3;color:var(--blue);white-space:nowrap;touch-action:manipulation}.ms-next::after{content:"";position:absolute;inset:-13px -6px}
.ms-say{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.9375rem;line-height:1.35;color:var(--soft)}.ms-say.why{white-space:normal}.ms-say a{position:relative;color:var(--blue)}.ms-say a::after{content:"";position:absolute;inset:-12px -16px}
.ms-at{min-width:4rem;text-align:right;font-size:.9375rem;line-height:1.25;color:var(--soft);white-space:nowrap}.ms-at span,.ms-at b{display:block}.ms-at b{font-size:1.3125rem;font-weight:600;letter-spacing:-.01em;color:var(--ink)}
.ms-bd{min-height:0;margin:0 -16px;padding:0 16px;overflow:hidden auto;overscroll-behavior:contain;scrollbar-width:none}.ms-bd::-webkit-scrollbar{display:none}
.ms-rooms{display:flex;flex-wrap:wrap;align-items:center;gap:0 18px;min-height:44px}
/* One row under a finger: it goes on to the edge of the screen, or fades where a link stands beside it. */
.ms-rooms [role=group]{flex:1 1 11rem;min-width:min(11rem,100%);display:flex;gap:0 18px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none}.ms-rooms [role=group]::-webkit-scrollbar{display:none}
.ms-rooms [role=group]:last-child{margin-right:-16px;padding-right:16px}.ms-rooms [role=group]:not(:last-child){margin-right:-12px;padding-right:22px;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 24px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 24px),transparent)}
.ms-rooms a{flex:none;display:inline-flex;align-items:center;gap:7px;min-height:44px;font-size:.9375rem;color:var(--soft);white-space:nowrap;touch-action:manipulation}
.ms-rooms [aria-pressed=true]{color:var(--ink);font-weight:600}.ms-rooms [aria-pressed=true]::before{content:"";width:12px;height:12px;border-radius:3px;background:var(--sd-no)}.ms-rooms.lit [aria-pressed=true]::before{background:var(--sun,#ffc42e)}
.ms-rooms .ms-ask{color:var(--blue)}.ms-rooms a:focus-visible,.ms-mo a:focus-visible{outline-offset:-2px}
/* What the dots say: each kind in the sun and out of it, side by side. */
.ms-key{flex:1 1 auto;max-width:22rem;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 8px;font-size:.8125rem;color:var(--soft)}.ms-key span{display:inline-flex;align-items:center;gap:4px}.ms-key span i:last-of-type{margin-right:2px}
.ms-key i{flex:none;width:12px;height:12px;border-radius:50%}.k2,.k4{box-shadow:0 0 0 1px var(--sd-rim)}.k2{background:var(--sd-yes)}.k1{background:var(--sd-no)}.k3{border:3px solid var(--sd-no)}.k4{border:3px solid var(--sd-yes)}.ms-key .k0{width:7px;height:7px;background:var(--sd-dim)}
.ms-cal{position:relative;border-radius:6px;cursor:crosshair;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}.ms-cal canvas{display:block;width:100%}.ms-cal.bare{--shade:var(--bare)}
@media (scripting:enabled){.ms-cal{min-height:calc(var(--ms-h) + clamp(42px,2.625rem,67.2px))}}
@media (scripting:none){.ms-grab{display:none}}
.ms-cal:has(input:focus-visible){outline:2.5px solid var(--blue);outline-offset:2px}
/* Where the script does not come the calendar's place is not left empty: after a while the steps stand there. */
@media (scripting:enabled){.ms-steps{animation:ms-late 0s 4s both}}@keyframes ms-late{from{visibility:hidden}to{visibility:visible}}
.ms-steps{display:flex;flex-wrap:wrap;gap:0 18px;margin:0}.ms-steps a{display:inline-flex;align-items:center;min-height:44px;font-size:.9375rem;color:var(--blue)}
/* The one it is now is dark and no bolder, so that the three keep to one row whichever it is. */
.ms-mo{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 8px;margin-top:4px}
.ms-mo a{display:flex;flex-direction:column;justify-content:center;min-height:48px;font-size:.8125rem;line-height:1.35;color:var(--soft);touch-action:manipulation}.ms-mo b{font-size:.875rem;font-weight:500;color:var(--blue)}.ms-mo [aria-pressed=true] b{color:var(--ink)}
/* With large text, and on the narrowest phone, its second line may take two: room for both, so nothing moves under a finger. */
@container (max-width:19rem){.ms-say{min-height:2.7em;white-space:normal}}
@container (max-width:20rem){.ms-mo{flex-wrap:nowrap;justify-content:flex-start;gap:0 18px;margin-right:-16px;padding-right:16px;overflow-x:auto;scrollbar-width:none}.ms-mo::-webkit-scrollbar{display:none}.ms-mo a{flex:none}}
@container (max-width:16rem){.ms-ln,.ms-name{flex-wrap:wrap}.ms-name b{overflow:visible;white-space:normal}}
@media (max-height:700px){.ms{--ms-h:108px}}@media (max-height:600px){.ms{--ms-h:84px}}

@media ${BESIDE}{
 .tm.insun .ms{position:static;display:block;max-height:none;padding:0;border-radius:0;background:none;box-shadow:none}
 .ms-hd{min-height:48px;padding-top:0;touch-action:auto}.ms-grab{display:none}.ms-bd{margin:0;padding:0;overflow:visible}
}
/* A phone on its side: the panel at the left, all of it on the screen, the map beside it. */
@media (max-width:959px) and ${SIDEWAYS}{
 .ms{--ms-h:84px}
 .tm.insun .tm-top{left:calc(10px + env(safe-area-inset-left));right:auto;top:8px;width:min(348px,calc(100% - 20px));max-height:calc(100% - 16px);overflow:hidden auto;overscroll-behavior:contain;scrollbar-width:none;border-radius:14px}
 .tm.insun .tm-top::-webkit-scrollbar{display:none}
}
@media (min-width:960px){
 .ms-rooms [role=group]{display:contents}
 .ms-bar .fbar{display:none}.ms-sw{flex:1;margin:0 0 8px}.ms-back{flex:1 0 100%}
 .tm.insun .tm-map{right:0}
 .tm.insun .tm-vw{width:360px;max-height:calc(100vh - 7rem);overflow-y:auto}
 .ms-btns{right:16px}.ms-lay{right:68px}
}
@media (min-width:1500px) and (min-height:760px){.tm.insun .tm-vw{width:480px}.ms{--ms-h:200px}}
@media (prefers-reduced-motion:reduce){.ms,.ms-3d,.ms-3d.up,.tm.insun:not(:has(.ms.drag)) .mfoot{transition:none}}
`;
