// Same home?: the pair page, the row on Opportunities, the lines on a home's page and his past
// answers. Only the site's tokens, so both themes follow.

export const SAME_CSS = `
/* ---- same home? ---- */
.sp{padding:6px 16px 0;max-width:760px}
.sp .back.phone{margin-left:-16px}
.sph{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.sph .cnt{font-size:.8125rem;font-weight:400;letter-spacing:0;color:var(--soft);white-space:nowrap}
/* the stack: the count is in the heading, which takes the focus when a pair comes in place */
.stack h1.title{flex:1;display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.stack h1.title:focus{outline:none}
.stack h1.title:focus-visible{outline:2px solid var(--blue);outline-offset:4px;border-radius:6px}
@keyframes stackin{from{opacity:0;transform:translateX(16px)}}
.stack.moved>.sph,.stack.moved>[id^="shown-"],.stack.moved>[id^="photos-"],.stack.moved>.empty1,.stack.moved>.gohome{animation:stackin .22s ease-out}
.stack.moved .askbar[data-toast] .sv{animation:veil .22s ease-out}
@media (prefers-reduced-motion:reduce){.stack.moved>.sph,.stack.moved>[id^="shown-"],.stack.moved>[id^="photos-"],.stack.moved>.empty1,.stack.moved>.gohome,.stack.moved .askbar .sv{animation:none}}
.gohome{margin-top:2px;text-align:center}
.gohome .btn{min-width:200px}
.sp .why{display:block;-webkit-line-clamp:none;margin-top:4px;color:var(--soft);font-size:.9375rem;line-height:1.35}
.sp .look{overflow-wrap:anywhere}
.sp .look b{color:var(--ink);font-weight:600}
/* the two ads, side by side */
.twin{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-top:14px}
.twin .col{min-width:0}
.twin .cph img,.twin .cph .nph{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;background:var(--wash)}
.twin .cph img+img{display:none}
.adsrc{display:flex;justify-content:space-between;align-items:baseline;gap:6px;margin-top:6px;font-size:.8125rem;color:var(--soft)}
.adsrc b{color:var(--ink);font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.adsrc a{color:var(--blue);font-weight:500;white-space:nowrap;min-height:44px;display:inline-flex;align-items:center}
/* the facts: one value where both agree, two where they differ */
.fx{margin-top:10px;border-top:1px solid var(--line)}
.fx .fr{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:8px;padding:7px 0 8px;border-bottom:1px solid var(--line);font-size:.9375rem;line-height:1.3}
.fx .fr>.k{grid-column:1/-1;font-size:.75rem;color:var(--soft);margin-bottom:1px}
.fx .fr.ag{grid-template-columns:84px minmax(0,1fr);align-items:baseline}
.fx .fr.ag>.k{grid-column:1;margin:0;font-size:.8125rem}
.fx .fr>.both{grid-column:2;text-align:center;color:var(--ink)}
.fx .fr>.nt2{grid-column:2;text-align:center;font-size:.75rem;color:var(--soft);margin-top:1px}
.fx .fr>.nt3{grid-column:1/-1;font-size:.75rem;color:var(--soft);margin-top:3px}
.fx .fr>.both::before,.fx .fr>.both::after{content:"";display:inline-block;width:22px;height:1px;background:var(--line2);vertical-align:.3em;margin:0 8px}
.fx .fr.df{background:var(--wash);margin:0 -16px;padding-left:16px;padding-right:16px}
.fx .fr.df>.val{font-weight:600;min-width:0;overflow-wrap:anywhere}
.fx .fr>.val .vb{display:block;height:3px;border-radius:2px;background:var(--soft);margin-top:6px;width:calc(var(--r)*100%)}
.fx .fr>.val.none{color:var(--faint);font-weight:400}
/* photos */
.pp h2{display:flex;justify-content:space-between;align-items:baseline;font-size:.8125rem;font-weight:600;color:var(--soft);margin:18px 0 6px}
.pp h2 small{font-weight:400}
.pp .ptwo{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.pp .pc{min-width:0}
.pp .pc>small{display:block;font-size:.75rem;color:var(--soft);margin-bottom:4px}
.pp .pg{display:grid;grid-template-columns:1fr 1fr;gap:3px;align-content:start}
.pp .pg img,.pp .shared img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:4px;background:var(--wash)}
.pp .shared{display:grid;grid-template-columns:repeat(4,1fr);gap:3px;padding-bottom:24px}
.pp .shared span{position:relative}
.pp .shared span:nth-child(n+5){display:none}
.pp .shared .plus{position:absolute;inset:0;display:grid;place-items:center;border-radius:4px;background:rgba(14,18,24,.55);color:#fff;font-weight:600}
.pp .shared .plus.dk{display:none}
/* the answers, kept within reach at the bottom: the two buttons and Not sure, about 100 px; the
   title asks the question, which a screen reader still hears in the bar */
.askbar{position:sticky;bottom:var(--tabs);z-index:5;margin:18px -16px 0;padding:8px 16px 4px;background:var(--bg);border-top:1px solid var(--line)}
.askbar .q{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;font-weight:600;font-size:1rem}
.askbar .ans{margin-top:0}
.askbar form:not(.ans){display:block}
.askbar .later{display:block;margin:2px auto 0;min-height:44px;padding:0 12px;background:none;border:0;color:var(--blue);font-size:.875rem;font-weight:500;cursor:pointer}
.askbar .later.on{text-decoration:underline}
.askbar .sv{margin-top:6px}
/* after an answer in the stack, for a few seconds: the line about it, with Undo, where Not sure is */
.stackjs .askbar[data-toast] .lf{display:none}
.askbar[data-toast] .sv{min-height:44px;margin-top:2px;font-size:.875rem;padding:0 2px}
/* nothing left: the line about the last answer stays where his thumb is, above the tabs */
.askbar.only{position:fixed;left:0;right:0;margin:0;padding:4px calc(16px + env(safe-area-inset-right)) 4px calc(16px + env(safe-area-inset-left))}
.askbar.only .sv{margin-top:0}
.askbar .sv:has(.said:empty):not([data-state]){display:none}
.askbar .sv b{color:var(--ink);font-weight:600}
.askbar .sv form{display:contents}
.askbar .next{display:flex;justify-content:flex-end;font-size:.875rem}
.askbar .next a{min-height:36px;display:inline-flex;align-items:center;font-weight:500}
/* the row on Opportunities */
.task.same .pr{display:flex;gap:3px;flex:none}
.task.same .pr img{width:36px;height:36px;object-fit:cover;border-radius:5px}
/* a line on a home's own page */
.alsoq{display:flex;align-items:center;gap:12px;margin:12px 0 0;padding:8px 10px;border:1px solid var(--line2);border-radius:12px;background:var(--bg)}
.alsoq .mi{display:flex;flex:none}
.alsoq .mi img{width:44px;height:44px;object-fit:cover;border-radius:6px}
.alsoq .txt{flex:1;min-width:0;font-size:.9375rem;line-height:1.3}
.alsoq .txt b{display:block;font-weight:600}
.alsoq .txt small{display:block;font-size:.8125rem;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.alsoq svg{color:var(--faint);flex:none}
.quiet1{margin-top:8px;font-size:.875rem;color:var(--soft);line-height:1.35}
.quiet1 a{color:var(--blue);font-weight:500;position:relative}
.quiet1 a::after{content:"";position:absolute;inset:-14px -8px}
/* the ads of one home */
.adsec:empty{display:none}
.adsec .sv:empty{display:none}
.d ul.ads{margin-top:6px}
.d ul.ads li{display:flex;align-items:center;gap:10px;min-height:56px;padding:8px 0;border-bottom:1px solid var(--line);font-size:.9375rem}
.d ul.ads li:first-child{border-top:1px solid var(--line)}
.ads li img,.ads li .nph{width:48px;height:48px;object-fit:cover;border-radius:6px;flex:none;background:var(--wash)}
.ads li .t{flex:1;min-width:0}
.ads li .t b{font-weight:600}
.ads li .t b a{color:var(--ink)}
.ads li .t small{display:block;font-size:.8125rem;color:var(--soft)}
.ads li form{display:contents}
.ads li .sep{flex:none;min-height:36px;padding:0 12px;border-radius:999px;border:1px solid var(--line2);background:var(--bg);font-size:.8125rem;font-weight:500;cursor:pointer}
.d ul.ads li.gone{background:var(--wash);margin:0 -16px;padding-left:16px;padding-right:16px}
.ads li.gone .t b{color:var(--soft)}
/* his past answers */
.sec2{font-size:.9375rem;font-weight:600;margin:22px 0 6px}
.pa{list-style:none;margin:0;padding:0 0 24px}
.pa li{display:flex;align-items:center;gap:10px;min-height:56px;padding:8px 0;border-bottom:1px solid var(--line);font-size:.9375rem}
.pa li:first-child{border-top:1px solid var(--line)}
.pa .pr{display:flex;flex:none}
.pa .pr img{width:34px;height:34px;object-fit:cover;border-radius:5px}
.pa .pr img+img{margin-left:3px}
.pa .t{flex:1;min-width:0}
.pa .t small{display:block;font-size:.8125rem;color:var(--soft)}
.pa .a{font-weight:600;white-space:nowrap;font-size:.875rem;text-align:right}
.pa .a a{display:block;color:var(--blue);font-weight:500;min-height:28px;line-height:28px}
.sp .task{margin:16px -16px 0}
.empty1{margin-top:22px;padding:22px 0;text-align:center;color:var(--soft)}
.empty1 b{display:block;color:var(--ink);font-size:1.0625rem;font-weight:600;margin-bottom:2px}

@media (min-width:960px){
 .sp{padding:28px 32px 40px;max-width:1080px}
 .sp .task{margin:16px 0 0}
 .twin{gap:24px;margin-left:174px}
 .pp .ptwo{margin-left:174px}
 .twin .cph{display:grid;grid-template-columns:2fr 1fr;grid-template-rows:repeat(2,minmax(0,1fr));gap:4px;height:210px}
 .twin .cph img,.twin .cph img+img{display:block;width:100%;height:100%;min-height:0;aspect-ratio:auto;border-radius:6px}
 .twin .cph img:first-child{grid-row:1/3}
 .twin .cph img:only-child{grid-column:1/3}
 .adsrc{font-size:.875rem}
 .fx .fr>.val .vb{width:calc(var(--r)*260px)}
 .fx .fr{grid-template-columns:150px minmax(0,1fr) minmax(0,1fr);column-gap:24px;padding:9px 0}
 .fx .fr>.k{grid-column:auto;font-size:.875rem;margin:0}
 .fx .fr.ag{grid-template-columns:150px minmax(0,1fr) minmax(0,1fr)}
 .fx .fr>.both,.fx .fr>.nt2{grid-column:2/4}
 .fx .fr>.nt3{grid-column:2/4}
 .fx .fr.df{margin:0;padding-left:0;padding-right:0}
 .fx .fr.df>.k{padding-left:10px}
 .pp .ptwo{gap:24px}
 .pp .pg{grid-template-columns:repeat(4,1fr)}
 .pp .shared{grid-template-columns:repeat(8,1fr)}
 .pp .shared span:nth-child(n+5){display:block}
 .pp .shared .plus.ph{display:none}
 .pp .shared .plus.dk{display:grid}
 .askbar{position:static;margin:22px 0 0;padding:16px 0 0;display:grid;grid-template-columns:1fr 380px;align-items:center;column-gap:24px}
 .askbar .q{position:static;width:auto;height:auto;overflow:visible;clip:auto;white-space:normal}
 .askbar.only{position:static;padding:16px 0 0}
 .askbar .ans{margin:0}
 .askbar>form:not(.ans),.askbar .sv,.askbar .next{grid-column:2}
 .d ul.ads li.gone{margin:0 -8px;padding-left:8px;padding-right:8px}
}
`;

