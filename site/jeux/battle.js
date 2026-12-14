import {DATA} from './data.js';
/* Bataille de cartes (règles du jeu de cartes « Top Trumps ») */
const $=id=>document.getElementById(id);
const LOGO='<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="#7fb2f5" d="M32 4 56.2 18 44.1 25 32 18z"/><path fill="#1c69d4" d="M32 4 7.8 18 19.9 25 32 18z"/><path fill="#0653b6" d="M7.8 18V46L19.9 39V25z"/><path fill="#0a3f8a" d="M7.8 46 32 60V46L19.9 39z"/><path fill="#1c69d4" d="M32 60 56.2 46 44.1 39 32 46z"/></svg>';
/* Les cartes viennent du catalogue CarPocket (fiches Wikipédia, valeurs du site) : ton deck d'abord. */
const DECK=DATA.cards.filter(c=>c.known>=3);
const STATS=[
 {k:'ch',label:'Puissance',unit:'ch',hi:true},
 {k:'vmax',label:'Vitesse max',unit:'km/h',hi:true},
 {k:'kg',label:'Poids',unit:'kg',hi:false,rule:'le plus léger gagne'},
 {k:'cc',label:'Cylindrée',unit:'cm³',hi:true},
 {k:'year',label:'Année',unit:'',hi:false,rule:'la plus ancienne gagne'}
];
const fmt=n=>n.toLocaleString('fr-FR');
const SIL={
 classic:'M4 36 Q4 27 12 25 L22 24 Q26 12 36 11 L52 11 Q58 11 61 18 L64 24 Q88 22 108 25 Q116 27 116 32 L116 36Z',
 hatch:'M5 36 L5 22 Q6 17 12 16 L26 15 L38 7 L66 6 Q72 6 76 12 L82 18 L106 21 Q115 23 115 30 L115 36Z',
 suv:'M5 36 L5 18 Q6 13 11 12 L22 11 L32 4 L80 3 Q86 3 90 8 L96 14 L110 17 Q116 19 116 26 L116 36Z',
 sport:'M4 36 Q4 28 10 26 L26 24 Q40 12 60 11 L72 12 Q84 15 96 22 L110 25 Q116 27 116 32 L116 36Z',
 gt:'M4 36 Q4 27 12 25 L30 23 Q42 12 58 12 L70 13 Q78 16 84 22 L108 24 Q116 26 116 32 L116 36Z',
 super:'M4 36 Q4 30 10 28 L30 26 Q46 14 62 14 L72 15 Q82 18 92 24 L110 27 Q117 29 116 34 L116 36Z'
};
function pic(c){
  if(c.photo)return `<img src="${c.photo}" alt="${c.maker} ${c.model}" draggable="false">`;
  return `<svg viewBox="0 0 120 50" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%;display:block;background:linear-gradient(160deg,#24507f,#0e1720)" aria-label="${c.maker} ${c.model}"><path d="${SIL[c.shape]}" fill="#d9e6f5"/><circle cx="30" cy="37" r="8" fill="#0b0f13" stroke="#d9e6f5" stroke-width="2"/><circle cx="92" cy="37" r="8" fill="#0b0f13" stroke="#d9e6f5" stroke-width="2"/><text x="60" y="47" font-size="6" fill="#7fb2f5" text-anchor="middle" font-family="Inter,sans-serif">Illustration</text></svg>`;
}
function cardFace(c,{buttons=false,hl=null,res=null}={}){
  const rows=STATS.map(s=>{
    const known=c[s.k]!=null,v=known?(s.k==='year'?String(c[s.k]):fmt(c[s.k]))+(s.unit?' '+s.unit:''):'Non renseigné';
    const cls=hl===s.k?(res==='win'?' win':res==='lose'?' lose':' tie'):'';
    return buttons&&known?`<button class="srow${cls}" data-k="${s.k}"><i>${s.label}</i><b>${v}</b></button>`:`<span class="srow${cls}${known?'':' nr'}"><i>${s.label}</i><b>${v}</b></span>`;
  }).join('');
  return `<span class="face front"><span class="front-in">
    <span class="head"><span><span class="maker">${c.maker}</span><span class="model">${c.model}</span></span><span class="mini">${LOGO}</span></span>
    <span class="pic">${pic(c)}</span><span class="srows">${rows}</span></span></span>`;
}
const back=()=>`<span class="face back"><span class="back-in"><span class="back-logo">${LOGO}</span><span class="back-mark"><b>Car</b>Pocket</span></span></span>`;

