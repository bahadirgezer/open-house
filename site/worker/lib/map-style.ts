// The Map tab's styles (pages/map.ts), poured in after the site's and the place's (PageOptions.css). Phone first: the
// map fills the screen above the tabs, the panel floats at its top, Best here's strip and a home's card rise from its
// foot. From 960 px: the filters as All homes' bar across the top, the panel under it at the left, and a pane at the
// right with the best in view or the card. Every class is the tab's own (tm-), but the rows', the tags' and the judge's
// rows, which are the site's own and look as they do everywhere. Nothing here makes a stacking context round the
// filters, so their sheet rises over the tabs as it does on All homes; the map holds its own (z-index 0), so its scale
// bar and credit stay under what lies over it.

export const MAP_CSS = `
:root{--tm-maybe:#c4841c;--tm-none:#9aa1ac;--tm-shadow:0 1px 2px rgba(16,24,40,.16),0 3px 10px rgba(16,24,40,.10)}
@media (prefers-color-scheme:dark){:root{--tm-maybe:#e3ab52;--tm-none:#6f7884;--tm-shadow:0 1px 2px rgba(0,0,0,.5),0 4px 14px rgba(0,0,0,.4)}}
body.tabmap .main{position:static}
.tm{position:absolute;left:0;right:0;top:0;height:calc(100vh - var(--tabs));height:calc(100dvh - var(--tabs));overflow:hidden;background:var(--bg)}
.tm-map{position:absolute;inset:0;height:auto;border-radius:0;z-index:0}
.tm-map[data-map]{touch-action:none}
.tm .zm{display:none}
.tm .mfoot{bottom:0}
.tm.best .mfoot,.tm.carded .mfoot{display:none}
.td{stroke:var(--bg);stroke-width:.8}
.td.m{fill:var(--tm-maybe)}
.td.u{fill:var(--tm-none)}
.td.x{fill:var(--tm-none);opacity:.5}
.tk{stroke:#fff;stroke-width:1.5}
.tk.o{fill:var(--green)}
.tk.m{fill:var(--tm-maybe)}
.tk.u,.tk.x{fill:var(--tm-none)}
.tk.opt{fill:var(--bg);stroke-width:2.4}
.tk.opt.o{stroke:var(--green)}
.tk.opt.m{stroke:var(--tm-maybe)}
.tk.opt.u,.tk.opt.x{stroke:var(--tm-none)}
.tmine{fill:none;stroke:var(--blue);stroke-width:2.4}
.tsel{fill:none;stroke:var(--ink);stroke-width:2.6}
.tnew{fill:var(--blue);stroke:var(--bg);stroke-width:1.5}
.tsc{font:750 12px system-ui,-apple-system,sans-serif;fill:var(--green);paint-order:stroke;stroke:var(--bg);stroke-width:3px;stroke-linejoin:round;pointer-events:none}
.tn{fill:var(--raise);stroke:var(--tm-maybe);stroke-width:2}
.tn.o{fill:var(--green);stroke:#fff}
.tn.u,.tn.x{stroke:var(--tm-none)}
.tn.on{fill:var(--ink);stroke:#fff;stroke-width:2.5}
.tnt{font:750 12.5px system-ui,-apple-system,sans-serif;fill:var(--ink);pointer-events:none}
.tnt.o{fill:#fff}
.tnt.on{fill:var(--bg)}
.tbr{fill:var(--raise);stroke:var(--soft);stroke-width:1.4;stroke-dasharray:4 3;filter:drop-shadow(0 1px 2px rgba(16,24,40,.2))}
.tbr.on{stroke:var(--ink);stroke-width:2;stroke-dasharray:none}
.tbo{fill:var(--green);stroke:var(--raise);stroke-width:1.2}
.tbt{font:750 13px system-ui,-apple-system,sans-serif;fill:var(--ink);pointer-events:none;font-variant-numeric:tabular-nums}
.tbw{font-weight:500;font-size:12.5px;fill:var(--soft)}
.tm-top{position:absolute;left:10px;right:10px;top:calc(env(safe-area-inset-top) + 10px)}
.tm-top>.filters{display:none}
/* For someone in two or more hunts the top starts with the Map's h1, whose homes, and the
   switch: a card of its own, as the filters' under it, so the words never sit on the tiles, and its h1 smaller than a list's, so at large text it leaves the map room. */
.tm-top>.head{margin:0 0 8px;padding:8px 12px;background:var(--raise);border-radius:14px;box-shadow:var(--tm-shadow)}
.tm-top>.head h1{font-size:1.25rem}
.tm-top>.head .whose{font-size:.9375rem}
.tm-vw{background:var(--raise);border-radius:14px;box-shadow:var(--tm-shadow);padding:2px 12px 8px}
.tm-vw .fbar{margin:0 -12px;padding:6px 12px 4px}
.tm-h{display:flex;align-items:center;gap:8px;min-height:36px;font-size:.9375rem;white-space:nowrap}
.tm-h b{font-variant-numeric:tabular-nums}
.tm-h>span:first-child b{font-size:1.0625rem;font-weight:700}
.tm-best{color:var(--soft);font-size:.8125rem}
.tm-best b{color:var(--green);font-size:.9375rem;font-weight:700}
.tm-best[hidden]{display:none}
.tm-bh{margin-left:auto;display:inline-flex;align-items:center;height:32px;padding:0 12px;border-radius:16px;border:1px solid var(--line);color:var(--ink);font-size:.8125rem;font-weight:600;text-decoration:none;touch-action:manipulation;position:relative}
.tm-bh::after{content:"";position:absolute;inset:-6px -4px}
.tm-bh[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:var(--bg)}
.tm-bar{display:flex;height:8px;border-radius:4px;overflow:hidden;margin:4px 0 6px;background:var(--wash);gap:2px}
.tm-bar i{display:block;height:100%;flex:1 1 0}
.tm-bar i[hidden]{display:none}
.tm-bar .o,.tm-dot.o{background:var(--green)}
.tm-bar .m,.tm-dot.m{background:var(--tm-maybe)}
.tm-bar .u,.tm-dot.u{background:var(--tm-none)}
.tm-bar .x,.tm-dot.x{background:var(--tm-none);opacity:.45}
.tm-lg{display:flex;flex-wrap:wrap;gap:0 11px;font-size:.78rem;color:var(--soft)}
.tm-lg a{display:inline-flex;align-items:center;gap:5px;min-height:30px;color:inherit;text-decoration:none;white-space:nowrap;touch-action:manipulation}
.tm-lg a b{color:var(--ink);font-weight:650;font-variant-numeric:tabular-nums}
.tm-lg a.on{color:var(--ink);font-weight:600}
.tm-lg a.off{opacity:.5}
.tm-dot{width:9px;height:9px;border-radius:50%;flex:none;display:inline-block}
.tm-hist,.tm-ax{display:none}
.tm-off{margin:2px 0 0;font-size:.78rem;color:var(--soft)}
.tm-off a{color:var(--blue)}
.tm-hid{display:flex;align-items:center;gap:6px;margin:4px 0 2px;padding:6px 10px;border-radius:10px;border:1px dashed var(--line);background:var(--wash);color:var(--ink);font-size:.8125rem;line-height:1.3;text-decoration:none;touch-action:manipulation}
.tm-hid[hidden]{display:none}
.tm-hid::after{content:"›";margin-left:auto;padding-left:6px;color:var(--soft);font-size:1rem}
.tm-ho{width:8px;height:8px;border-radius:50%;flex:none;background:var(--green)}
.tm-ho[hidden]{display:none}
.tm.carded .tm-h,.tm.carded .tm-bar,.tm.carded .tm-lg,.tm.carded .tm-off,.tm.carded .tm-hid{display:none}
.tm-side{position:absolute;left:0;right:0;bottom:0;pointer-events:none}
.tm-side>*{pointer-events:auto}
.tm-list{display:none}
.tm.best .tm-list{display:block}
.tm.carded .tm-list{display:none}
.tm-lh,.tm-sub,.tm-none{display:none}
.tm-rows{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;margin:0;padding:4px 16px 10px;list-style:none;scrollbar-width:none;overscroll-behavior-x:contain}
.tm-rows::-webkit-scrollbar{display:none}
.tm-rows>li.row{flex:none;width:calc(100% - 44px);max-width:380px;scroll-snap-align:center;background:var(--raise);border:0;border-radius:14px;box-shadow:var(--tm-shadow);overflow:hidden}
.tm-rows>li.row>a{padding:10px 12px}
.tm-rows .udot{display:none}
.row .nb{position:absolute;left:5px;top:5px;min-width:22px;height:22px;padding:0 6px;border-radius:11px;display:grid;place-items:center;background:var(--raise);color:var(--ink);font-size:.75rem;font-weight:750;box-shadow:var(--tm-shadow)}
.tm:not(.best) .row .nb{display:none}
.tm-card{position:relative;max-height:58vh;max-height:58dvh;overflow-y:auto;overscroll-behavior:contain;background:var(--raise);border-radius:16px 16px 0 0;box-shadow:0 -1px 0 var(--line),0 -6px 18px rgba(16,24,40,.12);padding:0 16px 16px}
.tm-card[hidden]{display:none}
.tm-ct{position:sticky;top:0;z-index:2;display:flex;justify-content:center;align-items:center;height:34px;margin:0 -16px;background:var(--raise)}
.tm-grab{width:38px;height:5px;border-radius:3px;background:var(--line)}
.tm-x{position:absolute;right:10px;top:4px;width:32px;height:32px;border-radius:16px;display:grid;place-items:center;background:var(--wash);color:var(--soft)}
.tm-x::after{content:"";position:absolute;inset:-6px}
.tm-pic{display:block}
.tm-pic img{display:block;width:100%;height:124px;object-fit:cover;border-radius:12px;background:var(--wash)}
.tm-t1{display:flex;align-items:baseline;gap:10px;margin-top:10px}
.tm-t1 h3{margin:0;font-size:1.0625rem;font-weight:650;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tm-t1 h3 a{color:inherit;text-decoration:none}
.tm-pr{margin-left:auto;font-weight:700;font-size:1.0625rem;white-space:nowrap}
.tm-t2{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;margin-top:2px;color:var(--soft);font-size:.875rem}
.tm-t2 .tw{margin-left:auto;font-weight:650}
.tm-pays{margin:2px 0 0;font-size:.8125rem;line-height:1.35;color:var(--soft)}
.tm-so{margin:8px 0 0;font-size:.9375rem}
.tm-sc{margin-top:8px}
.tm-spread{margin:2px 0 0;font-size:.8125rem;color:var(--soft)}
.tm-fit{margin-top:8px}
.tm-gh{margin:12px 0 0;font-size:.875rem;font-weight:650}
.tm-many{margin:12px 0 0;font-size:.875rem}
.tm-acts{display:flex;gap:8px;margin-top:14px}
.tm-acts .btn{display:inline-flex;flex:1;width:auto;text-decoration:none}
.tm-wait{height:190px;margin-top:4px;border-radius:12px;background:var(--wash);animation:tmw .9s ease-in-out infinite alternate}
@keyframes tmw{to{opacity:.45}}
@media (prefers-reduced-motion:reduce){.tm-wait{animation:none}}
.tm-th{margin:2px 0 0;font-size:1.0625rem;font-weight:700;line-height:1.3}
.tm-why{margin:4px 0 6px;font-size:.8125rem;color:var(--soft);line-height:1.4}
.tm-tg{display:flex;align-items:baseline;gap:6px;margin:14px 0 2px;font-size:.875rem;font-weight:700}
.tm-tg span{font-weight:400;color:var(--soft)}
.tm-trows{margin:0 -16px;padding:0;list-style:none}
.tm-trows>li.row{border-bottom:1px solid var(--line)}
.tm-trows>li.row>a{padding:10px 16px}
.tm-back{position:absolute;left:6px;top:4px;display:inline-flex;align-items:center;gap:2px;height:32px;margin:0;padding:0 8px;color:var(--blue);font-size:.875rem;font-weight:600;text-decoration:none}
.tm-hidn{margin:12px 0 0;padding:8px 10px;border-radius:10px;background:var(--wash);color:var(--soft);font-size:.8125rem;line-height:1.4}
@media (min-width:960px){
 .tm{left:216px;height:100vh;height:100dvh;display:grid;grid-template:auto minmax(0,1fr)/minmax(0,1fr) 400px}
 .tm-map{right:400px}
 .tm .zm{display:flex;top:auto;right:16px;bottom:36px}
 .tm.best .mfoot,.tm.carded .mfoot{display:flex}
 .tm-top{position:relative;left:auto;right:auto;top:auto;grid-area:1/1/2/3}
 .tm-top>.filters{display:block;padding:10px 16px;background:var(--bg);border-bottom:1px solid var(--line)}
 .tm-top>.head{margin:0;padding:10px 16px 2px;background:var(--bg);border-radius:0;box-shadow:none}
 .tm-vw{position:absolute;left:16px;top:calc(100% + 14px);width:min(360px,100vw - 648px);padding:10px 14px 12px}
 .tm-vw .fbar{display:none}
 .tm.carded .tm-h,.tm.carded .tm-bar,.tm.carded .tm-lg,.tm.carded .tm-off,.tm.carded .tm-hid:not([hidden]){display:flex}
 .tm.carded .tm-off{display:block}
 .tm-hist{display:flex;align-items:flex-end;gap:2px;height:30px;margin-top:10px}
 .tm-hist i{flex:1;min-height:1px;border-radius:1px 1px 0 0;background:var(--line)}
 .tm-hist i.o{background:var(--green)}
 .tm-hist i.m{background:var(--tm-maybe);opacity:.8}
 .tm-ax{display:flex;justify-content:space-between;margin-top:3px;font-size:.6875rem;color:var(--faint)}
 .tm-side{position:relative;left:auto;right:auto;bottom:auto;grid-area:2/2/3/3;overflow-y:auto;border-left:1px solid var(--line);background:var(--bg);pointer-events:auto}
 .tm-list,.tm.best .tm-list{display:block;padding-top:16px}
 .tm.carded .tm-list{display:none}
 .tm-lh{display:block;margin:0;padding:0 16px;font-size:1.0625rem;font-weight:700}
 .tm-sub{display:block;margin:2px 0 6px;padding:0 16px;font-size:.8125rem;color:var(--soft)}
 .tm-none{display:block;padding:8px 16px;color:var(--soft)}
 .tm-none[hidden]{display:none}
 .tm-rows{display:block;padding:0;overflow:visible}
 .tm-rows>li.row{width:auto;max-width:none;border-radius:0;box-shadow:none;background:none;border-bottom:1px solid var(--line)}
 .tm-rows>li.row>a{padding:12px 16px}
 .tm-card{max-height:none;border-radius:0;box-shadow:none;background:var(--bg);padding:0 16px 20px}
 .tm-ct{background:var(--bg);justify-content:flex-end;height:44px}
 .tm-grab{display:none}
 .tm-pic img{height:200px}
}
`;
