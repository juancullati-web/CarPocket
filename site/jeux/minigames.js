import {DATA} from './data.js';
/* Quiz : « Devine la voiture », « Plus ou moins » et « Chronologie », sur le catalogue CarPocket.
   Une voiture n'entre dans une question que si la valeur demandée est renseignée. */
const $=id=>document.getElementById(id);
const KEY='carpocket-mini.'+DATA.userId;
const POOL=DATA.cards;
let M={best:0,chrono:0,guess:0};try{Object.assign(M,JSON.parse(localStorage.getItem(KEY))||{})}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(M))}catch(e){}};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const buzz=ms=>{try{navigator.vibrate&&navigator.vibrate(ms)}catch(_){}};
const Q=[
  {k:'ch',label:'puissance',unit:'ch',more:'Plus puissante',less:'Moins puissante',ask:(n,c)=>`La <b>${n}</b> est-elle plus ou moins puissante que la <b>${c}</b> ?`},
  {k:'vmax',label:'vitesse max',unit:'km/h',more:'Plus rapide',less:'Moins rapide',ask:(n,c)=>`La <b>${n}</b> va-t-elle plus ou moins vite que la <b>${c}</b> ?`},
  {k:'kg',label:'poids',unit:'kg',more:'Plus lourde',less:'Plus légère',ask:(n,c)=>`La <b>${n}</b> est-elle plus lourde ou plus légère que la <b>${c}</b> ?`},
  {k:'cc',label:'cylindrée',unit:'cm³',more:'Plus grosse',less:'Plus petite',ask:(n,c)=>`La <b>${n}</b> a-t-elle une plus grosse ou une plus petite cylindrée que la <b>${c}</b> ?`},
  {k:'year',label:'année',unit:'',more:'Plus récente',less:'Plus ancienne',ask:(n,c)=>`La <b>${n}</b> est-elle plus récente ou plus ancienne que la <b>${c}</b> ?`}
];
const fmt=n=>n.toLocaleString('fr-FR');
const pic=c=>`<img src="${c.photo}" alt="${c.name}" draggable="false">`;
const val=(c,q)=>q.k==='year'?String(c.year):fmt(c[q.k])+(q.unit?' '+q.unit:'');
const tile=(c,v,hidden)=>`<div class="mtile"><div class="mpic">${pic(c)}</div><div class="mtxt"><span>${c.maker}</span><b>${c.model}</b><em class="${hidden?'hid':''}">${hidden?'?':v}</em></div></div>`;

/* ---------- Plus ou moins ---------- */
let P=null;
function hlStart(){
  window.gameStart('higher');
  const d=shuffle(POOL.filter(c=>c.known>=2));P={cur:d[0],streak:0,q:null,last:null};
  window.showScreen('mini');hlRound();
}
/* Une question sur une valeur connue des deux voitures, jamais deux fois la même valeur */
function pickNext(q){const ok=POOL.filter(n=>n!==P.cur&&n!==P.last&&n[q.k]!=null&&n[q.k]!==P.cur[q.k]);return ok[Math.floor(Math.random()*ok.length)]}
function hlRound(){
  const qs=shuffle(Q.filter(q=>P.cur[q.k]!=null));P.q=qs[0];P.next=pickNext(P.q);
  const {cur,next,q}=P;
  $('mTitle').textContent='Plus ou moins';
  $('mScore').innerHTML=`Série <b>${P.streak}</b> · record <b>${M.best}</b>`;
  $('mBody').innerHTML=`<p class="mq">${q.ask(next.name,cur.name)}</p>
    <div class="mpair">${tile(cur,val(cur,q))}<div class="mvs">${q.label}</div>${tile(next,val(next,q),true)}</div>
    <div class="mbtns"><button class="btn" data-a="more">${q.more}</button><button class="btn alt" data-a="less">${q.less}</button></div>`;
  $('mFoot').hidden=true;
}
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
function hlAnswer(a){
  if(P.locked)return;P.locked=true;setTimeout(()=>{if(P)P.locked=false},1050);
  const {cur,next,q}=P,vc=cur[q.k],vn=next[q.k];
  const ok=vn===vc||(a==='more'?vn>vc:vn<vc);
  const em=$('mBody').querySelector('.mpair .mtile:last-child em');em.classList.remove('hid');em.textContent=val(next,q);em.classList.add(ok?'ok':'ko');
  $('mBody').querySelector('.mbtns').innerHTML=`<p class="mres ${ok?'win':'lose'}">${ok?(vn===vc?'Égalité, ça compte !':'Bien vu !'):'Raté !'}</p>`;
  buzz(ok?20:80);
  if(ok){P.streak++;if(P.streak>M.best){M.best=P.streak;save()}P.last=cur;P.cur=next;setTimeout(()=>{if(P&&!$('mini').hidden)hlRound()},1100)}
  else setTimeout(()=>{if(!P||$('mini').hidden)return;
    const rec=P.streak>=M.best&&P.streak>0;
    window.showResult({game:'Plus ou moins',coins:P.streak*5,score:P.streak?{board:'higher',value:P.streak}:null,tone:P.streak>=5?'win':P.streak>=2?'tie':'lose',title:`Série de ${P.streak}`,
      why:`La ${next.name} affiche ${val(next,q)} contre ${val(cur,q)} pour la ${cur.name}.`,
      rows:[['Bonnes réponses d\'affilée',String(P.streak)],['Ton record',String(M.best),rec?1:0]],again:hlStart,back:()=>window.showScreen('garage')});
  },1300);
}

