// The place's styles (pages/place.ts), poured in after the site's one stylesheet. Phone first;
// from 960 px the figure's readings sit beside its map and the opened map's controls float at
// its corner. Dark: photos as they are, the maps inverted, the noise and flood colours kept,
// since they are a legend. The maps move under his fingers (map/place-client.ts), and glide after
// a tap on a control or a flick; with reduced motion they go there at once, and stop where he lets go.

/** The opened map lays its tiles out twice (pages/place.ts), and CSS shows one set: the phone's
 *  in a window no wider and no taller than this, the wide one in any other. Both edges count: a
 *  window as narrow as a phone and taller than any phone would show the phone's set over a frame
 *  it does not cover. pages/place.ts makes the phone's set cover the tallest such window. */
export const PHONE_WINDOW = { w: 440, h: 960 };

export const PLACE_CSS = `
.wf{grid-column:1/-1}
.map{position:relative;overflow:hidden;background:#dcded8;isolation:isolate;border-radius:10px;height:240px}
.map .tl{position:absolute;max-width:none;user-select:none;-webkit-user-drag:none;pointer-events:none}
.map .cv{position:absolute;inset:0;pointer-events:none}
.map .cvn{display:none}
@media (max-width:${PHONE_WINDOW.w}px) and (max-height:${PHONE_WINDOW.h}px){.map .cvw{display:none}.map .cvn{display:block}}
.inst .map svg.draw,.map svg.draw{position:absolute;display:block;overflow:visible;z-index:2;max-width:none;pointer-events:none}
.map svg.draw a{pointer-events:auto;cursor:pointer}
.map .scl{position:absolute;left:12px;bottom:12px;z-index:3;overflow:visible;max-width:none}
.map .attr{position:absolute;right:0;bottom:0;z-index:3;font-size:9.5px;line-height:1;padding:3px 5px 3px 6px;background:rgba(255,255,255,.78);color:#3a3f47;border-top-left-radius:5px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.map.grey .tl.b{filter:grayscale(1) contrast(.92) brightness(1.04)}
.map .ov-noise{opacity:.55}.map .ov-flood{opacity:.6}
.map[data-map]{touch-action:pan-x pan-y;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;cursor:grab}
.om-map[data-map]{touch-action:none}
.map.dragging{cursor:grabbing}
.map .tp{position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none}
.map .ly{position:absolute;inset:0}
.map .lv{position:absolute;left:50%;top:50%;width:0;height:0;transform-origin:0 0}
.map .ly.fk{opacity:.85}
.map .mhint{position:absolute;left:50%;top:50%;z-index:5;transform:translate(-50%,-50%);max-width:calc(100% - 32px);padding:9px 14px;border-radius:999px;background:var(--ink);color:var(--bg);font-size:.875rem;font-weight:500;text-align:center;pointer-events:none;box-shadow:0 6px 18px rgba(0,0,0,.2)}
.map .mhint[hidden],[data-when][hidden],[data-card][hidden]{display:none!important}
.mk-ring{fill:none;stroke:#fff;stroke-width:3}.mk-halo{fill:none;stroke:rgba(0,0,0,.45);stroke-width:1.2}.mk-dot{fill:#fff}
.mlab{font:600 13.5px system-ui,-apple-system,sans-serif;fill:#14181f;paint-order:stroke;stroke:#fff;stroke-width:3.5px;stroke-linejoin:round}
.ln-h{stroke:#fff;stroke-width:4;stroke-linecap:round;opacity:.9}.ln{stroke:#14181f;stroke-width:1.8}.ln.far{stroke-dasharray:5 4}
.ln-dot{fill:#14181f;stroke:#fff;stroke-width:2}
.nb{fill:#14181f;stroke:#fff;stroke-width:2}text.nt{font:700 11px system-ui,-apple-system,sans-serif;fill:#fff;pointer-events:none}
.mapnote{margin-top:8px;font-size:.8125rem;line-height:1.4;color:var(--soft);overflow-wrap:anywhere}
.plot-h{fill:none;stroke:rgba(0,0,0,.45);stroke-width:3.6;stroke-linejoin:round}.plot{fill:none;stroke:#fff;stroke-width:1.6;stroke-linejoin:round}
.plot-k{fill:none;stroke:#14181f;stroke-width:2.2;stroke-linejoin:round}
.approx{fill:rgba(255,255,255,.16);stroke:#fff;stroke-width:2.2;stroke-dasharray:5 5}.approx-h{fill:none;stroke:rgba(0,0,0,.35);stroke-width:1;stroke-dasharray:5 5}
.other{fill:#14181f;stroke:#fff;stroke-width:2}.other.sel{stroke-width:3}.hit{fill:transparent}
.cnt{font:700 10.5px system-ui,-apple-system,sans-serif;fill:#fff;pointer-events:none}
.gdn{fill:#14181f;stroke:#fff;stroke-width:2}
.pin{font:600 12.5px system-ui,-apple-system,sans-serif;fill:#14181f;paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round}
.pin.sel{font-size:13.5px;font-weight:700}
.nlab{font:700 12.5px system-ui,-apple-system,sans-serif;fill:#14181f;paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round}
.scl line{stroke:#14181f;stroke-width:1.6}.scl .h{stroke:#fff;stroke-width:4.5;stroke-linecap:round}
.scl text{font:600 11px system-ui,-apple-system,sans-serif;fill:#14181f;paint-order:stroke;stroke:#fff;stroke-width:3px}
.sw{display:flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:11px;background:var(--wash);margin-top:8px}
.sw a{flex:1;min-height:44px;display:grid;place-items:center;border-radius:8px;font-size:.875rem;font-weight:500;color:var(--soft);position:relative;touch-action:manipulation}
.sw a::after{content:"";position:absolute;inset:-3px 0}
.sw a.on{background:var(--raise);color:var(--ink);box-shadow:0 1px 2px rgba(20,24,31,.14)}
.wf .srow{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:.9375rem;margin:16px 0 2px}
.wf .srow span{color:var(--soft);white-space:nowrap}.wf .srow b{font-weight:600;text-align:right}
.wf .nr{font-size:.875rem;color:var(--faint);padding:6px 0 2px}
.wf .none{min-height:150px;border:1.5px dashed var(--line2);border-radius:10px;display:grid;place-items:center;color:var(--faint);font-size:.9rem;text-align:center;padding:12px 30px}
.inst svg.db{display:block;max-width:100%;height:auto;overflow:visible}
.db text{font:12px system-ui,-apple-system,sans-serif;fill:var(--soft)}.db .dv{font:600 12.5px system-ui,-apple-system,sans-serif;fill:var(--ink)}
.db .db-q{fill:var(--line)}
.db .dot{fill:var(--ink);stroke:var(--bg);stroke-width:1.5}.db .ring,.db .mk2{fill:var(--bg);stroke:var(--ink);stroke-width:2.5}
.db .mq{fill:var(--bg);stroke:var(--faint);stroke-width:2;stroke-dasharray:3 2.5}
.inst svg.db.dmac{display:none}
.wf .rain{display:flex;align-items:center;gap:8px;font-size:.9375rem;margin-top:12px;line-height:1.35}
.sq{flex:none;display:inline-block;width:13px;height:13px;border-radius:3px}
.sq.nil{border:1.5px dashed var(--line2)}
.btn2{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;border-radius:10px;border:1px solid var(--line2);font-weight:600;font-size:.9375rem;margin-top:14px;color:var(--ink);touch-action:manipulation}
.btn2:active{opacity:.6}
.btn2 .ic{fill:none;stroke:currentColor;stroke-width:2}
.wf .src{font-size:.78rem;color:var(--faint);margin-top:8px;line-height:1.4}
.cmp-place .sig-h{display:flex;align-items:center;gap:8px;font-size:.9375rem;font-weight:600;margin:14px 0 8px}
.cmp-place .sig-h span{margin-left:auto;font-weight:400;color:var(--soft)}
.cmp-place .key{margin-top:0}
.cmp-place svg.db{display:block;max-width:100%;height:auto}
.cmp-place .map{height:210px}
.cmp-place .none{min-height:120px}
@media (min-width:960px){
 .wf-g{display:grid;grid-template-columns:380px minmax(0,1fr);gap:22px;align-items:start}
 .wf .map{width:380px;height:300px}
 .wf-r .sw{margin-top:0}
 .wf-r .srow{margin-top:14px}
 .inst svg.db.dph{display:none}.inst svg.db.dmac{display:block}
 .cmp-place .two{display:grid;grid-template-columns:1fr 1fr;gap:0 22px}
 .cmp-place .map{width:auto}
}
/* beside the list there is no room for the second column until the window is this wide */
@media (min-width:960px) and (max-width:1365px){.split .wf-g{display:block}.split .wf .map{width:auto}.split .wf-r .sw{margin-top:8px}}
/* the opened map */
.om{position:fixed;inset:0;z-index:40;background:var(--bg);display:grid;grid-template-rows:auto minmax(0,1fr) auto;grid-template-areas:"bar" "map" "sheet"}
.om-ctl{display:contents}
.om-bar{grid-area:bar;display:grid;grid-template-columns:90px 1fr 90px;align-items:center;min-height:52px;padding-top:env(safe-area-inset-top);border-bottom:1px solid var(--line);background:var(--bg);position:relative;z-index:6}
.om-bar b{font-size:1rem;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* the back link on one line in its room: a name that does not fit gives way to its own word (lib/html.ts TRAIL) */
.om-bar .back{min-width:0;overflow:hidden;white-space:nowrap}
.om-map{grid-area:map;height:auto;border-radius:0}
.om-sheet{grid-area:sheet;position:relative;z-index:5;margin-top:-16px;background:var(--bg);border-radius:16px 16px 0 0;box-shadow:0 -2px 14px rgba(0,0,0,.08);padding:10px calc(16px + env(safe-area-inset-right)) calc(14px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left))}
.om-sheet .sw{margin-top:0}
.mfoot{position:absolute;left:0;right:0;bottom:0;z-index:3;display:flex;justify-content:space-between;align-items:flex-end;gap:8px;padding-left:12px;pointer-events:none}
.map .mfoot .attr,.map .mfoot .scl{position:static}.map .mfoot .attr a{pointer-events:auto;color:inherit;text-decoration:underline}
/* The opened map's foot clears the sheet's rounded edge. In the figure the bar stands where it did and its credit sits in the
   corner beside it; a credit too long for that goes under the bar, the width of the map, so that it is never cut. */
.om-map .mfoot{bottom:16px}
.map:not(.om-map) .mfoot{flex-wrap:wrap;row-gap:4px}
.map:not(.om-map) .mfoot .scl{margin-bottom:12px}
.map .mfoot .attr{border-top-left-radius:5px;min-width:0;white-space:normal;text-align:right;line-height:1.25;max-width:72%}
.map:not(.om-map) .mfoot .attr{max-width:100%;margin-left:auto}
/* On a phone narrower than 360 px the credit beside the scale bar would take five lines of the map's corner: it goes under
   the bar, the width of the map, in two. */
@media (max-width:359px){.map .mfoot{flex-direction:column;align-items:flex-start;gap:3px}.map .mfoot .attr{max-width:100%;text-align:left;border-top-left-radius:0;border-top-right-radius:5px}}
@media (max-width:359px){.map:not(.om-map) .mfoot .scl{margin-bottom:0}.map:not(.om-map) .mfoot .attr{margin-left:0}}
.zm{position:absolute;right:12px;top:12px;z-index:4;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;background:var(--bg);box-shadow:0 1px 4px rgba(0,0,0,.22)}
.zm a,.zm span{width:44px;height:44px;display:grid;place-items:center;font-size:1.4rem;line-height:1;color:var(--ink);touch-action:manipulation}
.zm a+a,.zm a+span,.zm span+a{border-top:1px solid var(--line)}
.zm .off{color:var(--faint);opacity:.5}
.tg{display:flex;gap:8px;margin-top:8px}
.tg a,.tg span{flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;gap:8px;border-radius:10px;border:1px solid var(--line2);font-size:.9375rem;font-weight:500;color:var(--soft);touch-action:manipulation}
.tg .on{border-color:var(--ink);color:var(--ink);font-weight:600}
.tg i{width:16px;height:16px;border-radius:4px;border:1.6px solid var(--line2);display:grid;place-items:center}
.tg .on i{background:var(--ink);border-color:var(--ink)}
.tg .on i::after{content:"";width:8px;height:4px;border:2px solid var(--bg);border-top:0;border-right:0;transform:rotate(-45deg) translate(1px,-1px)}
.tg .off{opacity:.45}
.lgd{margin-top:10px}
.sy{display:inline-block;box-sizing:border-box;width:.66em;height:.66em;border-radius:50%;margin:0 .32em 0 0;vertical-align:-.04em}.sy-f{border:2px solid var(--ink)}.sy-g{background:var(--ink)}
.lgd .row b .pt{white-space:nowrap}.lgd .row b .pl{display:block}.lgd .row b .nw{white-space:nowrap}
.lgd .row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:.84rem;margin-top:6px}.lgd .row>span{color:var(--soft);white-space:nowrap}.lgd .row b{font-weight:600}
.lgb{display:flex;gap:2px;margin-top:4px}.lgb span{flex:1;font-size:.72rem;text-align:center;padding:3px 0;color:#14181f;border-radius:2px}.lgb span.dk{color:#fff}
.lgb.bx span{font-size:.66rem;white-space:nowrap}
.om-map.nomap{display:grid;place-items:center;color:var(--faint);font-size:.9rem;text-align:center;padding:0 30px}
.lgf{display:flex;flex-direction:column;gap:4px;margin-top:6px;font-size:.8125rem}.lgf p{display:flex;align-items:center;gap:8px}
.om-sheet .cap{margin-top:8px}
.hatch{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:.78rem;color:var(--faint)}
.hatch i{flex:none;width:22px;height:13px;border-radius:3px;background:repeating-linear-gradient(135deg,#14181f 0 1.4px,#fff 1.4px 2.8px,rgba(20,24,31,.18) 2.8px 11.3px)}
.card2{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:12px;align-items:center;margin-top:10px}
.cgrp{font-size:.875rem;font-weight:600;color:var(--soft);margin-top:10px}.om-sheet [data-card]{max-height:42dvh;overflow-y:auto;overscroll-behavior:contain}
.card2 .cph img{width:64px;height:64px;border-radius:10px;object-fit:cover;display:block;background:var(--wash)}
.card2 .cph{width:64px;height:64px;border-radius:10px;background:var(--wash);overflow:hidden}
.card2 b{display:block;font-size:.97rem}.card2 .ctx span{font-size:.84rem;color:var(--soft)}.card2 .cr{text-align:right;font-weight:600;font-size:.9375rem}
@media (max-width:959px){body.mapped .tabs{display:none}}
@media (min-width:960px){
 .om{position:relative;inset:auto;z-index:auto;display:block;height:100vh;height:100dvh}
 .om-map{position:absolute;inset:0}
 .om-ctl{display:block;position:absolute;left:14px;top:14px;z-index:6;width:300px;background:var(--bg);border-radius:14px;padding:6px 12px 12px;box-shadow:0 2px 12px rgba(0,0,0,.16)}
 .om-bar{display:flex;justify-content:space-between;min-height:0;padding:0;border:0;margin-bottom:6px;background:none}
 .om-bar .back{padding-left:0;max-width:45%;flex:none}
 .om-bar span{display:none}
 .om-sheet{margin:0;padding:0;border-radius:0;box-shadow:none;background:none}
 .om-map .mfoot{bottom:0}
}
@media (prefers-color-scheme:dark){
 .map{background:#23262c}
 .map .attr{background:rgba(15,17,21,.72);color:#c9ced6}
 .map.base .tl.b{filter:invert(1) hue-rotate(180deg) brightness(.92) contrast(.86)}
 .map.base.grey .tl.b{filter:grayscale(1) invert(1) brightness(.9) contrast(.86)}
 .map.base .ov-noise{opacity:.5}
 .sw a.on{background:#2a2e36}
 .zm{box-shadow:0 1px 4px rgba(0,0,0,.6)}
 .plot-k{stroke:#e9ebef}
 .map.base .gdn{fill:#e9ebef;stroke:#14181f}
}
`;