// An address's screen of Same home? (pages/building.ts, lib/building-client.ts): the homes as columns,
// a seam between each two. Only the site's tokens, so both themes follow.
export const BUILDING_CSS = `
/* ---- same home?, one address ---- */
.bhead{margin-top:6px}
.bhead h2{font-size:1.1875rem;font-weight:650;letter-spacing:-.01em}
.bhead .bsub{color:var(--soft);font-size:.875rem;margin-top:2px}
.bstrip{margin:12px -16px 0;padding:0 16px 8px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin}
.bgrid{--cw:104px;--sw:84px;display:grid;grid-template-columns:repeat(var(--n),var(--cw) var(--sw)) var(--cw);grid-template-rows:22px 78px auto repeat(4,auto);row-gap:4px;width:max-content;font-size:.8125rem}
.stackjs .bgrid{--sw:30px}
.bgrid .bfl{grid-row:1;align-self:end;min-height:22px;display:flex;align-items:center;justify-content:center;font-size:.75rem;font-weight:600;border-radius:6px;color:var(--ink);white-space:nowrap;overflow:hidden}
.bgrid .bfl.one{background:var(--ink);color:var(--bg);border-radius:6px 6px 0 0}
.bgrid .bfl.own{box-shadow:inset 0 0 0 1px var(--line2)}
.bgrid .bph{grid-row:2;display:block;border-radius:8px;overflow:hidden;background:var(--wash)}
.bgrid .bph img{display:block;width:100%;height:100%;object-fit:cover}
.bgrid .bsrc{grid-row:3;display:flex;flex-direction:column;min-width:0;padding-top:2px}
.bgrid .bsrc a{font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:28px;display:flex;align-items:center}
.bgrid .bsm{grid-row:2;display:flex;align-items:center;justify-content:center;position:relative}
.bgrid .bsm select{width:100%;min-height:44px;font:inherit;font-size:.8125rem;color:var(--ink);background:var(--bg);border:1px solid var(--line2);border-radius:8px;padding:0 4px}
.stackjs .bgrid .bsm select{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);opacity:0}
.bgrid .bsm::before{content:"";position:absolute;left:-3px;right:-3px;top:50%;height:3px;margin-top:-1.5px}
.bgrid .bsm.eq::before{background:var(--ink)}
.seam{width:34px;height:34px;border-radius:50%;border:0;padding:0;display:grid;place-items:center;cursor:pointer;position:relative;z-index:1;
  background:var(--bg);border:1.5px dashed var(--soft);font-size:1rem;font-weight:700;line-height:1;color:var(--ink);touch-action:manipulation}
.seam::after{content:"";position:absolute;inset:-6px}
.seam.eq{background:var(--ink);color:var(--bg);border:0}
.seam.ne{border:1.5px solid var(--ink)}
.seam:focus-visible,.bfixed:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.bgrid .bfx{grid-row:1/-1;position:relative}
.bgrid .bfx::before{content:"";position:absolute;top:0;bottom:0;left:50%;border-left:1px dashed var(--line2)}
.bfixed{position:absolute;top:50px;left:50%;margin-left:-15px;width:30px;height:30px;border-radius:50%;border:0;background:var(--wash);color:var(--faint);font-weight:700;cursor:pointer}
.bfixed::after{content:"";position:absolute;inset:-7px}
.bgrid .bfv{display:flex;align-items:center;justify-content:center;min-height:26px;padding:0 4px;text-align:center;white-space:nowrap;color:var(--ink)}
.bgrid .bfv.span{gap:8px}
.bgrid .bfv.span::before,.bgrid .bfv.span::after{content:"";flex:1;max-width:64px;height:1px;background:var(--line2)}
.bgrid .bfv.none{color:var(--faint)}
.bhint{font-size:.8125rem;color:var(--soft);margin-top:4px;line-height:1.35}
.bhint i{font-style:normal;display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;font-weight:700;font-size:.75rem;vertical-align:-4px;margin:0 2px}
.bhint i.eq{background:var(--ink);color:var(--bg)}
.bhint i.ne{box-shadow:inset 0 0 0 1.5px var(--ink)}
.bhint .js{display:none}
.stackjs .bhint .js{display:inline}
.stackjs .bhint .nojs{display:none}
.bbar{display:flex;flex-direction:column;gap:4px;padding-bottom:6px}
.bbar .bline{font-size:.875rem;color:var(--soft);min-height:20px;margin-top:2px}
.bbar .bline b{color:var(--ink);font-weight:600}
.bbar .sv:not(:has(.said:empty))+.bline{display:none}
.bbar form{display:flex;flex-direction:column;align-items:stretch}
.bbar .btn{width:100%}
.bbar .btn[disabled]{opacity:.35;cursor:default}
.bstep{margin-top:18px;display:flex;flex-direction:column;gap:12px}
.bstep p{font-size:.9375rem}
.bstep .btn{width:100%}
`;
