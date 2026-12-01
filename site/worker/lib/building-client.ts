// An address's screen of Same home? (pages/building.ts), on a phone: its look, and the script
// that makes each seam a circle he taps (once =, one flat; twice ≠, two flats; three times,
// nothing). Without script each seam is the plain choice it is drawn as, and Save sends it.
// What a Save stores is worked out by building.ts `plan`: the script runs that very function, so
// the line above Save ("13 answers") is what the server stores. Its look is lib/same-style.ts
// BUILDING_CSS.

import { plan } from '../building.ts';


/** The page's script for an address's screen: each seam's choice made a circle he taps, the line
 *  above Save and the flats drawn over the columns, worked out by `plan` at each tap. A tap on a
 *  seam he cannot make one flat says why, on that line, and leaves it ≠ or empty. When a part comes
 *  back with a step of a Save still to send (data-step), it is sent at once, as his tap on it would be. */
export const BUILDING_SCRIPT = `(()=>{const __name=f=>f;const plan=(${plan.toString()});
const WHY={t:'You answered that two of these are two homes.',f:'The facts keep two of these apart.',u:'You were not sure about two of these: answer them on their own.','-':'No question links these ads.'};
function on(s){const g=s&&s.querySelector('.bgrid');if(!g||g.dataset.on)return;g.dataset.on='1';
const ties=(g.dataset.ties||'').split('|'),pairs=g.dataset.pairs?g.dataset.pairs.split(',').map(p=>p.split('-').map(Number)):[],ads=(g.dataset.ads||'').split(',').map(Number);
const seams=Array.prototype.slice.call(document.querySelectorAll('[name=seam][form=bsave]')),line=s.querySelector('.bline'),save=s.querySelector('#bsave button[value=save]');let note='';
seams.forEach((el,i)=>{if(el.tagName!=='SELECT')return;const b=document.createElement('button');b.type='button';b.className='seam';b.dataset.i=i;el.parentNode.appendChild(b);
b.addEventListener('click',()=>{const was=el.value,next=was===''?'eq':was==='eq'?'ne':'';let v=next;
if(next==='eq'){const t=seams.map(x=>x.value);t[i]='eq';const r=plan(t,ties,pairs);if(r.broken>=0){v='ne';note=WHY[r.why]||WHY['-']}else note=''}else note='';
el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));draw()})});
s.querySelectorAll('.bfixed').forEach(b=>b.addEventListener('click',()=>{note=b.dataset.why||'';draw()}));
function draw(){const r=plan(seams.map(x=>x.value),ties,pairs);
seams.forEach((el,i)=>{const v=r.seams[i],b=el.parentNode.querySelector('.seam');if(!b)return;el.parentNode.classList.toggle('eq',v==='eq');
b.className='seam'+(v==='eq'?' eq':v==='ne'?' ne':'');b.textContent=v==='eq'?'=':v==='ne'?'\\u2260':'';
b.setAttribute('aria-label',(el.getAttribute('aria-label')||'')+(v==='eq'?': one flat. Tap for two flats':v==='ne'?': two flats. Tap to clear':': not said. Tap for one flat'))});
g.querySelectorAll('.bfl').forEach(x=>x.remove());
r.runs.forEach(([a,b,closed])=>{if(b===a&&!closed)return;const x=document.createElement('span');let k=0;for(let j=a;j<=b;j++)k+=ads[j]||1;
x.className='bfl '+(b>a?'one':'own');x.style.gridColumn=(2*a+1)+' / '+(2*b+2);x.textContent=b>a?'One flat, '+k+' ads':'Own flat';g.appendChild(x)});
const n=r.answers.filter(Boolean).length,left=pairs.length-n;
if(line)line.innerHTML=note?'<b>'+note+'</b>':n===0?'Nothing said yet: every pair here waits.':left===0?'<b>'+n+' answer'+(n===1?'':'s')+'</b>, every pair here.':'<b>'+n+' answer'+(n===1?'':'s')+'</b>, '+left+' pair'+(left===1?'':'s')+' keep waiting.';
if(save){save.disabled=n===0;save.textContent=n?'Save '+n+' answer'+(n===1?'':'s'):'Save'}}
draw()}
on(document.getElementById('stack'));
document.addEventListener('swapped',e=>{const s=e.target;if(!s||s.id!=='stack')return;on(s);
const f=s.querySelector('form[data-step]');if(f&&f.requestSubmit)f.requestSubmit(f.querySelector('button[name=answer]'))})})();`;