let B=null;
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
function start(){
  window.gameStart('battle');
  // Ton deck en priorité, complété au hasard par le catalogue
  const mine=shuffle(DECK.filter(c=>c.deck)),rest=shuffle(DECK.filter(c=>!c.deck));
  const d=shuffle([...mine.slice(0,5),...rest].slice(0,10));
  if(mine.length){d.sort((a,b)=>(b.deck?1:0)-(a.deck?1:0));const m=d.filter(c=>c.deck).slice(0,5),o=d.filter(c=>!m.includes(c));d.length=0;d.push(...shuffle([...m,...o.slice(0,5-m.length)]),...o.slice(5-m.length))}
  B={me:d.slice(0,5),ai:d.slice(5),pot:[],turn:'me',round:0,busy:false};
  $('bVs').hidden=false;window.showScreen('battle');render();
}
function render(){
  const {me,ai}=B;
  $('bScore').innerHTML=`Toi <b>${me.length}</b> · Rival <b>${ai.length}</b>`;
  $('bPot').textContent=B.pot.length?`${B.pot.length} carte${B.pot.length>1?'s':''} en jeu après l'égalité`:'';
  $('bAi').innerHTML=`<div class="slot"><div class="card">${back()}</div></div>`;
  $('bMe').innerHTML=`<div class="slot"><div class="card">${cardFace(me[0],{buttons:B.turn==='me'})}</div></div>`;
  $('bMsg').innerHTML=B.turn==='me'?'<strong>À toi de jouer</strong>Choisis la caractéristique la plus forte de ta carte.':'<strong>Le rival choisit…</strong>';
  $('bNext').hidden=true;
  if(B.turn==='ai')setTimeout(aiPlay,900);
}
// le rival choisit la caractéristique où sa carte est la mieux classée dans le paquet
function aiPlay(){
  const c=B.ai[0];
  const rank=s=>{const vals=DECK.map(x=>x[s.k]).filter(v=>v!=null);const better=vals.filter(v=>s.hi?v<c[s.k]:v>c[s.k]).length;return better/Math.max(1,vals.length-1)+Math.random()*.15};
  const s=STATS.filter(x=>c[x.k]!=null).sort((a,b)=>rank(b)-rank(a))[0];
  play(s.k);
}
function play(k){
  if(B.busy)return;B.busy=true;
  const s=STATS.find(x=>x.k===k),a=B.me[0],b=B.ai[0],va=a[k],vb=b[k];
  const unknown=va==null||vb==null;
  const res=unknown||va===vb?'tie':(s.hi?va>vb:va<vb)?'win':'lose';
  $('bMe').innerHTML=`<div class="slot"><div class="card">${cardFace(a,{hl:k,res})}</div></div>`;
  $('bAi').innerHTML=`<div class="slot"><div class="card flipin">${cardFace(b,{hl:k,res:res==='win'?'lose':res==='lose'?'win':'tie'})}</div></div>`;
  const u=v=>v==null?'non renseigné':(k==='year'?String(v):fmt(v))+(s.unit?' '+s.unit:'');
  const who=B.turn==='me'?'Tu as choisi':'Le rival a choisi';
  const head=res==='win'?'Tu gagnes la manche':res==='lose'?'Le rival gagne la manche':unknown?'Manche nulle':'Égalité';
  $('bMsg').innerHTML=`<strong class="${res}">${head}</strong>${who} ${s.label.toLowerCase()}${s.rule?' ('+s.rule+')':''} : ${u(va)} contre ${u(vb)}.`;
  try{navigator.vibrate&&navigator.vibrate(res==='win'?20:res==='lose'?60:0)}catch(_){}
  B.me.shift();B.ai.shift();
  if(res==='tie'){B.pot.push(a,b)}
  else{const pile=res==='win'?B.me:B.ai;pile.push(a,b,...B.pot);B.pot=[];B.turn=res==='win'?'me':'ai'}
  B.round++;
  const over=!B.me.length||!B.ai.length||B.round>=30;
  $('bNext').hidden=false;$('bNext').textContent=over?'Voir le résultat':'Manche suivante';
  $('bNext').onclick=()=>{B.busy=false;over?end():render()};
}
function end(){
  const win=B.me.length>B.ai.length,draw=B.me.length===B.ai.length,tone=win?'win':draw?'tie':'lose';
  window.showResult({game:'Bataille de cartes',coins:win?60:draw?20:10,score:win?{board:'battle',value:1}:null,tone,title:win?'Bataille gagnée':draw?'Match nul':'Bataille perdue',
    why:win?'Tu as raflé le paquet du rival.':draw?'Personne ne prend le dessus cette fois.':'Le rival a pris tes cartes. Retente ta chance !',
    rows:[['Tes cartes',String(B.me.length)],['Cartes du rival',String(B.ai.length)],['Manches jouées',String(B.round)]],
    again:start,back:()=>window.showScreen('garage')});
}
document.addEventListener('click',e=>{const b=e.target.closest('#bMe .srow');if(b&&B&&B.turn==='me'&&!B.busy)play(b.dataset.k)});
$('bQuit').addEventListener('click',()=>window.showScreen('garage'));
window.Battle={start};
window.CP={DECK,pic,fmt,LOGO};