/* ---------- Chronologie ---------- */
let C=null;
function chStart(){window.gameStart('chrono');C={round:0,score:0};window.showScreen('mini');chRound()}
function chRound(){
  const ys=new Set();C.cards=shuffle(POOL.filter(c=>c.year)).filter(c=>!ys.has(c.year)&&ys.add(c.year)).slice(0,4);C.picked=[];
  $('mTitle').textContent='Chronologie';
  $('mScore').innerHTML=`Manche <b>${C.round+1}</b>/5 · points <b>${C.score}</b>`;
  $('mBody').innerHTML=`<p class="mq">Touche les voitures <b>de la plus ancienne à la plus récente</b>.</p><div class="mgrid">${C.cards.map((c,i)=>`<button class="mcard" data-i="${i}"><span class="mnum"></span>${tile(c,'',false).replace('<em class="">','<em class="yr">')}</button>`).join('')}</div><div id="chRes"></div>`;
  $('mFoot').hidden=true;
}
function chPick(i){
  if(C.picked.includes(i)||C.picked.length>=4)return;
  C.picked.push(i);const b=$('mBody').querySelector(`.mcard[data-i="${i}"]`);b.classList.add('on');b.querySelector('.mnum').textContent=C.picked.length;buzz(10);
  if(C.picked.length===4)chCheck();
}
function chCheck(){
  const order=C.cards.map((c,i)=>i).sort((a,b)=>C.cards[a].year-C.cards[b].year);
  let pts=0;
  C.picked.forEach((i,pos)=>{const ok=C.cards[order[pos]].year===C.cards[i].year;if(ok)pts++;
    const b=$('mBody').querySelector(`.mcard[data-i="${i}"]`);b.classList.add(ok?'ok':'ko');b.querySelector('em').textContent=C.cards[i].year});
  C.score+=pts;C.round++;
  $('chRes').innerHTML=`<p class="mres ${pts===4?'win':pts>=2?'tie':'lose'}">${pts===4?'Parfait !':pts+' sur 4 bien placées'}</p><p class="mhint">Bon ordre : ${order.map(i=>C.cards[i].model+' ('+C.cards[i].year+')').join(' → ')}</p>`;
  $('mScore').innerHTML=`Manche <b>${C.round}</b>/5 · points <b>${C.score}</b>`;
  $('mFoot').hidden=false;
  if(C.round<5){$('mAgain').textContent='Manche suivante';$('mAgain').onclick=chRound}
  else{const rec=C.score>M.chrono;if(rec){M.chrono=C.score;save()}
    $('mAgain').textContent='Voir le résultat';$('mAgain').onclick=()=>window.showResult({game:'Chronologie',coins:C.score*3,score:{board:'chrono',value:C.score},tone:C.score>=15?'win':C.score>=9?'tie':'lose',title:`${C.score} points sur 20`,
      why:C.score>=15?'Belle culture automobile !':C.score>=9?'Pas mal, encore un effort sur les dates.':'Les années sont traîtres. Retente ta chance !',
      rows:[['Voitures bien placées',`${C.score} sur 20`],['Ton record',`${M.chrono}/20`,rec?1:0]],again:chStart,back:()=>window.showScreen('garage')})}
}

/* ---------- Devine la voiture ----------
   Une photo du catalogue part d'un détail et se dézoome en 8 secondes : plus on répond tôt, plus on marque. */
