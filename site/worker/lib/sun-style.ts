// The sun's styles, poured in after the site's one stylesheet: its part on a home's page (pages/sun.ts), a row a room, and the page that asks which
// building a home is in (pages/which-building.ts), whose houses are drawn from above. Yellow means one thing on this site: the sun shines there. The
// drawing's own scale is worked out here, from the frame it is in (--u, a decimetre), so it is right before any script; on a wide screen it grows
// until what is drawn (--c across) reaches the frame's edges, and no further: a small house is never blown up.

/** From here up the question stands beside the drawing: a computer, a tablet on its side, a phone on its side. */
const BESIDE = '(min-width:960px),(orientation:landscape) and (max-height:520px)';

export const SUN_CSS = `
:root{--sun:#ffc42e;--shade:#667284;--land:#e4e9dc;--road:#fbfaf7;--roof:#d3d1ca;--home:#f4f2ee;--other:#bcd0ee;--wall:#657182;--picked:#14181f}
@media (prefers-color-scheme:dark){:root{--sun:#ffd43b;--shade:#3b4453;--land:#1c211d;--road:#2b2f35;--roof:#3a3f47;--home:#424851;--other:#2f4a74;--wall:#8a95a5;--picked:#f2f4f7}}

/* the houses round its address, from above: each a link */
.s-plan{position:relative;overflow:hidden;overflow:clip;container-type:size;background:var(--land);-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation}
.s-in{--u:max(calc(100cqw/var(--c)),calc(100cqh/var(--c)),min(calc(100cqw/var(--w)),calc(100cqh/var(--h)),2.6px));position:absolute;inset:0}
.s-in svg,.s-air{position:absolute;left:50%;top:50%;width:calc(var(--u)*var(--n));height:calc(var(--u)*var(--n));transform:translate(-50%,-50%);max-width:none}.s-in svg{display:block}
.s-air,.s-by{display:none}.s-source{position:absolute;left:12px;bottom:8px;font-size:.75rem;pointer-events:none}.s-in path{vector-effect:non-scaling-stroke}
.s-in .s-st{fill:var(--road);fill-rule:evenodd}.s-in .s-bd{fill:var(--roof);stroke:var(--land);stroke-width:1}.s-in .s-me{fill:var(--home);fill-rule:evenodd;stroke:var(--wall);stroke-width:2.5}.s-in .s-ot{fill:var(--other);stroke:var(--picked);stroke-width:3}
.s-in a{outline:none}@media (hover:hover){.s-in a:hover .s-bd,.s-in a:hover .s-me{fill:var(--other)}}
.s-in .s-here{position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:var(--picked);border:2.5px solid var(--bg);pointer-events:none}
.s-north{position:absolute;right:10px;top:10px;display:grid;justify-items:center;font-size:.75rem;line-height:1;font-weight:650;color:var(--ink);pointer-events:none}
.s-north::before{content:"";border:5px solid transparent;border-top:0;border-bottom:9px solid currentColor;margin-bottom:3px}

/* its part on a home's page */
.sun{margin-top:26px}
.sun h2{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 8px}
.s-do{display:flex;flex-wrap:wrap;gap:8px}.sun>.soft{margin:0 0 10px;font-size:.9375rem;line-height:1.45}.sun .cap{margin-top:10px;line-height:1.45}
.s-year{margin:0 0 6px}@media (scripting:enabled){.s-year{min-height:14.25rem}}
.s-key{display:flex;flex-wrap:wrap;gap:0 14px;margin:2px 0 0;font-size:.8125rem;line-height:1.5;color:var(--soft)}.s-key span{display:inline-flex;align-items:center;gap:5px}
.s-key .s-on::before,.s-key .s-no::before{content:"";width:10px;height:10px;border-radius:2px;background:var(--sun)}.s-key .s-no::before{background:var(--shade)}
.s-year canvas{display:block;width:100%;height:10.125rem}.s-year .s-go{cursor:pointer;touch-action:manipulation}
.sun .s-map{width:100%;min-height:48px;margin:12px 0 10px}
.s-who{display:flex;flex-wrap:wrap;gap:0 13px;margin:-6px 0 2px}
.s-who button{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0;border:0;background:none;color:var(--soft);font-size:.9375rem;cursor:pointer;touch-action:manipulation}
.s-who [aria-pressed=true]{color:var(--ink);font-weight:600}.s-who [aria-pressed=true]::before{content:"";width:12px;height:12px;border-radius:3px;background:var(--sun)}
.s-who p{margin:0;min-height:44px;display:flex;align-items:center;font-size:.9375rem;font-weight:600}
/* a row a room: its photo, the way it faces, its hours of sun and what it adds to the score */
.rw{display:grid;grid-template-columns:104px minmax(0,1fr) auto;gap:2px 14px;align-items:center;padding:10px 0;border-top:1px solid var(--line);touch-action:manipulation}.rw:last-child{border-bottom:1px solid var(--line)}
.rw .th{grid-row:1/3;position:relative;width:104px;height:72px;border-radius:6px;overflow:hidden;background:var(--wash)}.rw .th:empty{background:none}.btn+.rws{margin-top:14px}.rw .th img{display:block;width:100%;height:100%;object-fit:cover}
.rw .th i{position:absolute;right:4px;bottom:4px;padding:3px 5px;border-radius:4px;background:rgba(14,18,24,.72);color:#fff;font-size:.8125rem;line-height:1;font-weight:600;font-style:normal}
.rw b{align-self:end;font-weight:600;overflow-wrap:anywhere}.rw .fc{align-self:end;color:var(--soft);font-size:.9375rem;line-height:1.35}.rw .fc.yet{color:var(--blue);font-weight:600}.rw .yet+.s>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.rw .s{grid-column:2/4;align-self:start;display:flex;justify-content:space-between;gap:14px;color:var(--soft);font-size:.875rem;line-height:1.4}.rw .pt{flex:none}
.rw.w{grid-template-columns:minmax(0,1fr) auto}.rw.w .s{grid-column:1/3}.rw.fl{grid-template-columns:auto minmax(0,1fr);min-height:52px}.rw.fl b,.rw.fl .fc{align-self:center}.rw.fl .fc{text-align:right}.rw.fl svg{display:inline-block;vertical-align:-.2em;margin:0 -6px 0 2px;color:var(--faint)}
@media (max-width:560px){.rw{grid-template-columns:88px minmax(0,1fr)}.rw .th{width:88px;height:66px;grid-row:1/4;align-self:start}.rw .fc,.rw .s{grid-column:2;align-self:start}.rw.w{grid-template-columns:minmax(0,1fr)}.rw.w .fc,.rw.w .s{grid-column:1}.rw.fl .fc{grid-column:auto;align-self:center}}
@media (hover:hover){.rw:hover b{color:var(--blue)}}

/* which building it is */
@media (max-width:959px){body.sided .main{padding-bottom:env(safe-area-inset-bottom)}}
.rs{--bar:min(3.25rem,64px);--on:calc(42vh + var(--bar) + env(safe-area-inset-top))}
.rs-bar{--end:min(5.625rem,116px);position:sticky;top:0;z-index:6;display:grid;grid-template-columns:var(--end) minmax(0,1fr) var(--end);align-items:center;height:calc(var(--bar) + env(safe-area-inset-top));padding-top:env(safe-area-inset-top);background:var(--bg)}
/* As a phone's own title bar: its words grow with the text size, to a most. */
.rs-bar h1{font-size:min(1rem,20px);line-height:1.2;font-weight:650;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rs-bar small{display:block;margin-top:1px;font-size:min(.8125rem,16px);font-weight:400;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-bar .s-up{display:inline-flex;align-items:center;gap:2px;min-width:0;min-height:44px;padding:0 0 0 10px;overflow:hidden;white-space:nowrap;font-size:min(.9375rem,19px);color:var(--blue);touch-action:manipulation}.rs-bar .s-up svg{flex:none}
.rs>.s-plan{position:sticky;top:calc(var(--bar) + env(safe-area-inset-top));z-index:5;height:42vh;height:42dvh;min-height:min(13rem,42vh)}
.rs-in{padding:16px}.rs-in h2{font-size:1.25rem;line-height:1.25;font-weight:650;letter-spacing:-.01em;margin:0 0 6px}.rs-in .btn{width:100%;min-height:48px;margin-top:14px}
.s-chips{display:flex;flex-wrap:wrap;gap:8px;padding:16px 0 6px}
.s-chips a{display:inline-flex;align-items:center;min-height:44px;padding:0 15px;border:1px solid var(--line2);border-radius:22px;background:var(--bg);font-size:.9375rem;touch-action:manipulation;-webkit-user-select:none;user-select:none;scroll-margin:calc(var(--on) + 8px) 0 16px}
.s-chips .on{background:var(--picked);border-color:var(--picked);color:var(--bg)}
.s-other{font-size:.9375rem}.s-other .link{display:inline-flex;align-items:center;min-height:48px;scroll-margin:calc(var(--on) + 8px) 0 16px}
@media ${BESIDE}{
.rs{--on:calc(var(--bar) + env(safe-area-inset-top));display:grid;grid-template-columns:minmax(19rem,24rem) minmax(0,1fr);grid-template-rows:auto 1fr;min-height:100vh;min-height:100dvh}
.rs-bar{grid-area:1/1;border-right:1px solid var(--line)}.rs-l{grid-area:2/1;border-right:1px solid var(--line)}
.rs>.s-plan{grid-area:1/2/3/3;position:sticky;top:0;height:100vh;height:100dvh;min-height:0;align-self:start}}
@media (min-width:1600px){.rs{grid-template-columns:30rem minmax(0,1fr)}}
/* On a wide window the photo from the air lies under the houses, no larger than it is sharp; each house is a white line on it. Where a tile is not there the ground is as dark, so the lines show. */
@media (min-width:960px){.s-air,.s-by{display:block}.s-plan{background:#4f564b}.s-in{--u:max(calc(100cqw/var(--c)),calc(100cqh/var(--c)),min(calc(100cqw/var(--w)),calc(100cqh/var(--h)),1.5px))}
.s-air img{position:absolute;width:calc(var(--tile) + .5px);height:calc(var(--tile) + .5px);max-width:none}.s-source{color:#fff;text-shadow:0 1px 2px #000}.s-source .s-by{display:inline}.s-north{color:#fff;filter:drop-shadow(0 1px 1px #000)}
.s-in .s-st{fill:none}.s-in .s-bd{fill:rgba(255,255,255,.1);stroke:rgba(255,255,255,.85);stroke-width:1.5}.s-in .s-me{fill:rgba(255,255,255,.18);stroke:#fff;stroke-width:3}.s-in .s-ot,.s-in a:hover .s-bd,.s-in a:hover .s-me{fill:rgba(47,111,237,.5);stroke:#fff}.s-in .s-ot{stroke-width:3.5}}
@media (orientation:landscape) and (max-height:520px){.rs{grid-template-columns:minmax(17rem,46%) minmax(0,1fr)}.rs-l{padding-left:env(safe-area-inset-left)}}
@media (forced-colors:active){.s-chips .on{background:SelectedItem;color:SelectedItemText;forced-color-adjust:none}.s-who [aria-pressed=true]::before,.s-key .s-on::before,.s-key .s-no::before{forced-color-adjust:none}}
`;