const ROUNDS=10,ZOOM_MS=8000;
let G=null;
function gStart(){
  window.gameStart('guess');
  const pool=shuffle(POOL.filter(c=>c.photoLarge));
  G={round:0,score:0,good:0,pool,cars:pool.slice(0,ROUNDS)};
  window.showScreen('mini');gRound();
}
/* Trois intrus, de la même silhouette quand c'est possible, jamais deux fois le même nom */
function choicesFor(c){
  const others=shuffle(G.pool.filter(o=>o.name!==c.name));
  const ordered=[...others.filter(o=>o.shape===c.shape),...others];
  const names=new Set([c.name]),pick=[];
  for(const o of ordered){if(pick.length===3)break;if(!names.has(o.name)){names.add(o.name);pick.push(o)}}
  return shuffle([c,...pick]);
}
const gPoints=()=>Math.max(10,Math.round(100*(1-Math.min(1,(performance.now()-G.t0)/ZOOM_MS))));
function gRound(){
  const c=G.cars[G.round];G.cur=c;G.choices=choicesFor(c);G.locked=false;G.t0=null;
  const fx=30+Math.random()*40,fy=35+Math.random()*30;
  $('mTitle').textContent='Devine la voiture';
  $('mScore').innerHTML=`Photo <b>${G.round+1}</b>/${ROUNDS} · <b>${G.score}</b> pts`;
  $('mBody').innerHTML=`<div class="gframe"><img id="gImg" src="${c.photoLarge}" alt="Voiture à deviner" draggable="false" style="transform-origin:${fx}% ${fy}%;transform:scale(5)"><span class="gpts" id="gPts">100</span></div>
    <div class="gopts">${G.choices.map((o,i)=>`<button class="gopt" data-g="${i}">${o.name}</button>`).join('')}</div><p class="mhint" id="gCredit"></p>`;
  $('mFoot').hidden=true;
  const next=G.cars[G.round+1];if(next){const pre=new Image();pre.src=next.photoLarge}
  const img=$('gImg'),begin=()=>{if(G&&!G.t0){G.t0=performance.now();requestAnimationFrame(gTick)}};
  if(img.complete)begin();else{img.onload=begin;img.onerror=begin}
}
function gTick(){
  if(!G||G.locked||!G.t0||$('mini').hidden)return;
  const k=Math.min(1,(performance.now()-G.t0)/ZOOM_MS),img=$('gImg');
  if(!img)return;
  img.style.transform=`scale(${(1+4*Math.pow(1-k,1.6)).toFixed(3)})`;
  $('gPts').textContent=gPoints();
  if(k<1)requestAnimationFrame(gTick);
}
function gAnswer(i){
  if(!G||G.locked||!G.t0)return;G.locked=true;
  const c=G.cur,ok=G.choices[i]===c,won=ok?gPoints():0;
  if(ok){G.score+=won;G.good++}
  buzz(ok?20:80);
  const img=$('gImg');img.style.transition='transform .5s ease';img.style.transform='scale(1)';
  $('gPts').textContent=ok?`+${won}`:'0';$('gPts').classList.add(ok?'ok':'ko');
  $('mBody').querySelectorAll('.gopt').forEach((b,j)=>{b.disabled=true;if(G.choices[j]===c)b.classList.add('ok');else if(j===i)b.classList.add('ko')});
  $('gCredit').textContent=`Photo : ${c.credit.replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>')} (Wikimedia Commons)`;
  $('mScore').innerHTML=`Photo <b>${G.round+1}</b>/${ROUNDS} · <b>${G.score}</b> pts`;
  G.round++;
  setTimeout(()=>{if(!G||$('mini').hidden)return;
    if(G.round<ROUNDS){gRound();return}
    const rec=G.score>M.guess;if(rec){M.guess=G.score;save()}
    window.showResult({game:'Devine la voiture',coins:G.good*6,score:{board:'guess',value:G.score},tone:G.good>=8?'win':G.good>=5?'tie':'lose',title:`${G.score} points`,
      why:G.good>=8?'Un vrai œil de collectionneur !':G.good>=5?'Pas mal : réponds plus tôt pour marquer davantage.':'Ouvre plus de boosters pour découvrir de nouvelles voitures.',
      rows:[['Bonnes réponses',`${G.good} sur ${ROUNDS}`],['Ton record',`${M.guess} pts`,rec?1:0]],again:gStart,back:()=>window.showScreen('garage')});
  },1600);
}

document.addEventListener('click',e=>{
  const g=e.target.closest('.gopt');if(g&&G&&!$('mini').hidden){gAnswer(+g.dataset.g);return}
  if($('mini').hidden)return;
  const a=e.target.closest('.mbtns button');if(a&&P)hlAnswer(a.dataset.a);
  const c=e.target.closest('.mcard');if(c&&C)chPick(+c.dataset.i);
});
$('mQuit').addEventListener('click',()=>{P=null;C=null;G=null;window.showScreen('garage')});
window.Mini={higher:()=>{C=null;G=null;$('mAgain').textContent='Rejouer';hlStart()},chrono:()=>{P=null;G=null;chStart()},guess:()=>{P=null;C=null;gStart()},best:()=>M};
