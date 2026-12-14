import {DATA,server,loadRanking,avatarHtml,displayName} from './data.js';
const DIST=402.336, KEY='carpocket-jeux.'+DATA.userId;
const LOGO='<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="#7fb2f5" d="M32 4 56.2 18 44.1 25 32 18z"/><path fill="#1c69d4" d="M32 4 7.8 18 19.9 25 32 18z"/><path fill="#0653b6" d="M7.8 18V46L19.9 39V25z"/><path fill="#0a3f8a" d="M7.8 46 32 60V46L19.9 39z"/><path fill="#1c69d4" d="M32 60 56.2 46 44.1 39 32 46z"/></svg>';
/* Les voitures viennent du catalogue CarPocket (data.js) : le deck du joueur pour courir,
   tout le catalogue pour les rivaux. Accélération, vitesse et adhérence sont des indices de jeu
   calculés à partir de la puissance et du poids réels, pas des valeurs techniques. */
const CARS=DATA.rivals;
/* Profils 3D : unités sur 120 de long, y vers le haut, avant à droite. Un gabarit par silhouette,
   mis à la longueur et à la largeur réelles quand elles sont connues. */
const TPL={
 classic:{len:4.6,width:1.75,wy:7.5,wr:8.6,yb:7,arches:[[20,10.2],[96,10.2]],
   body:[['M',2,7],['Q',0,17,8,22],['L',60,23],['Q',96,24,113,21],['Q',119,18,119,13],['L',119,7]],
   cabin:[['M',8,22],['Q',14,38,30,38],['L',52,38],['Q',58,38,62,23]],roof:[16,54,38],pillar:40,head:20,tail:17,bumper:'chrome',grille:true,fenders:true},
 sedan:{len:4.7,width:1.8,wy:10,wr:10,yb:6,arches:[[21,12.5],[96,12.5]],
   body:[['M',2,7],['L',2,22],['Q',3,27,10,27],['L',92,27.5],['Q',108,26,115,22],['Q',119,19,119,14],['L',119,7]],
   cabin:[['M',14,27],['Q',22,37,34,37.5],['L',70,37.5],['Q',80,37,92,27.5]],roof:[30,74,37.5],pillar:54,head:22,tail:23,bumper:'plastic'},
 hatch:{len:4.1,width:1.75,wy:10.5,wr:10.5,yb:6,arches:[[21,13],[97,13]],
   body:[['M',3,7],['L',3,26],['Q',4,30,10,30],['L',90,29.5],['Q',108,27.5,115,23],['Q',119,20,119,15],['L',119,7]],
   cabin:[['M',8,30],['L',12,43],['L',70,43.5],['Q',80,42,92,29.5]],roof:[12,72,43.5],pillar:52,head:24,tail:26,bumper:'plastic'},
 suv:{len:4.6,width:1.86,wy:11,wr:11,yb:6,arches:[[22,13.5],[97,13.5]],
   body:[['M',3,6],['L',3,28],['Q',4,32,10,32],['L',90,31.3],['Q',108,29,115,25],['Q',119,22,119,16],['L',119,6]],
   cabin:[['M',10,32],['L',18,44],['L',78,44],['Q',84,43.5,94,31.3]],roof:[17,80,44],pillar:54,head:25,tail:28,bumper:'plastic',cladding:true},
 gt:{len:4.5,width:1.75,wy:9,wr:9.5,yb:6,arches:[[20,11.5],[97,11.5]],
   body:[['M',2,7],['L',2,19],['Q',3,24,10,24],['L',90,23],['Q',108,22,115,19],['Q',119,17,119,12],['L',119,7]],
   cabin:[['M',10,24],['Q',22,34,40,34.5],['L',58,34.5],['Q',66,34,76,23.5]],roof:[34,60,34.5],pillar:46,head:19,tail:20,bumper:'chrome'},
 sport:{len:4.4,width:1.85,wy:9.5,wr:10,yb:5.5,arches:[[20,12],[97,12]],
   body:[['M',2,6],['L',2,20],['Q',3,24,10,24],['L',90,22.5],['Q',108,21,115,17],['Q',119,15,119,11],['L',119,6]],
   cabin:[['M',8,24],['Q',24,33,42,33.5],['L',58,33.5],['Q',68,32.5,82,22.8]],roof:[36,60,33.5],pillar:48,head:18,tail:19,bumper:'plastic'},
 super:{len:4.6,width:2,wy:9.5,wr:10.5,yb:5,arches:[[20,12.5],[96,12.5]],
   body:[['M',2,6],['L',2,18],['Q',3,22,10,22],['L',92,20],['Q',108,18,115,14],['Q',119,12,119,9],['L',119,6]],
   cabin:[['M',14,21.5],['Q',30,30,46,30],['L',58,30],['Q',70,29,90,20.3]],roof:[42,60,30],pillar:56,head:16,tail:17,bumper:'plastic'}
};
const SPEC_CACHE={};
/* Un gabarit à la taille de la voiture : les hauteurs et les roues gardent leurs dimensions réelles. */
function makeSpec(car){
  const t=TPL[car&&car.shape]||TPL.sedan,len=car&&car.len?car.len/1000:t.len,k=t.len/len;
  const y=v=>v*k,pt=a=>a.map(([c,...n])=>[c,...n.map((v,i)=>i%2?y(v):v)]);
  return {...t,len,width:car&&car.width?car.width/1000:t.width,wy:y(t.wy),wr:y(t.wr),yb:y(t.yb),arches:t.arches.map(([x,r])=>[x,y(r)]),
    body:pt(t.body),cabin:pt(t.cabin),roof:[t.roof[0],t.roof[1],y(t.roof[2])],head:y(t.head),tail:y(t.tail)};
}
const SPECS=new Proxy(SPEC_CACHE,{get:(o,id)=>o[id]||(o[id]=makeSpec(byId(id)))});
const byId=id=>CARS.find(c=>c.id===id)||DATA.cards.find(c=>c.id===id);
const full=c=>c.name;
let S={best:{},bestS:{},sel:DATA.racers[0]?DATA.racers[0].id:null,mode:'drag'};
try{const s=JSON.parse(localStorage.getItem(KEY));if(s&&typeof s==='object')S=Object.assign(S,s)}catch(e){}
S.bestS=S.bestS||{};S.ghost=S.ghost||{};delete S.coins;S.mode=['sprint','guess','higher','chrono'].includes(S.mode)?S.mode:'drag';S.daily=S.daily||{};
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}};
const $=id=>document.getElementById(id);
const isSprint=()=>S.mode==='sprint';

const nr='<span class="nr">Non renseigné</span>';
const fmtN=n=>n.toLocaleString('fr-FR');
const frontHTML=c=>`<span class="face front"><span class="front-in">
  <span class="head"><span><span class="maker">${c.maker}</span><span class="model">${c.model}</span></span><span class="mini">${LOGO}</span></span>
  <span class="pic"><img src="${c.photo}" alt="${c.name}" draggable="false"></span>
  <span class="tiles"><span class="tile"><i>Puissance</i><b>${c.ch?fmtN(c.ch)+' ch':nr}</b></span><span class="tile"><i>Vitesse max</i><b>${c.vmax?fmtN(c.vmax)+' km/h':nr}</b></span><span class="tile"><i>Poids</i><b>${c.kg?fmtN(c.kg)+' kg':nr}</b></span><span class="tile"><i>Année</i><b>${c.year||nr}</b></span></span>
  <span class="credit">Photo : ${c.credit} (Wikimedia Commons)</span></span></span>`;
const backHTML=note=>`<span class="face back"><span class="back-in"><span class="back-logo">${LOGO}</span><span class="back-mark"><b>Car</b>Pocket</span>${note?`<span class="back-note">${note}</span>`:''}</span></span>`;

const HOW={
 drag:[['Attends le vert','avant d\'accélérer. Partir avant, c\'est perdu.'],['Garde l\'accélérateur enfoncé','et tire le levier séquentiel (+) quand les voyants passent au bleu.'],['Gagne des pièces','à échanger contre des boosters CarPocket.']],
 higher:[['Une voiture, une caractéristique','puissance, vitesse, poids, cylindrée ou année.'],['Devine si la suivante fait plus ou moins','avant de voir sa valeur.'],['Enchaîne les bonnes réponses','pour battre ton record de série.']],
 chrono:[['4 voitures dans le désordre','tirées du catalogue CarPocket.'],['Touche-les de la plus ancienne à la plus récente.','1 point par voiture bien placée.'],['5 manches, 20 points','à aller chercher.']],
 guess:[['Une photo du catalogue','part d\'un détail et se dézoome en 8 secondes.'],['Choisis parmi 4 noms','le plus tôt possible : jusqu\'à 100 points par photo.'],['10 photos par partie','et 6 pièces par bonne réponse.']],
 sprint:[['Accélérateur et frein','La boîte est automatique, la voiture suit la route.'],['Freine avant chaque virage','pour passer sous la vitesse conseillée. Trop vite, c\'est la sortie de route.'],['Gagne des pièces','à échanger contre des boosters. Les voitures agiles ont leur chance.']]
};
/* Défi du jour : une voiture de ton deck, un chrono de référence simulé (pilotage propre) */
function today(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
const REFC={};
function refTime(mode,car){
  const key=mode+':'+car.id;if(REFC[key])return REFC[key];
  const keep=R,dt=1/240;let me=mk(car),t=0;
  if(mode==='drag'){R={me,sprint:false,sim:true};
    while(me.x<DIST&&t<90){if(t>=.2)me.started=true;if(me.started){if(me.shiftT<=0&&me.g<4&&rpmOf(me)>=.9){me.shiftT=qual(rpmOf(me),true)[1];me.g++}phys(me,dt)}t+=dt}}
  else{me.lane=2.1;me.started=true;R={me,sprint:true,sim:true};
    while(t<180&&me.x<END){const ci=me.crash?null:cornerInfo();const br=!!(ci&&ci.brakeNow);physS(me,dt,!br,br,false);t+=dt}t+=.2}
  R=keep;return REFC[key]=+t.toFixed(2);
}
function dailyDef(){const t=today();let h=0;for(const ch of t+DATA.userId)h=(h*31+ch.charCodeAt(0))>>>0;
  if(!DATA.racers.length)return null;
  const mode=h%2?'sprint':'drag',car=DATA.racers[(h>>>3)%DATA.racers.length];
  return {date:t,mode,car,target:+(refTime(mode,car)*(mode==='drag'?1.04:1.03)).toFixed(2)}}
function renderDaily(){
  const d=dailyDef();if(!d){$('daily').hidden=true;return}$('daily').hidden=false;const done=S.daily[d.date];
  $('daily').className='daily'+(done?' done':'');
  $('daily').innerHTML=`<img src="${d.car.photo}" alt="" draggable="false"><i>Défi du jour${done?' · réussi':''}</i><b>${d.mode==='drag'?'Drag race':'Sprint'} en ${full(d.car)}</b><span>${done?`Ton chrono : ${done.toFixed(2)} s · objectif ${d.target.toFixed(2)} s`:`Passe la ligne en moins de ${d.target.toFixed(2)} s`}</span><button id="dailyGo">${done?'Améliorer mon temps':'Relever le défi'}</button>`;
  $('dailyGo').onclick=()=>{CH=d;startRace()};
}
let CH=null;
const PITCH={drag:'Un départ au feu vert, cinq rapports, 402 mètres : chaque centième compte.',sprint:'Un kilomètre de virages de nuit. Freine au bon moment, sans dépasser la limite.',
  guess:'Une photo zoomée sur un détail : reconnais la voiture avant qu\'elle ne se dévoile.',higher:'Plus puissante ? Plus lourde ? Enchaîne les bons pronostics.',chrono:'Remets les voitures dans l\'ordre de leur sortie.'};
function chips(){
  const mb=window.Mini?window.Mini.best():{best:0,chrono:0};
  const bd=Object.values(S.best),bs=Object.values(S.bestS);
  const c={drag:[['Durée','≈ 15 s'],['Record',bd.length?Math.min(...bd).toFixed(2)+' s':'—']],
    sprint:[['Parcours','1 km · 7 virages'],['Record',bs.length?Math.min(...bs).toFixed(2)+' s':'—']],
    guess:[['Photos','10'],['Record',(mb.guess||0)+' pts']],higher:[['Record',mb.best+' d\'affilée']],chrono:[['Manches','5'],['Record',mb.chrono+'/20']]}[S.mode];
  return c.map(([k,v])=>`<span>${k} <b>${v}</b></span>`).join('');
}
function renderDeck(){
  const list=DATA.racers;
  if(!list.some(c=>c.id===S.sel))S.sel=list[0]?list[0].id:null;
  const sprint=S.mode==='sprint',rec=sprint?S.bestS:S.best;
  const bar=(l,v)=>`<span>${l}</span><s><i style="width:${v}%"></i></s>`;
  const missing=DATA.deck.length-list.length;
  $('deck').innerHTML=list.length?list.map(c=>{const b=rec[c.id];
    return `<button class="carrow" role="radio" data-id="${c.id}" aria-checked="${S.sel===c.id}"><img src="${c.photo}" alt="" draggable="false"><span><span class="cmk">${c.maker}</span><span class="nm">${c.model}</span>
      <span class="bars">${bar('Accél.',c.acc)}${bar('Vitesse',c.speed)}${sprint?bar('Adhérence',c.grip):''}</span><span class="rec">${b?'Record '+b.toFixed(2)+' s':'Pas encore de record'}</span></span><span class="radio"></span></button>`;
  }).join('')+(missing>0?`<p class="dnote">${missing} voiture${missing>1?'s':''} de ton deck ne peu${missing>1?'vent':'t'} pas courir : il leur manque la puissance ou le poids. Complète leur fiche pour les aligner.</p>`:'')
  :`<p class="dnote">Pour courir, ajoute à ton deck une voiture dont la puissance et le poids sont renseignés.</p>`;
  $('how').innerHTML=HOW[S.mode].map(h=>`<li><span><b>${h[0]}</b> ${h[1]}</span></li>`).join('');
  const bt=['guess','higher','chrono'].includes(S.mode);$('pickSec').hidden=bt;
  $('sPitch').textContent=PITCH[S.mode];$('sChips').innerHTML=chips();
  renderDaily();
  const car=byId(S.sel);
  $('start').disabled=!bt&&!car;
  $('start').textContent=bt?{guess:'Jouer',higher:'Jouer',chrono:'Jouer'}[S.mode]:car?`Lancer · ${car.name}`:'Aucune voiture prête';
}
window.showScreen=(id)=>{if(id==='garage'){goHome()}show(id)};
$('deck').addEventListener('click',e=>{
  const b=e.target.closest('.carrow');if(!b||b.getAttribute('aria-disabled'))return;
  S.sel=b.dataset.id;save();renderDeck();
});
const TITLES={drag:'Drag race',sprint:'Sprint',guess:'Devine la voiture',higher:'Plus ou moins',chrono:'Chronologie'};
function openSetup(m){S.mode=m;save();renderDeck();$('sTitle').textContent=TITLES[m];const t=document.querySelector(`.gtile[data-m="${m}"] svg`);$('sArt').innerHTML=t?t.outerHTML:'';$('home').hidden=true;$('setup').hidden=false;document.body.classList.add('ingame');window.scrollTo(0,0)}
function goHome(){$('setup').hidden=true;$('home').hidden=false;document.body.classList.remove('ingame');renderHome();window.scrollTo(0,0)}
for(const id of ['modes','modes2'])$(id).addEventListener('click',e=>{const b=e.target.closest('.gtile');if(b)openSetup(b.dataset.m)});
$('sBack').addEventListener('click',goHome);
/* ---------- pièces et boosters ----------
   Les pièces restent dans ce navigateur. Le booster, lui, est tiré par le serveur CarPocket,
   2 par jour au plus : c'est cette limite qui protège la collection, pas le compteur de pièces. */
const BOOST=300;
/* Le solde vient du serveur : le navigateur ne fait que l'afficher. */
let COINS=0,TODAY=0,DAY_LIMIT=600;
const coinsText=()=>String(COINS);
/* Chaque partie est ouverte auprès du serveur, qui en comptera les pièces à la fin. */
let SESSION=null;
window.gameStart=key=>{SESSION=server('game-start',{game:key}).then(a=>a.session).catch(()=>null)};
async function credit(asked,score){
  const pending=SESSION;SESSION=null;
  const id=pending&&await pending;
  if(!id)return {granted:0,reason:'offline'};
  try{const a=await server('game-finish',{session:id,coins:asked,score:score||null});if(a.record)RANK=null;COINS=a.coins;if(a.today!=null)TODAY=a.today;if(a.daily_limit)DAY_LIMIT=a.daily_limit;return a}
  catch(e){if(e.body&&e.body.coins!=null)COINS=e.body.coins;return {granted:0,reason:'counted'}}
}
let EARN={today:0,limit:2,enabled:null,busy:false};
let STREAK=0;
async function boosterState(){
  try{await server('streak').catch(()=>null);const [a,w]=await Promise.all([server('booster-current'),server('wallet')]);COINS=w.coins||0;STREAK=w.streak||0;if(w.today!=null)TODAY=w.today;if(w.daily_limit)DAY_LIMIT=w.daily_limit;EARN.enabled=!!a.enabled;if(a.earned_today!=null)EARN.today=a.earned_today;if(a.earned_limit)EARN.limit=a.earned_limit}
  catch(e){EARN.enabled=null}
  $('discoveries-link').hidden=!EARN.enabled;
  renderColl();
}
function renderColl(){
  const left=Math.max(0,EARN.limit-EARN.today),pct=Math.min(100,COINS/BOOST*100);
  $('cCoins').textContent=coinsText();window.setNavCoins?.(COINS);
  // Gain du jour : au plafond, on continue pour le plaisir.
  const day=$('cDay'),full=TODAY>=DAY_LIMIT;
  const serie=STREAK?` · Série de <b>${STREAK} jour${STREAK>1?'s':''}</b>`:'';
  day.innerHTML=(full?`<b>Pièces du jour gagnées.</b> Tu peux continuer à jouer pour le plaisir : le compteur repart à minuit.`:`Aujourd'hui : <b>${TODAY} / ${DAY_LIMIT}</b> pièces`)+serie;
  day.classList.toggle('full',full);$('cLeft').textContent=`${left}/${EARN.limit}`;$('cFill').style.width=pct+'%';
  const b=$('openBooster');
  if(EARN.enabled===false){b.disabled=true;b.textContent='Boosters pas encore ouverts sur ton compte';return}
  if(EARN.enabled===null){b.disabled=true;b.textContent='Boosters injoignables pour le moment';return}
  if(!left){b.disabled=true;b.textContent='Reviens demain pour 2 nouveaux boosters';return}
  b.disabled=COINS<BOOST||EARN.busy;
  b.textContent=EARN.busy?'Tirage en cours…':COINS>=BOOST?`Échanger ${BOOST} pièces contre un booster`:`Booster : encore ${BOOST-COINS} pièces`;
}
async function earnBooster(){
  if(COINS<BOOST||EARN.busy)return;
  EARN.busy=true;renderColl();
  try{
    const a=await server('booster-earn');
    COINS=a.coins;EARN.today=a.earned_today;if(a.earned_limit)EARN.limit=a.earned_limit;
    $('boMsg').innerHTML=`<strong>Booster gagné !</strong>3 voitures à découvrir t'attendent dans ton deck.`;
    show('booster');
  }catch(e){
    if(e.body&&e.body.earned_today!=null)EARN.today=e.body.earned_today;if(e.body&&e.body.coins!=null)COINS=e.body.coins;
    $('collMsg').textContent=e.message;$('collMsg').hidden=false;
  }
  EARN.busy=false;renderColl();renderHome();
}
$('openBooster').addEventListener('click',earnBooster);
$('boQuit').addEventListener('click',()=>window.showScreen('garage'));$('boDone').addEventListener('click',()=>window.showScreen('garage'));
window.CPS={get coins(){return COINS}};

/* ---------- classement entre amis ---------- */
const BOARDS=[['drag','Drag race'],['sprint','Sprint'],['higher','Plus ou moins'],['chrono','Chronologie'],['guess','Devine la voiture'],['deck','Collection']];
let RANK=null,BOARD='drag';
const fmtBest=(b,v)=>b==='drag'||b==='sprint'?(+v).toFixed(2).replace('.',',')+' s':b==='higher'?`série de ${v}`:b==='chrono'?`${v} / 20`:b==='guess'?`${v} pts`:`${v} voiture${v>1?'s':''}`;
async function renderRanking(){
  const box=$('rankList');
  $('rankTabs').innerHTML=BOARDS.map(([k,l])=>`<button type="button" data-board="${k}" aria-pressed="${k===BOARD}">${l}</button>`).join('');
  if(!RANK){box.innerHTML='<li class="rnote">Chargement du classement…</li>';try{RANK=await loadRanking()}catch(e){box.innerHTML='<li class="rnote">Classement injoignable pour le moment.</li>';return}}
  const lower=BOARD==='drag'||BOARD==='sprint';
  const rows=(BOARD==='deck'?RANK.sizes.map(r=>({user_id:r.user_id,best:r.cars})):RANK.records.filter(r=>r.board===BOARD))
    .filter(r=>RANK.people.has(r.user_id)).sort((a,b)=>lower?a.best-b.best:b.best-a.best);
  if(!rows.length){box.innerHTML=`<li class="rnote">Personne n'a encore de résultat ici. À toi de jouer !</li>`;return}
  const mine=rows.findIndex(r=>r.user_id===DATA.userId);
  const shown=rows.slice(0,10);if(mine>=10)shown.push(rows[mine]);
  box.innerHTML=shown.map(r=>{const p=RANK.people.get(r.user_id),pos=rows.indexOf(r)+1,car=r.car&&DATA.names.get(r.car);
    return `<li class="rrow${r.user_id===DATA.userId?' me':''}"><span class="rpos">${pos}</span><span class="ravatar">${avatarHtml(p.avatar,p.username)}</span><span class="rwho"><b>${displayName(p.username)}${r.user_id===DATA.userId?' (toi)':''}</b>${car?`<small>${car.replace(/[&<>"']/g,'')}</small>`:''}</span><span class="rbest">${fmtBest(BOARD,+r.best)}</span></li>`}).join('');
}
$('rankTabs').addEventListener('click',e=>{const b=e.target.closest('[data-board]');if(!b)return;BOARD=b.dataset.board;renderRanking()});
function renderHome(){
  renderColl();$('collMsg').hidden=true;renderRanking();
  const mb=window.Mini?window.Mini.best():{best:0,chrono:0};
  const bd=Object.values(S.best),bs=Object.values(S.bestS),done=Object.keys(S.daily).length;
  $('stats').innerHTML=`<div><b>${coinsText()}</b><span>pièces</span></div><div><b>${DATA.racers.length}</b><span>voiture${DATA.racers.length>1?'s':''} prête${DATA.racers.length>1?'s':''} à courir</span></div><div><b>${done}</b><span>défi${done>1?'s':''} réussi${done>1?'s':''}</span></div>`;
  $('recDrag').textContent=bd.length?`Record ${Math.min(...bd).toFixed(2)} s`:'Pas encore de record';
  $('recSprint').textContent=bs.length?`Record ${Math.min(...bs).toFixed(2)} s`:'Pas encore de record';
  $('recHigher').textContent=`Record : ${mb.best} d'affilée`;
  $('recChrono').textContent=`Record : ${mb.chrono}/20`;
  $('recGuess').textContent=mb.guess?`Record : ${mb.guess} pts`:'Pas encore de record';
  renderDaily();
}
function show(id){if(id!=='race'&&R&&R.phase!=='done'&&!$('race').hidden){R.phase='done';cancelAnimationFrame(raf)}for(const s of ['garage','race','result','mini','booster'])$(s).hidden=s!==id;document.body.dataset.screen=id;document.body.classList.toggle('racing',id==='race');document.body.classList.toggle('ingame',id!=='garage'||!$('setup').hidden);window.scrollTo(0,0)}

/* ================= Scène 3D ================= */
let T=null, G=null, loading=null;
const cv=$('cv');
function load3D(){
  if(loading)return loading;
  loading=Promise.all([import('three'),import('three/addons/environments/RoomEnvironment.js')]).then(([three,env])=>{T=three;build(env.RoomEnvironment)});
  return loading;
}
function tex(w,h,draw,rep){
  const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;
  if(rep){t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(rep[0],rep[1])}
  return t;
}
const rnd=(n=>()=>(n=(n*16807)%2147483647)/2147483647)(42);

function build(RoomEnvironment){
  const r=new T.WebGLRenderer({canvas:cv,antialias:true,powerPreference:'high-performance'});
  r.setPixelRatio(Math.min(devicePixelRatio||1,1.5));
  r.outputColorSpace=T.SRGBColorSpace;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=.82;
  r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap;
  const scene=new T.Scene();scene.background=new T.Color('#0b0f13');scene.fog=new T.Fog('#0b0f13',34,70);
  const pm=new T.PMREMGenerator(r);scene.environment=pm.fromScene(new RoomEnvironment(r),.04).texture;
  const F=14.5,cam=new T.OrthographicCamera(-F/2,F/2,F/2,-F/2,.1,200);
  scene.add(new T.HemisphereLight('#8aa6cc','#0b0d10',.28));
  const sun=new T.DirectionalLight('#d6e4ff',1.15);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-16,right:16,top:16,bottom:-16,near:1,far:90});sun.shadow.bias=-.0004;sun.shadow.normalBias=.03;
  scene.add(sun,sun.target);

  const L0=-60,L1=820,LEN=L1-L0,MID=(L0+L1)/2;
  const std=(o)=>new T.MeshStandardMaterial(o);
  // sol et piste
  const apron=new T.Mesh(new T.PlaneGeometry(LEN,80),std({map:tex(256,256,(g,w,h)=>{g.fillStyle='#1d2227';g.fillRect(0,0,w,h);for(let i=0;i<4000;i++){g.fillStyle=`rgba(${rnd()>.5?255:0},${rnd()>.5?255:0},${rnd()>.5?255:0},.05)`;g.fillRect(rnd()*w,rnd()*h,2,2)}},[LEN/6,80/6]),roughness:.95}));
  apron.rotation.x=-Math.PI/2;apron.position.set(MID,-.01,0);apron.receiveShadow=true;scene.add(apron);
  const asphaltTex=tex(512,512,(g,w,h)=>{g.fillStyle='#2b3036';g.fillRect(0,0,w,h);for(let i=0;i<26000;i++){const v=rnd();g.fillStyle=v>.6?`rgba(255,255,255,${.04+rnd()*.07})`:`rgba(0,0,0,${.06+rnd()*.12})`;g.fillRect(rnd()*w,rnd()*h,1+rnd()*1.5,1+rnd()*1.5)}},[LEN/7,9/7]);
  const track=new T.Mesh(new T.PlaneGeometry(LEN,9.6),std({map:asphaltTex,roughness:.88}));
  track.rotation.x=-Math.PI/2;track.position.set(MID,0,0);track.receiveShadow=true;scene.add(track);
  const paint=std({color:'#e9ebee',roughness:.55});
  for(const z of [-4.4,4.4]){const m=new T.Mesh(new T.BoxGeometry(LEN,.012,.16),paint);m.position.set(MID,.006,z);m.receiveShadow=true;scene.add(m)}
  // ---- piste de dragster réaliste ----
  const flat=(geo)=>{geo.rotateX(-Math.PI/2);return geo};
  const deco=(w,h,x,z,y,mat)=>{const m=new T.Mesh(flat(new T.PlaneGeometry(w,h)),mat);m.position.set(x,y,z);m.receiveShadow=true;scene.add(m);return m};
  // dalle de béton de départ (environ 600 pieds) avec joints de dilatation
  const concT=tex(512,512,(c,w,h)=>{c.fillStyle='#5c6269';c.fillRect(0,0,w,h);for(let i=0;i<30000;i++){const v=rnd();c.fillStyle=v>.55?`rgba(255,255,255,${.03+rnd()*.06})`:`rgba(0,0,0,${.04+rnd()*.08})`;c.fillRect(rnd()*w,rnd()*h,1+rnd()*1.6,1+rnd()*1.6)}
    for(let i=0;i<14;i++){c.fillStyle=`rgba(0,0,0,${.03+rnd()*.05})`;c.beginPath();c.ellipse(rnd()*w,rnd()*h,20+rnd()*70,10+rnd()*40,rnd()*3,0,7);c.fill()}
    c.fillStyle='rgba(20,22,25,.55)';c.fillRect(0,0,w,3);c.fillRect(0,0,3,h)},[38,2]);
  deco(190,9.6,72,0,.002,std({map:concT,roughness:.82}));
  // bac à burn : zone mouillée et brillante derrière la ligne
  deco(18,9.6,-13,0,.004,new T.MeshStandardMaterial({color:'#15191d',roughness:.12,metalness:.25}));
  // gomme déposée dans les traces de roues : très sombre au départ, s'estompe vers l'arrivée
  const groove=tex(1024,8,(c,w,h)=>{const gr=c.createLinearGradient(0,0,w,0);gr.addColorStop(0,'rgba(6,6,8,.95)');gr.addColorStop(.06,'rgba(6,6,8,.85)');gr.addColorStop(.3,'rgba(6,6,8,.55)');gr.addColorStop(.75,'rgba(6,6,8,.32)');gr.addColorStop(1,'rgba(6,6,8,.18)');c.fillStyle=gr;c.fillRect(0,0,w,h)});
  const grooveSoft=tex(16,64,(c,w,h)=>{const gr=c.createLinearGradient(0,0,0,h);gr.addColorStop(0,'rgba(0,0,0,0)');gr.addColorStop(.3,'#fff');gr.addColorStop(.7,'#fff');gr.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=gr;c.fillRect(0,0,w,h)});
  const grM=new T.MeshBasicMaterial({map:groove,alphaMap:grooveSoft,transparent:true,depthWrite:false});
  for(const lz of [-2.2,2.2])for(const dz of [-.8,.8])deco(440,.62,198,lz+dz,.008,grM);
  // ligne centrale continue, lignes de bord, numéros de couloir
  deco(LEN,.14,MID,0,.009,paint);
  const yel=std({color:'#e7b416',roughness:.55});
  for(const z of [-4.62,4.62])deco(LEN,.1,MID,z,.009,yel);
  function groundText(txt,x,z,w,h,col='#e9ebee',font=700,alpha=.92){
    const t=tex(512,Math.round(512*h/w),(c,W,H)=>{c.fillStyle=col;c.globalAlpha=alpha;c.font=`${font} ${H*.78}px Inter,Helvetica,sans-serif`;c.textAlign='center';c.textBaseline='middle';c.fillText(txt,W/2,H/2+H*.04)});
    const geo=new T.PlaneGeometry(w,h);geo.rotateX(-Math.PI/2);geo.rotateY(-Math.PI/2);
    const m=new T.Mesh(geo,new T.MeshStandardMaterial({map:t,transparent:true,depthWrite:false,roughness:.6}));m.position.set(x,.011,z);scene.add(m);return m;
  }
  groundText('2',-7,-2.2,3,3);groundText('1',-7,2.2,3,3);
  groundText('CarPocket',-34,0,8.4,1.8,'#7fb2f5',700,.75);
  groundText('CarPocket',150,-2.2,3.6,.8,'#e9ebee',300,.35);groundText('CarPocket',150,2.2,3.6,.8,'#e9ebee',300,.35);
  // repères de distance officiels (pieds) peints au bord, avec cônes de chronométrage
  const coneM=std({color:'#ff6a13',roughness:.5}),coneG=new T.ConeGeometry(.22,.6,16);
  for(const [x,lab] of [[18.3,'60 ft'],[100.6,'330 ft'],[201.2,'1/8 mile'],[304.8,'1000 ft'],[DIST,'1/4 mile']]){
    for(const sd of [-1,1]){groundText(lab,x,sd*3.85,lab.length>6?2.6:1.9,.5,'#e7b416',700,.95);
      const cn=new T.Mesh(coneG,coneM);cn.position.set(x,.3,sd*5.05);cn.castShadow=true;scene.add(cn)}
    deco(.12,9.2,x,0,.0095,new T.MeshBasicMaterial({color:'#e7b416',transparent:true,opacity:.55,depthWrite:false}));
  }
  // cellules de pré-placement et de placement au départ
  const beamPost=std({color:'#20262d',roughness:.5});
  for(const sd of [-1,1])for(const x of [-.4,.15]){const bp=new T.Mesh(new T.BoxGeometry(.12,.45,.12),beamPost);bp.position.set(x,.22,sd*4.75);scene.add(bp)}
  // herbe au-delà des murs, voie de service côté public
  const grassT=tex(256,256,(c,w,h)=>{c.fillStyle='#1b251d';c.fillRect(0,0,w,h);for(let i=0;i<9000;i++){c.fillStyle=rnd()>.5?`rgba(110,150,95,${.05+rnd()*.09})`:`rgba(0,0,0,${.1+rnd()*.15})`;c.fillRect(rnd()*w,rnd()*h,1.5,2.5)}},[LEN/8,1]);
  deco(LEN,6,MID,9,.001,std({map:grassT,roughness:1}));
  const roadT=tex(256,64,(c,w,h)=>{c.fillStyle='#262b31';c.fillRect(0,0,w,h);c.fillStyle='rgba(255,255,255,.5)';for(let x=0;x<w;x+=64)c.fillRect(x,h/2-1,32,2)},[LEN/12,1]);
  deco(LEN,4,MID,13.6,.002,std({map:roadT,roughness:.85}));
  // remorques et tentes du paddock, vues d'en haut
  const pcol=['#d9dee3','#1c69d4','#30363d','#a33a3a','#e0c08a','#f4f5f3'];
  for(let x=-50;x<L1;x+=14+rnd()*16){
    const w=6+rnd()*6,tr=new T.Mesh(new T.BoxGeometry(w,2.4,2.4),std({color:pcol[Math.floor(rnd()*pcol.length)],roughness:.5,metalness:.3}));tr.position.set(x,1.2,18.2);tr.castShadow=true;scene.add(tr);
    if(rnd()>.5){const tn=new T.Mesh(new T.ConeGeometry(2.4,1.4,4),std({color:'#f4f5f3',roughness:.8}));tn.rotation.y=Math.PI/4;tn.position.set(x+w/2+2.6,1.6,17.6);scene.add(tn)}
  }
  // départ et arrivée
  const sl=new T.Mesh(new T.BoxGeometry(.35,.014,8.8),paint);sl.position.set(0,.007,0);scene.add(sl);
  const chk=tex(64,256,(g,w,h)=>{const s=16;for(let y=0;y<h/s;y++)for(let x=0;x<w/s;x++){g.fillStyle=(x+y)%2?'#111':'#f2f2f2';g.fillRect(x*s,y*s,s,s)}});
  const fin=new T.Mesh(new T.PlaneGeometry(1.4,8.8),std({map:chk,roughness:.6}));fin.rotation.x=-Math.PI/2;fin.position.set(DIST+.7,.009,0);fin.receiveShadow=true;scene.add(fin);
  const metal=std({color:'#b9c2cb',metalness:.8,roughness:.35});
  for(const z of [-5.2,5.2]){const p=new T.Mesh(new T.BoxGeometry(.3,5,.3),metal);p.position.set(DIST+.7,2.5,z);p.castShadow=true;scene.add(p)}
  const beam=new T.Mesh(new T.BoxGeometry(.6,.9,10.8),std({color:'#1c69d4',roughness:.4,metalness:.3}));beam.position.set(DIST+.7,5.2,0);beam.castShadow=true;scene.add(beam);
  const signT=tex(1024,96,(g,w,h)=>{g.fillStyle='#1c69d4';g.fillRect(0,0,w,h);g.fillStyle='#fff';g.font='700 64px Inter,Helvetica,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('ARRIVÉE',w/2,h/2+3)});
  const sign=new T.Mesh(new T.PlaneGeometry(10.8,.9),new T.MeshBasicMaterial({map:signT}));sign.rotation.y=-Math.PI/2;sign.position.set(DIST+.39,5.2,0);scene.add(sign);
  // murs, bannières
  const concrete=std({color:'#5f6871',roughness:.92});
  const wf=new T.Mesh(new T.BoxGeometry(LEN,1.1,.35),concrete);wf.position.set(MID,.55,-5.7);wf.castShadow=wf.receiveShadow=true;scene.add(wf);
  const wn=new T.Mesh(new T.BoxGeometry(LEN,.9,.45),concrete);wn.position.set(MID,.45,5.8);wn.receiveShadow=true;scene.add(wn);
  const capT=tex(256,16,(c,w,h)=>{c.fillStyle='#f4f5f3';c.fillRect(0,0,w,h);c.fillStyle='#1c69d4';c.fillRect(0,0,w/2,h)},[LEN/6,1]);
  for(const [z,y] of [[-5.7,1.11],[5.8,.91]])deco(LEN,.5,MID,z,y,std({map:capT,roughness:.5}));
  const banT=tex(1024,96,(g,w,h)=>{g.fillStyle='#e6e9ec';g.fillRect(0,0,w,h);g.fillStyle='#1c69d4';g.fillRect(12,8,w-24,h-16);g.fillStyle='#fff';g.font='300 58px Inter,Helvetica,sans-serif';g.textBaseline='middle';const a='Car',b='Pocket';g.font='700 58px Inter,Helvetica,sans-serif';const wa=g.measureText(a).width;g.font='300 58px Inter,Helvetica,sans-serif';const wb=g.measureText(b).width;let x=w/2-(wa+wb)/2;g.font='700 58px Inter,Helvetica,sans-serif';g.fillText(a,x,h/2+3);g.font='300 58px Inter,Helvetica,sans-serif';g.fillText(b,x+wa,h/2+3)},[LEN/11,1]);
  const ban=new T.Mesh(new T.PlaneGeometry(LEN,.8),std({map:banT,roughness:.5}));ban.position.set(MID,.58,-5.52);ban.receiveShadow=true;scene.add(ban);
  for(const m of [100,200,300]){const bt=tex(256,128,(g,w,h)=>{g.fillStyle='#f4f5f3';g.fillRect(0,0,w,h);g.fillStyle='#1a2129';g.font='700 70px Inter,Helvetica,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(m+' m',w/2,h/2+4)});
    const b=new T.Mesh(new T.BoxGeometry(2,1,.08),[concrete,concrete,concrete,concrete,new T.MeshStandardMaterial({map:bt,roughness:.6}),concrete]);b.position.set(m,1.75,-5.7);b.castShadow=true;scene.add(b)}
  // tribune et public
  const stand=std({color:'#232a31',roughness:.9});
  for(let i=0;i<4;i++){const s=new T.Mesh(new T.BoxGeometry(LEN,.8+i*.8,1.6),stand);s.position.set(MID,(.8+i*.8)/2,-7.4-i*1.6);s.receiveShadow=true;scene.add(s)}
  // spectateurs à l'échelle : 73 px par mètre, épaules ~0,5 m, deux rangées par gradin
  const crowdT=tex(1024,110,(c,w,h)=>{c.fillStyle='#2a323b';c.fillRect(0,0,w,h);
    c.fillStyle='#1c4f93';for(const y of [18,73])for(let x=0;x<w;x+=40)c.fillRect(x+4,y,32,22);
    const shirts=['#d9dee3','#1c69d4','#7fb2f5','#a33a3a','#e0c08a','#f4f5f3','#5b6670','#2f7d4f','#e7b416','#14181c'],hair=['#2a1a10','#4a3020','#111','#7a5a35','#c9a46a','#888'];
    for(const y of [32,86])for(let x=20;x<w-16;x+=38+rnd()*14){if(rnd()<.18)continue;const xx=x+(rnd()-.5)*6,yy=y+(rnd()-.5)*5;
      c.fillStyle='rgba(0,0,0,.35)';c.beginPath();c.ellipse(xx+3,yy+4,19,14,0,0,7);c.fill();
      c.fillStyle=shirts[Math.floor(rnd()*shirts.length)];c.beginPath();c.ellipse(xx,yy,18,13,(rnd()-.5)*.3,0,7);c.fill();
      c.fillStyle=hair[Math.floor(rnd()*hair.length)];c.beginPath();c.arc(xx+(rnd()-.5)*3,yy-1,8.5,0,7);c.fill();
      if(rnd()<.12){c.fillStyle='#f0c9a0';c.beginPath();c.arc(xx-20,yy-12,4.5,0,7);c.arc(xx+20,yy-12,4.5,0,7);c.fill()}}},[LEN/14,1]);
  for(let i=0;i<4;i++)deco(LEN,1.5,MID,-7.4-i*1.6,.8+i*.8+.005,std({map:crowdT,roughness:.9}));

  // pylônes et nappes de lumière
  const glowT=tex(256,256,(g,w,h)=>{const gr=g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);gr.addColorStop(0,'rgba(255,226,180,.5)');gr.addColorStop(.5,'rgba(255,226,180,.16)');gr.addColorStop(1,'rgba(255,236,200,0)');g.fillStyle=gr;g.fillRect(0,0,w,h)});
  const glowM=new T.MeshBasicMaterial({map:glowT,transparent:true,depthWrite:false,blending:T.AdditiveBlending});
  const lampM=std({color:'#fff7e6',emissive:'#fff1d6',emissiveIntensity:4});
  for(let x=-30;x<L1;x+=36){
    const p=new T.Mesh(new T.CylinderGeometry(.12,.16,9,10),metal);p.position.set(x,4.5,-6.3);scene.add(p);
    const a=new T.Mesh(new T.BoxGeometry(.18,.18,2.4),metal);a.position.set(x,9,-5.2);scene.add(a);
    const h=new T.Mesh(new T.BoxGeometry(.9,.25,.6),lampM);h.position.set(x,8.85,-4.1);scene.add(h);
    const pool=new T.Mesh(new T.PlaneGeometry(18,14),glowM);pool.rotation.x=-Math.PI/2;pool.position.set(x,.02,-1.2);scene.add(pool);
  }
  // sapin de départ
  const tree=new T.Group(),treeL=[];
  const tp=new T.Mesh(new T.BoxGeometry(.14,2.4,.14),std({color:'#20262d',roughness:.6}));tp.position.y=1.2;tree.add(tp);
  for(let i=0;i<4;i++){const m=new T.Mesh(new T.SphereGeometry(.12,16,12),std({color:'#222',emissive:'#000'}));m.position.set(-.1,1.6+i*.26,0);tree.add(m);treeL.push(m)}
  tree.position.set(-1.2,0,0);scene.add(tree);
  // fumée
  const smokeT=tex(128,128,(g,w,h)=>{const gr=g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);gr.addColorStop(0,'rgba(220,226,232,.9)');gr.addColorStop(1,'rgba(220,226,232,0)');g.fillStyle=gr;g.fillRect(0,0,w,h)});
  const smoke=[];for(let i=0;i<150;i++){const s=new T.Sprite(new T.SpriteMaterial({map:smokeT,transparent:true,depthWrite:false,opacity:0}));s.visible=false;scene.add(s);smoke.push({s,life:0})}
  const shadowT=tex(128,128,(g,w,h)=>{const gr=g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);gr.addColorStop(0,'rgba(0,0,0,.75)');gr.addColorStop(.7,'rgba(0,0,0,.35)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,w,h)});
  G={r,cam,F,shadowT,envMap:scene.environment,drag:{scene,sun,treeL,smoke,F:24},cars:{},si:0};
  setActive('drag');
}

function shapeFrom(cmds,u,o){
  const s=new T.Shape(),P=(x,y)=>[x*u-o,y*u];
  for(const c of cmds){if(c[0]==='M')s.moveTo(...P(c[1],c[2]));else if(c[0]==='L')s.lineTo(...P(c[1],c[2]));else s.quadraticCurveTo(...P(c[1],c[2]),...P(c[3],c[4]))}
  return s;
}
const sm=(a,b,x)=>{const t=Math.min(Math.max((x-a)/(b-a),0),1);return t*t*(3-2*t)};
/* Galbe : la caisse se rétrécit vers l'avant et l'arrière, l'habitacle vers le toit */
function shapeIt(geo,sp,cab){
  const p=geo.attributes.position,half=sp.len/2,u=sp.len/120,by=sp.cabin[0][2]*u,ry=sp.roof[2]*u;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i);let k=1-.1*sm(.7,1.02,Math.abs(x)/half);
    if(cab)k*=1-.17*sm(0,1,(y-by)/(ry-by));
    p.setZ(i,p.getZ(i)*k);
  }
  geo.computeVertexNormals();return geo;
}
function clipX(pts,xl,keepRight){
  const out=[],inside=p=>keepRight?p.x>=xl:p.x<=xl;
  for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];
    if(inside(a))out.push(a);
    if(inside(a)!==inside(b)){const t=(xl-a.x)/(b.x-a.x);out.push(new T.Vector2(xl,a.y+t*(b.y-a.y)))}}
  return out;
}
function crescent(r0,r1){const s=new T.Shape();s.absarc(0,0,r0,0,Math.PI,false);s.lineTo(-r1,0);s.absarc(0,0,r1,Math.PI,0,true);s.closePath();return s}
function buildCar(id,color){
  const sp=SPECS[id],u=sp.len/120,o=sp.len/2,W=sp.width,BW=sp.fenders?W*.8:W,g=new T.Group();
  const paintM=new T.MeshPhysicalMaterial({color,metalness:.5,roughness:.26,clearcoat:1,clearcoatRoughness:.05});
  const glassM=new T.MeshPhysicalMaterial({color:'#22364a',metalness:.15,roughness:.03,clearcoat:1,envMapIntensity:2.2,side:T.DoubleSide});
  const plastic=new T.MeshStandardMaterial({color:'#14181c',roughness:.7});
  const chrome=new T.MeshStandardMaterial({color:'#eef2f6',metalness:1,roughness:.1});
  const add=(m,cast=true)=>{m.castShadow=cast;m.receiveShadow=true;g.add(m);return m};
  // caisse
  const s=shapeFrom(sp.body,u,o);
  for(const [ax,ar] of [...sp.arches].sort((a,b)=>b[0]-a[0])){s.lineTo((ax+ar)*u-o,sp.yb*u);s.lineTo((ax+ar)*u-o,sp.wy*u);s.absarc(ax*u-o,sp.wy*u,ar*u,0,Math.PI,false);s.lineTo((ax-ar)*u-o,sp.yb*u)}
  s.closePath();
  const bev=.13,bg=new T.ExtrudeGeometry(s,{depth:BW-2*bev,bevelEnabled:true,bevelThickness:bev,bevelSize:.06,bevelSegments:8,curveSegments:28});
  bg.translate(0,0,-(BW-2*bev)/2);const bodyMesh=add(new T.Mesh(shapeIt(bg,sp,false),paintM));
  // habitacle peint
  const cw=BW*.84,cs=shapeFrom(sp.cabin,u,o);cs.closePath();
  const cg=new T.ExtrudeGeometry(cs,{depth:cw-.16,bevelEnabled:true,bevelThickness:.08,bevelSize:.035,bevelSegments:6,curveSegments:24});cg.translate(0,0,-(cw-.16)/2);
  const cabMesh=add(new T.Mesh(shapeIt(cg,sp,true),paintM));
  // vitres latérales, séparées par le montant central
  const by=sp.cabin[0][2]*u,pts=cs.getPoints(20);let cx=0;pts.forEach(p=>cx+=p.x);cx/=pts.length;
  const win=pts.map(p=>new T.Vector2(cx+(p.x-cx)*.9,by+.07+(p.y-by)*.78));
  const px=sp.pillar*u-o;
  for(const part of [clipX(win,px+.05,true),clipX(win,px-.05,false)]){
    if(part.length<3)continue;
    const wg=new T.ExtrudeGeometry(new T.Shape(part),{depth:cw+.012,bevelEnabled:false});wg.translate(0,0,-(cw+.012)/2);
    add(new T.Mesh(shapeIt(wg,sp,true),glassM),false);
  }
  // pare-brise et lunette arrière
  const end=c=>[c[c.length-2],c[c.length-1]],C=sp.cabin;
  const segs=[[[C[0][1],C[0][2]],end(C[1])],[end(C[2]),end(C[3])]];
  for(const [a,b] of segs){
    const ax=a[0]*u-o,ay=a[1]*u,bx=b[0]*u-o,byy=b[1]*u,dx=bx-ax,dy=byy-ay,L=Math.hypot(dx,dy);
    const pg=new T.PlaneGeometry(L*.84,cw*.78);pg.rotateX(-Math.PI/2);pg.rotateZ(Math.atan2(dy,dx));
    const m=new T.Mesh(pg,glassM);m.position.set((ax+bx)/2-dy/L*.045,(ay+byy)/2+dx/L*.045,0);add(m,false);
  }
  // roues
  const R=sp.wr*u,tw=sp.fenders?.2:.26,wz=(sp.fenders?W/2-tw/2-.02:W/2-tw/2-.03),wheels=[];
  const tireM=new T.MeshStandardMaterial({color:'#0f1113',roughness:.92});
  const rimM=new T.MeshStandardMaterial({color:sp.fenders?'#e9ecef':'#b9c1c9',metalness:1,roughness:.2});
  const darkM=new T.MeshStandardMaterial({color:'#262c32',metalness:.6,roughness:.4});
  for(const [ax] of sp.arches)for(const z of [-1,1]){
    const w=new T.Group();
    const tg=new T.CylinderGeometry(R,R,tw,40);tg.rotateX(Math.PI/2);const tire=new T.Mesh(tg,tireM);tire.castShadow=true;w.add(tire);
    const rr=sp.fenders?.58:.68,rg=new T.CylinderGeometry(R*rr,R*rr,tw+.012,32);rg.rotateX(Math.PI/2);w.add(new T.Mesh(rg,rimM));
    const nSp=sp.fenders?8:5;
    for(let k=0;k<nSp;k++){const b=new T.Mesh(new T.BoxGeometry(R*rr*2*.96,R*(sp.fenders?.05:.14),.02),darkM);b.rotation.z=k*Math.PI/nSp;b.position.z=z*(tw/2+.008);w.add(b)}
    const hub=new T.CylinderGeometry(R*.16,R*.16,tw+.03,16);hub.rotateX(Math.PI/2);w.add(new T.Mesh(hub,chrome));
    w.position.set(ax*u-o,sp.wy*u,z*wz);g.add(w);wheels.push(w);
  }
  // ailes séparées (voitures anciennes) ou élargisseurs noirs (SUV)
  for(const [ax,ar] of sp.arches)for(const z of [-1,1]){
    if(sp.fenders){
      const fg=new T.ExtrudeGeometry(crescent(R+.11,R+.03),{depth:tw+.1,bevelEnabled:true,bevelThickness:.04,bevelSize:.03,bevelSegments:5,curveSegments:32});fg.translate(0,0,-(tw+.1)/2);
      const f=add(new T.Mesh(fg,paintM));f.position.set(ax*u-o,sp.wy*u,z*wz);
    }else if(sp.cladding){
      const fg=new T.ExtrudeGeometry(crescent(ar*u+.06,ar*u-.005),{depth:.05,bevelEnabled:false,curveSegments:32});
      const f=add(new T.Mesh(fg,plastic),false);f.position.set(ax*u-o,sp.wy*u,z*(BW/2)+(z<0?-.05:0));
    }
  }
  const [ra,rb]=sp.arches,rl=((rb[0]-rb[1])-(ra[0]+ra[1]))*u,rmx=((ra[0]+ra[1]+rb[0]-rb[1])/2)*u-o;
  if(sp.fenders){for(const z of [-1,1]){const b=add(new T.Mesh(new T.BoxGeometry(rl+.2,.05,tw+.1),plastic));b.position.set(rmx,sp.wy*u*.72,z*wz)}}
  else{const b=add(new T.Mesh(new T.BoxGeometry(rl,sp.cladding?.15:.06,BW+.02),sp.cladding?plastic:chrome),false);b.position.set(rmx,(sp.yb+3)*u,0)}
  // pare-chocs, calandre
  const bm=sp.bumper==='chrome'?chrome:plastic;
  for(const x of [120,0]){const b=add(new T.Mesh(new T.BoxGeometry(.09,.11,(sp.fenders?W:BW)*.96),bm));b.position.set(x*u-o+(x?.02:-.02),(sp.yb+3.5)*u,0)}
  if(sp.grille){const gr=add(new T.Mesh(new T.BoxGeometry(.08,.6,.5),chrome));gr.position.set(119*u-o,(sp.head-1)*u,0)}
  // feux
  const lamps={head:{},tail:{}};
  for(const z of [-1,1]){
    const headM=lamps.head[z]=new T.MeshStandardMaterial({color:'#fff',emissive:'#fff4dc',emissiveIntensity:3});
    const tailM=lamps.tail[z]=new T.MeshStandardMaterial({color:'#5a0a10',emissive:'#ff2a3d',emissiveIntensity:2.2});
    if(sp.fenders){
      const hg=new T.CylinderGeometry(.11,.11,.1,24);hg.rotateZ(Math.PI/2);
      const ring=new T.Mesh(new T.CylinderGeometry(.13,.13,.08,24).rotateZ(Math.PI/2),chrome);ring.position.set(116*u-o,sp.head*u,z*(BW/2-.05));g.add(ring);
      const h=new T.Mesh(hg,headM);h.position.set(116*u-o+.03,sp.head*u,z*(BW/2-.05));g.add(h);
    }else{const h=new T.Mesh(new T.BoxGeometry(.06,.1,.36),headM);h.position.set(119.6*u-o,sp.head*u,z*(BW/2-.28));g.add(h)}
    const t=new T.Mesh(new T.BoxGeometry(.06,.11,.26),tailM);t.position.set(.6*u-o-.02,sp.tail*u,z*(BW/2-.22));g.add(t);
  }
  if(!G.beamT)G.beamT=tex(256,128,(c,w,h)=>{const gr=c.createRadialGradient(0,h/2,4,0,h/2,w);gr.addColorStop(0,'rgba(255,241,214,.55)');gr.addColorStop(.6,'rgba(255,241,214,.14)');gr.addColorStop(1,'rgba(255,241,214,0)');c.fillStyle=gr;c.beginPath();c.moveTo(0,h*.42);c.lineTo(w,0);c.lineTo(w,h);c.lineTo(0,h*.58);c.fill()});
  const beamM=new T.Mesh(new T.PlaneGeometry(11,5.5),new T.MeshBasicMaterial({map:G.beamT,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));beamM.rotation.x=-Math.PI/2;beamM.position.set(o+5.4,.03,0);g.add(beamM);
  // ombre de contact
  const sh=new T.Mesh(new T.PlaneGeometry(sp.len+.8,W+.9),new T.MeshBasicMaterial({map:G.shadowT,transparent:true,depthWrite:false}));sh.rotation.x=-Math.PI/2;sh.position.y=.012;g.add(sh);
  // flamme d'échappement
  const fl=new T.Mesh(new T.ConeGeometry(.07,.55,12).rotateZ(Math.PI/2),new T.MeshBasicMaterial({color:'#9cc8ff',transparent:true,opacity:.95,blending:T.AdditiveBlending}));
  fl.position.set(-o-.25,(sp.yb+1.5)*u,-BW*.28);fl.visible=false;g.add(fl);
  G.scene.add(g);
  return {g,wheels,R,fl,len:sp.len,W,body:bodyMesh,cab:cabMesh,paint:paintM,glass:glassM,lamps,beam:beamM};
}
function resize3D(){
  if(!G)return;const w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;
  G.r.setSize(w,h,false);const a=w/h,F=G.F;Object.assign(G.cam,{left:-F*a/2,right:F*a/2,top:F/2,bottom:-F/2});G.cam.updateProjectionMatrix();
}
new ResizeObserver(resize3D).observe(cv);

/* ================= Tracé du sprint ================= */
// [longueur, rayon, sens] : sens 1 = droite, -1 = gauche
const SEGS=[[120],[90,70,1],[80],[70,45,-1],[60],[110,120,1],[40],[60,35,-1],[40,30,1],[100],[80,60,-1],[150],[260]];
const END=1000;
const TR=(()=>{
  let s=0;const segs=SEGS.map(([L,R=0,d=0])=>{const o={s0:s,L,R,d};s+=L;return o});
  const N=Math.ceil(s)+2,x=new Float32Array(N),z=new Float32Array(N),th=new Float32Array(N),k=new Float32Array(N);
  let X=0,Z=0,H=0,j=0;
  for(let i=0;i<N;i++){
    while(j<segs.length-1&&i>=segs[j].s0+segs[j].L)j++;
    const kk=segs[j].R?segs[j].d/segs[j].R:0;
    x[i]=X;z[i]=Z;th[i]=H;k[i]=kk;
    X+=Math.cos(H+kk/2);Z+=Math.sin(H+kk/2);H+=kk;
  }
  return {segs,N,x,z,th,k,total:s};
})();
function at(s){
  const i=Math.max(0,Math.min(TR.N-2,Math.floor(s))),f=Math.max(0,Math.min(1,s-i));
  return {x:TR.x[i]+(TR.x[i+1]-TR.x[i])*f,z:TR.z[i]+(TR.z[i+1]-TR.z[i])*f,th:TR.th[i]+(TR.th[i+1]-TR.th[i])*f,k:TR.k[i]};
}
const safeV=(grip,R,skill=1)=>Math.sqrt(grip/100*9.81*R)*skill;

function makeSmoke(scene){
  const smokeT=tex(128,128,(g,w,h)=>{const gr=g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);gr.addColorStop(0,'rgba(220,226,232,.9)');gr.addColorStop(1,'rgba(220,226,232,0)');g.fillStyle=gr;g.fillRect(0,0,w,h)});
  const smoke=[];for(let i=0;i<70;i++){const s=new T.Sprite(new T.SpriteMaterial({map:smokeT,transparent:true,depthWrite:false,opacity:0}));s.visible=false;scene.add(s);smoke.push({s,life:0})}
  return smoke;
}
function buildSprint(){
  const std=o=>new T.MeshStandardMaterial(o);
  const scene=new T.Scene();scene.background=new T.Color('#0b0f13');scene.fog=new T.Fog('#0b0f13',36,76);scene.environment=G.envMap;
  scene.add(new T.HemisphereLight('#8aa6cc','#0b0d10',.3));
  const sun=new T.DirectionalLight('#d6e4ff',1.1);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-20,right:20,top:20,bottom:-20,near:1,far:100});sun.shadow.bias=-.0004;sun.shadow.normalBias=.03;scene.add(sun,sun.target);
  // terrain
  let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;for(let i=0;i<TR.N;i++){x0=Math.min(x0,TR.x[i]);x1=Math.max(x1,TR.x[i]);z0=Math.min(z0,TR.z[i]);z1=Math.max(z1,TR.z[i])}
  const gw=x1-x0+300,gd=z1-z0+300;
  const grass=tex(256,256,(g,w,h)=>{g.fillStyle='#1a211d';g.fillRect(0,0,w,h);for(let i=0;i<9000;i++){g.fillStyle=rnd()>.5?`rgba(90,120,80,${.05+rnd()*.08})`:`rgba(0,0,0,${.1+rnd()*.15})`;g.fillRect(rnd()*w,rnd()*h,1.5,2.5)}},[gw/8,gd/8]);
  const gr=new T.Mesh(new T.PlaneGeometry(gw,gd),std({map:grass,roughness:1}));gr.rotation.x=-Math.PI/2;gr.position.set((x0+x1)/2,-.02,(z0+z1)/2);gr.receiveShadow=true;scene.add(gr);
  // rubans le long du tracé
  function ribbon(parts,y){
    const pos=[],uv=[],idx=[];
    for(const [s0,s1,a,b,vs] of parts){
      const base=pos.length/3,n=Math.max(1,Math.ceil((s1-s0)/2));
      for(let i=0;i<=n;i++){
        const s=s0+(s1-s0)*i/n,p=at(s),nx=-Math.sin(p.th),nz=Math.cos(p.th);
        pos.push(p.x+nx*a,y,p.z+nz*a,p.x+nx*b,y,p.z+nz*b);uv.push(0,s/vs,1,s/vs);
      }
      for(let i=0;i<n;i++){const q=base+i*2;idx.push(q,q+1,q+2,q+1,q+3,q+2)}
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g;
  }
  const L=TR.total-2;
  const asphalt=tex(512,512,(g,w,h)=>{g.fillStyle='#2b3036';g.fillRect(0,0,w,h);for(let i=0;i<26000;i++){const v=rnd();g.fillStyle=v>.6?`rgba(255,255,255,${.04+rnd()*.07})`:`rgba(0,0,0,${.06+rnd()*.12})`;g.fillRect(rnd()*w,rnd()*h,1+rnd()*1.5,1+rnd()*1.5)}});
  asphalt.wrapS=asphalt.wrapT=T.RepeatWrapping;asphalt.repeat.set(1.4,1);
  const road=new T.Mesh(ribbon([[-20,L,-4.8,4.8,7]],0),std({map:asphalt,roughness:.88}));road.receiveShadow=true;scene.add(road);
  const paint=std({color:'#e9ebee',roughness:.55});
  const lines=[[-20,L,-4.48,-4.32,10],[-20,L,4.32,4.48,10]];for(let s=-18;s<L-3;s+=6)lines.push([s,s+3,-.07,.07,10]);
  const ln=new T.Mesh(ribbon(lines,.006),paint);ln.receiveShadow=true;scene.add(ln);
  // vibreurs à l'intérieur des virages
  const kerbT=tex(64,64,(g,w,h)=>{g.fillStyle='#e9ebee';g.fillRect(0,0,w,h);g.fillStyle='#c8202f';g.fillRect(0,0,w,h/2)});kerbT.wrapS=kerbT.wrapT=T.RepeatWrapping;
  const kp=[];for(const sg of TR.segs)if(sg.R){const sd=sg.d;kp.push(sd>0?[sg.s0-6,sg.s0+sg.L+6,4.8,5.7,2]:[sg.s0-6,sg.s0+sg.L+6,-5.7,-4.8,2])}
  const kerb=new T.Mesh(ribbon(kp,.012),std({map:kerbT,roughness:.6}));kerb.receiveShadow=true;scene.add(kerb);
  // rails de sécurité
  const metal=std({color:'#b9c2cb',metalness:.8,roughness:.35});
  const nR=Math.floor((L+20)/4)*2,rail=new T.InstancedMesh(new T.BoxGeometry(4.05,.32,.08),metal,nR),post=new T.InstancedMesh(new T.BoxGeometry(.1,.7,.1),std({color:'#5f6871',roughness:.7}),nR);
  const m4=new T.Matrix4(),q=new T.Quaternion(),e=new T.Euler(),one=new T.Vector3(1,1,1);let ri=0;
  for(let s=-20;s<L-2&&ri<nR;s+=4){const p=at(s+2);for(const side of [-1,1]){if(ri>=nR)break;const nx=-Math.sin(p.th),nz=Math.cos(p.th);e.set(0,-p.th,0);q.setFromEuler(e);
    m4.compose(new T.Vector3(p.x+nx*side*7.4,.55,p.z+nz*side*7.4),q,one);rail.setMatrixAt(ri,m4);
    m4.compose(new T.Vector3(p.x+nx*side*7.5,.35,p.z+nz*side*7.5),q,one);post.setMatrixAt(ri,m4);ri++}}
  scene.add(rail,post);
  // spectateurs debout derrière les rails, surtout à l'extérieur des virages
  {
    const spots=[],tooClose=(x,z)=>{for(let j=0;j<TR.N;j+=2){const dx=TR.x[j]-x,dz=TR.z[j]-z;if(dx*dx+dz*dz<9.2*9.2)return true}return false};
    const zone=(s0,s1,side,rows,dens)=>{for(let s=s0;s<s1;s+=.85){const p=at(s),nx=-Math.sin(p.th),nz=Math.cos(p.th);
      for(let r=0;r<rows;r++){if(rnd()>dens)continue;const lat=side*(9.8+r*.9+(rnd()-.5)*.35),ds=(rnd()-.5)*.5;
        const x=p.x+nx*lat+Math.cos(p.th)*ds,z=p.z+nz*lat+Math.sin(p.th)*ds;if(!tooClose(x,z))spots.push([x,z,p.th])}}};
    for(const sg of TR.segs)if(sg.R){zone(sg.s0-25,sg.s0+sg.L+15,-sg.d,4,.78);if(sg.R<50)zone(sg.s0,sg.s0+sg.L,sg.d,2,.6)}
    zone(-15,25,-1,4,.85);zone(-15,25,1,3,.8);zone(END-30,END+20,-1,4,.9);zone(END-30,END+20,1,4,.9);
    const n=spots.length,bodyG=new T.CylinderGeometry(.2,.16,1.42,7);bodyG.translate(0,.71,0);
    const headG=new T.SphereGeometry(.12,10,8);headG.translate(0,1.6,0);
    const bodies=new T.InstancedMesh(bodyG,new T.MeshStandardMaterial({roughness:.85}),n),heads=new T.InstancedMesh(headG,new T.MeshStandardMaterial({roughness:.7}),n);
    const shirts=['#d9dee3','#1c69d4','#7fb2f5','#a33a3a','#e0c08a','#f4f5f3','#5b6670','#2f7d4f','#e7b416','#14181c','#c8202f'],skins=['#f0c9a0','#d9a77a','#a4704a','#6b4428','#2a1a10','#4a3020'];
    const m=new T.Matrix4(),q=new T.Quaternion(),cl=new T.Color();
    spots.forEach(([x,z,th],k)=>{const hgt=.88+rnd()*.24,sc=new T.Vector3(1,hgt,1);q.setFromEuler(new T.Euler(0,rnd()*6.28,0));
      m.compose(new T.Vector3(x,0,z),q,sc);bodies.setMatrixAt(k,m);heads.setMatrixAt(k,m);
      bodies.setColorAt(k,cl.set(shirts[Math.floor(rnd()*shirts.length)]));heads.setColorAt(k,cl.set(skins[Math.floor(rnd()*skins.length)]))});
    bodies.castShadow=true;scene.add(bodies,heads);
    // grillage de protection devant le public
    const fenceT=tex(64,64,(c,w,h)=>{c.strokeStyle='rgba(200,210,220,.55)';c.lineWidth=2;for(let i=-64;i<128;i+=10){c.beginPath();c.moveTo(i,0);c.lineTo(i+64,64);c.stroke();c.beginPath();c.moveTo(i,64);c.lineTo(i+64,0);c.stroke()}});
    fenceT.wrapS=fenceT.wrapT=T.RepeatWrapping;
    const fm=new T.MeshStandardMaterial({map:fenceT,transparent:true,depthWrite:false,side:T.DoubleSide,roughness:.6,metalness:.4});
    const fzone=(s0,s1,side)=>{const pos=[],uv=[],idx=[];const n2=Math.ceil((s1-s0)/2);
      for(let k=0;k<=n2;k++){const s=s0+(s1-s0)*k/n2,p=at(s),nx=-Math.sin(p.th),nz=Math.cos(p.th),x=p.x+nx*side*9.2,z=p.z+nz*side*9.2;pos.push(x,0,z,x,2.2,z);uv.push(s/1.2,0,s/1.2,2.2/1.2)}
      for(let k=0;k<n2;k++){const b=k*2;idx.push(b,b+2,b+1,b+1,b+2,b+3)}
      const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(idx);scene.add(new T.Mesh(geo,fm))};
    for(const sg of TR.segs)if(sg.R){fzone(sg.s0-25,sg.s0+sg.L+15,-sg.d);if(sg.R<50)fzone(sg.s0,sg.s0+sg.L,sg.d)}
    fzone(-15,25,-1);fzone(-15,25,1);fzone(END-30,END+20,-1);fzone(END-30,END+20,1);
  }
  // éclairage
  const glowT=tex(256,256,(g,w,h)=>{const gr=g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);gr.addColorStop(0,'rgba(255,226,180,.5)');gr.addColorStop(.5,'rgba(255,226,180,.16)');gr.addColorStop(1,'rgba(255,236,200,0)');g.fillStyle=gr;g.fillRect(0,0,w,h)});
  const glowM=new T.MeshBasicMaterial({map:glowT,transparent:true,depthWrite:false,blending:T.AdditiveBlending});
  const lampM=std({color:'#fff7e6',emissive:'#fff1d6',emissiveIntensity:4});
  let side=-1;
  for(let s=10;s<L;s+=44){const p=at(s),nx=-Math.sin(p.th),nz=Math.cos(p.th);side=-side;
    const pl=new T.Mesh(new T.CylinderGeometry(.12,.16,9,10),metal);pl.position.set(p.x+nx*side*8.4,4.5,p.z+nz*side*8.4);scene.add(pl);
    const h=new T.Mesh(new T.BoxGeometry(.9,.25,.6),lampM);h.position.set(p.x+nx*side*6.4,8.85,p.z+nz*side*6.4);h.rotation.y=-p.th;scene.add(h);
    const pool=new T.Mesh(new T.PlaneGeometry(18,14),glowM);pool.rotation.set(-Math.PI/2,0,p.th);pool.position.set(p.x+nx*side*2.5,.02,p.z+nz*side*2.5);scene.add(pool)}
  // départ et arrivée
  const chk=tex(64,256,(g,w,h)=>{const s=16;for(let y=0;y<h/s;y++)for(let x=0;x<w/s;x++){g.fillStyle=(x+y)%2?'#111':'#f2f2f2';g.fillRect(x*s,y*s,s,s)}});
  const st=new T.Mesh(ribbon([[0,.35,-4.4,4.4,1]],.014),paint);scene.add(st);
  const fl=new T.Mesh(ribbon([[END,END+1.4,-4.4,4.4,1.4]],.014),std({map:chk,roughness:.6}));scene.add(fl);
  const pe=at(END+.7),nx=-Math.sin(pe.th),nz=Math.cos(pe.th);
  for(const sd of [-1,1]){const p=new T.Mesh(new T.BoxGeometry(.3,5,.3),metal);p.position.set(pe.x+nx*sd*5.4,2.5,pe.z+nz*sd*5.4);p.castShadow=true;scene.add(p)}
  const beam=new T.Mesh(new T.BoxGeometry(.6,.9,11.2),std({color:'#1c69d4',roughness:.4,metalness:.3}));beam.position.set(pe.x,5.2,pe.z);beam.rotation.y=-pe.th;beam.castShadow=true;scene.add(beam);
  const signT=tex(1024,96,(g,w,h)=>{g.fillStyle='#1c69d4';g.fillRect(0,0,w,h);g.fillStyle='#fff';g.font='700 64px Inter,Helvetica,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('ARRIVÉE',w/2,h/2+3)});
  const sign=new T.Mesh(new T.PlaneGeometry(11.2,.9),new T.MeshBasicMaterial({map:signT}));sign.rotation.y=-pe.th-Math.PI/2;sign.position.set(pe.x-Math.cos(pe.th)*.32,5.2,pe.z-Math.sin(pe.th)*.32);scene.add(sign);
  // panneaux de virage
  const arrowT=d=>tex(128,128,(g,w,h)=>{g.fillStyle='#f4f5f3';g.fillRect(0,0,w,h);g.fillStyle='#c8202f';for(let i=0;i<3;i++){const x=20+i*34;g.beginPath();if(d>0){g.moveTo(x,24);g.lineTo(x+22,64);g.lineTo(x,104);g.lineTo(x+12,104);g.lineTo(x+34,64);g.lineTo(x+12,24)}else{g.moveTo(x+34,24);g.lineTo(x+12,64);g.lineTo(x+34,104);g.lineTo(x+22,104);g.lineTo(x,64);g.lineTo(x+22,24)}g.fill()}});
  const aT={1:arrowT(1),'-1':arrowT(-1)};
  for(const sg of TR.segs)if(sg.R){const p=at(sg.s0+sg.L*.5),out=-sg.d,nx2=-Math.sin(p.th),nz2=Math.cos(p.th);
    const b=new T.Mesh(new T.BoxGeometry(.08,1,2.2),[metal,metal,metal,metal,metal,metal]);
    const face=new T.Mesh(new T.PlaneGeometry(2.2,1),new T.MeshBasicMaterial({map:aT[sg.d]}));
    const grp=new T.Group();grp.add(b);face.rotation.y=-Math.PI/2;face.position.x=-.05;grp.add(face);
    grp.position.set(p.x+nx2*out*8.6,1.1,p.z+nz2*out*8.6);grp.rotation.y=-p.th;scene.add(grp)}
  // étincelles
  const sparkT=tex(32,32,(g,w,h)=>{const gr=g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);gr.addColorStop(0,'rgba(255,250,220,1)');gr.addColorStop(.35,'rgba(255,170,60,.9)');gr.addColorStop(1,'rgba(255,120,20,0)');g.fillStyle=gr;g.fillRect(0,0,w,h)});
  const sparks=[];for(let i=0;i<120;i++){const s=new T.Sprite(new T.SpriteMaterial({map:sparkT,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));s.visible=false;s.scale.set(.22,.22,1);scene.add(s);sparks.push({s,life:0,v:new T.Vector3()})}
  // traces de pneus et de terre
  const skidG=new T.PlaneGeometry(.55,.24);skidG.rotateX(-Math.PI/2);
  const skids=new T.InstancedMesh(skidG,new T.MeshBasicMaterial({color:'#fff',transparent:true,opacity:.6,depthWrite:false}),900);
  const c0=new T.Color('#000');for(let i=0;i<900;i++){skids.setMatrixAt(i,new T.Matrix4().makeScale(0,0,0));skids.setColorAt(i,c0)}
  skids.count=900;skids.frustumCulled=false;scene.add(skids);
  const debris=[];const dg=new T.BoxGeometry(1,1,1);
  for(let i=0;i<60;i++){const m=new T.Mesh(dg,new T.MeshStandardMaterial({color:'#15191d',roughness:.5,metalness:.4}));m.visible=false;m.castShadow=false;scene.add(m);debris.push({m,life:0,v:new T.Vector3(),w:new T.Vector3()})}
  return {scene,sun,smoke:makeSmoke(scene),treeL:[],F:17,sparks,skids,debris};
}
function setActive(mode){
  if(mode==='sprint'&&!G.sprint)G.sprint=buildSprint();
  const A=G[mode];G.scene=A.scene;G.sun=A.sun;G.smoke=A.smoke;G.treeL=A.treeL;G.F=A.F;G.sparks=A.sparks||null;G.skids=A.skids||null;G.debris=A.debris||null;G.ki=0;resize3D();
}
function placeRace(){
  for(const k in G.cars){G.cars[k].g.parent&&G.cars[k].g.parent.remove(G.cars[k].g)}
  G.cars={me:buildCar(R.me.car.id,'#1c69d4'),op:buildCar(R.op.car.id,'#c9cfd6')};
  if(R.ghost){const gc=buildCar(R.me.car.id,'#9cc8ff');gc.beam.visible=false;
    gc.g.traverse(o=>{if(!o.isMesh)return;o.castShadow=false;if(o.material.map===G.shadowT){o.visible=false;return}o.material=o.material.clone();o.material.transparent=true;o.material.opacity=.28;o.material.depthWrite=false;if(o.material.emissive)o.material.emissiveIntensity=0});
    G.cars.gh=gc}
  for(const c of Object.values(G.cars))c.g.rotation.order='YZX';
  for(const s of G.smoke){s.life=0;s.s.visible=false}
  if(G.sparks)for(const s of G.sparks){s.life=0;s.s.visible=false}
  if(G.debris)for(const d of G.debris){d.life=0;d.m.visible=false}
  if(G.skids){const z=new T.Matrix4().makeScale(0,0,0);for(let i=0;i<900;i++)G.skids.setMatrixAt(i,z);G.skids.instanceMatrix.needsUpdate=true}
}
/* position et cap d'une voiture : avant de la voiture à la distance p.x */
function pose(p,lane,len){
  if(!R.sprint)return {x:p.x-len/2,z:lane,th:0,y:0,roll:0,pitch:0};
  if(p.crash){const c=p.crash;return {x:c.x,z:c.z,th:c.yaw,y:c.y,roll:c.roll,pitch:c.pitch}}
  const lat=lane-(p.slipDir||0)*(p.slip||0),c=at(p.x-len/2),nx=-Math.sin(c.th),nz=Math.cos(c.th),k=at(p.x).k;
  return {x:c.x+nx*lat,z:c.z+nz*lat,th:c.th+(p.slipDir||0)*Math.min(p.slip||0,1.2)*.22,y:0,roll:Math.max(-.06,Math.min(.06,-k*p.v*p.v*.0016)),pitch:(p.pitchA||0)};
}
/* débris de carrosserie */
function spawnDebris(x,y,z,dx,dz,color,n){
  if(!G.debris)return;
  for(let i=0;i<n;i++){const d=G.debris[G.di=((G.di||0)+1)%G.debris.length];d.m.visible=true;d.life=6;d.m.material.color.set(Math.random()<.45?'#15191d':color);
    d.m.position.set(x,y,z);const sc=.06+Math.random()*.16;d.m.scale.set(sc*(1+Math.random()*2),sc*.4,sc*(1+Math.random()));
    d.v.set(dx*(1+Math.random()*5)+(Math.random()-.5)*5,2+Math.random()*4,dz*(1+Math.random()*5)+(Math.random()-.5)*5);d.w.set(Math.random()*12,Math.random()*12,Math.random()*12)}
}
/* tôle enfoncée : on pousse la carrosserie vers l'intérieur autour du point d'impact (repère de la voiture) */
function dent(c,lx,lz,ly,depth){
  for(const m of [c.body,c.cab]){
    const pos=m.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const d=Math.hypot((x-lx)*.85,(y-ly)*1.2,(z-lz)*1.4);if(d>1.05)continue;
      const f=Math.pow(1-d/1.05,1.6)*depth*(.75+.5*Math.sin(x*37+y*23));
      if(Math.abs(lz)>.2)pos.setZ(i,z-Math.sign(lz)*f*Math.min(1,Math.abs(z)/(Math.abs(lz)+.01)));
      if(Math.abs(lx)>.2)pos.setX(i,x-Math.sign(lx)*f*.8);
      if(ly>.9)pos.setY(i,y-f*.7);
    }
    pos.needsUpdate=true;m.geometry.computeVertexNormals();
  }
}
/* applique un choc : dégâts, bosse, phares cassés, débris, perte de performances */
function damage(p,key,amount,worldNx,worldNz,roof){
  const c=G.cars[key];if(!c||p.dmg>=100)return;
  p.dmg=Math.min(100,(p.dmg||0)+amount);
  // point d'impact dans le repère de la voiture
  const yaw=p.crash?p.crash.yaw:0,cs=Math.cos(yaw),sn=Math.sin(yaw);
  let lx=(worldNx*cs+worldNz*sn),lz=(-worldNx*sn+worldNz*cs);
  const half=c.len/2;lx=Math.max(-1,Math.min(1,lx*1.6))*(half-.35);lz=Math.sign(lz||1)*(c.W/2);
  if(roof)dent(c,0,0,1.6,.22);else dent(c,lx,lz,.55,Math.min(.24,.05+amount*.006));
  // feux cassés selon la zone touchée
  const side=lz>0?1:-1;
  if(lx>half*.35||amount>22){const m=c.lamps.head[side];if(m.emissiveIntensity>0){m.emissiveIntensity=0;m.color.set('#3a3f45');if(c.lamps.head[-side].emissiveIntensity===0)c.beam.visible=false;else c.beam.material.opacity=.5}}
  if(lx<-half*.35||amount>22){const m=c.lamps.tail[side];m.emissiveIntensity=0;m.color.set('#2a0a0e')}
  // peinture rayée, vernis terni, vitres étoilées
  const t=p.dmg/100;c.paint.roughness=.26+t*.45;c.paint.clearcoat=1-t*.85;c.paint.color.lerp(new T.Color('#3d4650'),amount/260);
  if(p.dmg>55){c.glass.roughness=.35;c.glass.color.set('#6c7c8a');c.glass.clearcoat=.2}
  // performances
  p.a0=p.a0b*(1-p.dmg*.0045);p.vm=p.vmb*(1-p.dmg*.0028);
}
function spawnSmoke(x,z,vx,vz,brown,dark){
  const s=G.smoke[G.si++%G.smoke.length];s.life=1;s.s.visible=true;s.brown=brown;
  s.s.material.color.set(dark?'#2b2f33':brown?'#8c7656':'#ffffff');s.dark=dark;
  s.s.position.set(x,.25,z);s.v=new T.Vector3(vx,.5+Math.random()*.5,vz);
}
function spawnSparks(x,y,z,dx,dz,n){
  if(!G.sparks)return;
  for(let i=0;i<n;i++){const s=G.sparks[G.spi=(G.spi||0)+1,G.spi%G.sparks.length];s.life=.5+Math.random()*.5;s.s.visible=true;s.s.position.set(x,y,z);
    s.v.set(dx*(2+Math.random()*6)+(Math.random()-.5)*4,1.5+Math.random()*4,dz*(2+Math.random()*6)+(Math.random()-.5)*4)}
}
function skidAt(x,z,yaw,brown){
  if(!G.skids)return;const i=G.ki++%900,m=new T.Matrix4().compose(new T.Vector3(x,.016,z),new T.Quaternion().setFromEuler(new T.Euler(0,-yaw,0)),new T.Vector3(1,1,1));
  G.skids.setMatrixAt(i,m);G.skids.setColorAt(i,new T.Color(brown?'#3b2f22':'#050505'));G.skids.instanceMatrix.needsUpdate=true;G.skids.instanceColor.needsUpdate=true;
}
function render3D(dt){
  if(!G||!R)return;
  const {me,op}=R,el=R.t0?R.t-R.t0:0;
  const P={};
  for(const [key,p,c,lane] of [['me',me,G.cars.me,me.lane],['op',op,G.cars.op,op.lane]]){
    const q=pose(p,lane,c.len);P[key]=q;
    c.g.position.set(q.x,q.y||0,q.z);c.g.rotation.set(q.roll||0,-q.th,q.pitch||0);
    for(const w of c.wheels)w.rotation.z=-p.x/c.R;
    c.fl.visible=p.flame>0;if(p.flame>0){c.fl.scale.set(.8+Math.random()*.6,1,1);p.flame-=dt}
    const cr=p.crash,sliding=p.slipping||(cr&&cr.speed>1.5&&cr.y<.05);
    if(p.started&&((el<1.8&&p.v<20&&!cr)||sliding)){
      const bx=-Math.cos(q.th)*(c.len/2-.6),bz=-Math.sin(q.th)*(c.len/2-.6),brown=cr&&cr.grass;
      for(const sd of [-1,1]){const wx=q.x+bx-Math.sin(q.th)*sd*c.W*.4,wz=q.z+bz+Math.cos(q.th)*sd*c.W*.4;
        if(Math.random()<(brown?1:.7))spawnSmoke(wx,wz,-Math.cos(q.th)*(.4+Math.random())+(brown?(Math.random()-.5)*3:0),-Math.sin(q.th)*(.4+Math.random())+(brown?(Math.random()-.5)*3:0),brown);
        if(sliding){p.skd=(p.skd||0)+dt;if(p.skd>.03){skidAt(wx,wz,q.th,brown);const fx=q.x+Math.cos(q.th)*(c.len/2-.7)-Math.sin(q.th)*sd*c.W*.4,fz=q.z+Math.sin(q.th)*(c.len/2-.7)+Math.cos(q.th)*sd*c.W*.4;skidAt(fx,fz,q.th,brown)}}}
      if(p.skd>.03)p.skd=0;
    }
  }
  if(G.debris)for(const d of G.debris)if(d.life>0){d.life-=dt;const m=d.m;
    if(m.position.y>.03||d.v.y>0){d.v.y-=9.81*dt;m.position.addScaledVector(d.v,dt);m.rotation.x+=d.w.x*dt;m.rotation.y+=d.w.y*dt;m.rotation.z+=d.w.z*dt;
      if(m.position.y<.03){m.position.y=.03;d.v.y*=-.25;d.v.x*=.5;d.v.z*=.5;d.w.multiplyScalar(.4);if(Math.abs(d.v.y)<.6)d.v.set(0,0,0)}}
    if(d.life<=0)m.visible=false}
  for(const [p,c] of [[me,G.cars.me],[op,G.cars.op]])if(R.sprint&&(p.dmg||0)>40&&Math.random()<(p.dmg-30)/90){
    const q=c.g.position,th=-c.g.rotation.y;spawnSmoke(q.x+Math.cos(th)*(c.len/2-.9),q.z+Math.sin(th)*(c.len/2-.9),-Math.cos(th)*.6,-Math.sin(th)*.6,false,true)}
  if(G.sparks)for(const s of G.sparks)if(s.life>0){s.life-=dt;s.v.y-=9.8*dt;s.s.position.addScaledVector(s.v,dt);if(s.s.position.y<.02){s.s.position.y=.02;s.v.y*=-.3;s.v.x*=.6;s.v.z*=.6}s.s.material.opacity=Math.min(1,s.life*2);if(s.life<=0)s.s.visible=false}
  for(const s of G.smoke)if(s.life>0){s.life-=dt*(s.brown?.4:.55);s.s.position.addScaledVector(s.v,dt);const k=(s.brown?2.6:s.dark?2.2:1.8)-s.life*(s.brown?1.6:1.2);s.s.scale.set(k,k,1);s.s.material.opacity=Math.max(s.life,0)*(s.brown?.55:s.dark?.6:.42);if(s.life<=0)s.s.visible=false}
  const cls=lights.map(l=>l.className);
  G.treeL.forEach((m,i)=>{const c=cls[i]==='on'?'#ffffff':cls[i]==='g'?'#35d07f':cls[i]==='x'?'#ff3b4f':'#000';m.material.emissive.set(c);m.material.emissiveIntensity=c==='#000'?0:4});
  // caméra isométrique
  const pm=P.me,lead=R.sprint?4:G.F*.22,tx=pm.x+Math.cos(pm.th)*lead,tz=R.sprint?pm.z+Math.sin(pm.th)*lead:0;
  R.shake=Math.max(0,(R.shake||0)-dt*2.2);const tt=R.t*38,shake=R.shake*.55*(Math.sin(tt)+Math.sin(tt*1.7+1))*.5,shz=R.shake*.55*Math.sin(tt*1.3+2)*.5;
  if(!R.cam){R.cam={x:tx,z:tz}}const kf=1-Math.exp(-dt*9);R.cam.x+=(tx-R.cam.x)*kf;R.cam.z+=(tz-R.cam.z)*kf;
  const cx=R.cam.x,cz=R.cam.z;
  if(R.sprint){G.cam.up.set(0,1,0);G.cam.position.set(cx-12+shake,14,cz+17+shz);G.cam.lookAt(cx+shake,0,cz+shz)}
  else{G.cam.up.set(1,0,0);G.cam.position.set(cx+shake,40,shz);G.cam.lookAt(cx+shake,0,shz)}
  G.sun.position.set(cx-10,24,cz+14);G.sun.target.position.set(cx+4,0,cz);
  if(R.ghost&&G.cars.gh){
    const xs=R.ghost,f=Math.max(0,el)/GSTEP,i=Math.min(xs.length-1,Math.floor(f)),gx=i>=xs.length-1?xs[xs.length-1]:xs[i]+(xs[i+1]-xs[i])*(f-i);
    const c=G.cars.gh,q=pose({x:gx,car:me.car},me.lane,c.len);c.g.position.set(q.x,0,q.z);c.g.rotation.set(q.roll||0,-q.th,0);for(const w of c.wheels)w.rotation.z=-gx/c.R;
    if(me.started&&me.fin==null&&!me.crash){let j=0;while(j<xs.length-1&&xs[j+1]<me.x)j++;const tg=(j+(xs[j+1]>xs[j]?(me.x-xs[j])/(xs[j+1]-xs[j]):0))*GSTEP,d=el-tg;
      const tag=$('ghostTag');tag.hidden=false;tag.textContent=`Fantôme ${d>0?'+':'−'}${Math.abs(d).toFixed(2).replace('.',',')} s`;tag.className=d>0?'lose':'win'}
  }
  G.r.render(G.scene,G.cam);
  const v=new T.Vector3(P.op.x,1.6,P.op.z).project(G.cam),tag=$('rtag'),gap=op.x-me.x;
  if(Math.abs(v.x)>1||Math.abs(v.y)>1){tag.hidden=false;tag.textContent=gap>0?`Rival +${Math.round(gap)} m ›`:`‹ Rival ${Math.round(gap)} m`;tag.className=gap>0?'r':'l'}else tag.hidden=true;
}

/* ================= Course ================= */
const RATIO=[.32,.5,.68,.85,1], GM=[1,.8,.62,.48,.38];
const mk=car=>({car,a0:3+car.acc/100*10,vm:car.vm,a0b:3+car.acc/100*10,vmb:car.vm,dmg:0,v:0,x:0,g:0,shiftT:0,started:false,fin:null,react:null,perfect:0,flame:0,slip:0,crashT:0,crashes:0});
const rpmOf=p=>Math.min(p.v/(p.vm*RATIO[p.g]),1);
function qual(r,seq){
  if(seq){if(r>=.995)return['Rupteur',.22];if(r>=.88)return['Parfait',.05];if(r>=.74)return['Correct',.14];return['Trop tôt',.32]}
  if(r>=.995)return['Rupteur',.32];
  if(r>=.88)return['Parfait',.12];
  if(r>=.74)return['Correct',.26];
  return['Trop tôt',.5];
}
const torque=p=>{const r=rpmOf(p);return p.a0*GM[p.g]*(r>=.995?.03:.65+.4*Math.sin(r*Math.PI*.85))};
function phys(p,dt){
  let a;
  if(p.fin!=null){a=-6.5}
  else if(p.shiftT>0){p.shiftT-=dt;a=-.6}
  else if(p.gasOff){a=-1.4}
  else a=torque(p);
  a-=.00035*p.v*p.v;
  p.v=Math.max(0,p.v+a*dt);p.x+=p.v*dt;
}
/* sprint : boîte auto, frein progressif, adhérence partagée entre virage et accélération */
const gripA=p=>p.car.grip/100*9.81;
const brakeMax=p=>gripA(p)*.8;
function autoBox(p,gasOn){
  if(p.shiftT>0||p.fin!=null)return;
  if(gasOn&&p.g<4&&rpmOf(p)>=.95){p.g++;p.shiftT=.16;p.flame=.12;if(p===R.me&&!R.sim){sndShift()}return}
  while(p.g>0&&p.v/(p.vm*RATIO[p.g-1])<.9&&rpmOf(p)<.62)p.g--;
}
const TOL=1.05;
function nearest(x,z,from){
  let bi=from,bd=1e9;for(let i=Math.max(0,from-10);i<Math.min(TR.N-1,from+80);i++){const dx=TR.x[i]-x,dz=TR.z[i]-z,d=dx*dx+dz*dz;if(d<bd){bd=d;bi=i}}
  const th=TR.th[bi],lat=(x-TR.x[bi])*-Math.sin(th)+(z-TR.z[bi])*Math.cos(th);return {i:bi,lat,th};
}
function startCrash(p,isMe,over){
  if(isMe)tone('sawtooth',180,.4,.08,90);
  const sp=SPECS[p.car.id],len=sp.len,lane=p.lane;
  const lat=lane-(p.slipDir||0)*(p.slip||0),c=at(p.x-len/2),nx=-Math.sin(c.th),nz=Math.cos(c.th),dir=Math.sign(at(p.x).k)||1;
  const yaw=c.th+dir*.12;
  p.crash={x:c.x+nx*lat,z:c.z+nz*lat,yaw,vx:Math.cos(c.th)*p.v,vz:Math.sin(c.th)*p.v,w:dir*Math.min(1.6+(over-1)*14,5.5),
    y:0,vy:0,roll:0,vr:0,pitch:0,t:0,rest:0,i:Math.floor(p.x),grass:false,speed:p.v,hits:0};
  p.crashes++;p.slipping=false;p.slip=0;p.g=0;
  if(isMe){flash('Perte de contrôle !');R.msgT=1.6;R.slowT=.9;buzz([40,30,40])}
}
function crashStep(p,dt,isMe){
  const c=p.crash,W=SPECS[p.car.id].width;c.t+=dt;
  let sp=Math.hypot(c.vx,c.vz);
  const n=nearest(c.x,c.z,c.i);c.i=n.i;c.grass=Math.abs(n.lat)>4.9;
  // frottement : la voiture glisse de travers, plus longtemps sur l'herbe
  const side=Math.abs(Math.sin(Math.atan2(c.vz,c.vx)-c.yaw)),mu=(c.grass?3.6:5.2)+side*2.4;
  if(c.y<.05&&sp>0){const ns=Math.max(0,sp-mu*dt);c.vx*=ns/sp;c.vz*=ns/sp;sp=ns}
  c.x+=c.vx*dt;c.z+=c.vz*dt;c.yaw+=c.w*dt;c.w*=1-Math.min((c.y<.05?1.1:.2)*dt,1);
  // rail de sécurité
  const lim=7.25-W/2,nx=-Math.sin(n.th),nz=Math.cos(n.th),sg=Math.sign(n.lat);
  if(Math.abs(n.lat)>lim){
    const vn=(c.vx*nx+c.vz*nz)*sg;
    if(vn>.4){
      const tx=c.vx-vn*sg*nx,tz=c.vz-vn*sg*nz;
      c.vx=tx*.55-vn*sg*nx*.28;c.vz=tz*.55-vn*sg*nz*.28;
      c.w+=(Math.random()<.5?-1:1)*Math.min(vn*.35,5);
      if(vn>7){c.vy=Math.min(2+vn*.22,7.5);c.vr=sg*Math.min(vn*.5,14)}
      c.hits++;sndImpact(vn,isMe);
      const key=isMe?'me':'op';damage(p,key,vn*1.4,nx*sg,nz*sg,false);
      spawnDebris(c.x+nx*sg*W/2,.5,c.z+nz*sg*W/2,-nx*sg*.5+c.vx*.05,-nz*sg*.5+c.vz*.05,isMe?'#1c69d4':'#c9cfd6',Math.min(4+Math.round(vn*.8),18));
      if(isMe&&p.dmg>=100){flash('Véhicule détruit');R.msgT=2.5}
      if(isMe){R.shake=Math.min(1.2,.3+vn/18);buzz([90]);flash(vn>14?'Gros choc !':'Choc contre le rail !');R.msgT=1.4}
      spawnSparks(c.x+nx*sg*W/2,.5,c.z+nz*sg*W/2,Math.cos(n.th),Math.sin(n.th),Math.min(14+vn*3,60));
    }
    const back=Math.abs(n.lat)-lim;c.x-=nx*sg*back;c.z-=nz*sg*back;if(sp>2&&isMe)c.scrapeT=.12;
    if(sp>3&&Math.random()<.5)spawnSparks(c.x+nx*sg*W/2,.4,c.z+nz*sg*W/2,c.vx/sp,c.vz/sp,2);
  }
  // sauts et tonneaux
  c.vy-=9.81*dt;c.y+=c.vy*dt;c.roll+=c.vr*dt;c.pitch=Math.sin(c.t*7)*Math.min(.05,sp*.004)*(c.grass?1:.4);
  if(c.y<=0){c.y=0;
    if(c.vy<-2.2){const ups=Math.cos(c.roll)<-.2;if(ups||c.vy<-4.5){sndImpact(ups?16:7,isMe);damage(p,isMe?'me':'op',ups?18:6,0,0,ups)}c.vy=-c.vy*.3;c.vr*=.6;if(isMe)R.shake=Math.max(R.shake||0,.5)}else c.vy=0;
    const tgt=Math.round(c.roll/(Math.PI*2))*Math.PI*2;c.roll+=(tgt-c.roll)*Math.min(dt*7,1);if(Math.abs(c.vr)<3)c.vr*=1-Math.min(dt*6,1);
  }
  c.speed=sp;
  // remise en piste
  if(sp<.35&&c.y===0&&c.t>.8){c.rest+=dt;
    if(c.rest>.9&&!c.fade){c.fade=true;if(isMe){$('fade').classList.add('on');hint('La dépanneuse te remet en piste…')}}
    if(c.rest>1.5&&p.dmg>=100){if(isMe&&!R.dnf){R.dnf=true;R.end=R.t+.4;hint('Véhicule détruit : abandon.')}return}
    if(c.rest>1.5){p.x=Math.max(p.x,n.i+SPECS[p.car.id].len/2);p.v=0;p.crash=null;p.slipDir=0;
      if(isMe){$('fade').classList.remove('on');flash('Repars !');hint('Accélère ! Freine quand le panneau passe au rouge.')}}
  }
}
function physS(p,dt,gasOn,brakeOn,isMe){
  if(p.crash){crashStep(p,dt,isMe);return}
  if(p.shiftT>0)p.shiftT-=dt;
  autoBox(p,gasOn);
  const k=at(p.x).k,aMax=gripA(p),aLat=p.v*p.v*Math.abs(k),room=Math.sqrt(Math.max(0,aMax*aMax-aLat*aLat));
  p.brakeT=brakeOn?(p.brakeT||0)+dt:0;
  let a;
  if(p.fin!=null)a=-6.5;
  else if(brakeOn)a=-Math.max(Math.min(brakeMax(p)*(.4+.6*Math.min(p.brakeT/.45,1)),room),1.5);
  else if(p.shiftT>0)a=-.4;
  else if(gasOn)a=Math.min(torque(p),room);
  else a=-1.4;
  a-=.00035*p.v*p.v;
  p.pitchA=(p.pitchA||0)+((brakeOn&&p.v>2?-.035:gasOn&&p.v<25?.02:0)-(p.pitchA||0))*Math.min(dt*6,1);
  p.v=Math.max(0,p.v+a*dt);p.x+=p.v*dt;
  // vitesse de passage : jusqu'à +5 % ça glisse mais ça passe, au-delà c'est la sortie
  const over=k?p.v/safeV(p.car.grip,1/Math.abs(k)):0;
  if(over>TOL&&p.fin==null){startCrash(p,isMe,over);return}
  if(over>1){p.slipDir=Math.sign(k);p.slip+=((over-1)/(TOL-1)*1.1-p.slip)*Math.min(dt*4,1);p.v*=1-.03*dt;
    if(isMe&&!p.slipping){flash('À la limite !');buzz(25)}p.slipping=true}
  else{p.slip=Math.max(0,p.slip-dt*1.6);p.slipping=p.slip>.3}
}
/* pilote adverse : vise la vitesse sûre du prochain virage */
function aiCtrl(p){
  if(!R.sprint)return;
  let target=p.vm;const b=brakeMax(p)*.75;
  for(let d=0;d<170;d+=5){const k=at(p.x+d).k;if(k){const vs=safeV(p.car.grip,1/Math.abs(k),p.skill);target=Math.min(target,Math.sqrt(vs*vs+2*b*d))}}
  p.brake=p.v>target+.6;p.gas=!p.brake&&p.v<target+.2;
}
let R=null, raf=0;const GSTEP=.05;
const lights=[...document.querySelectorAll('.tree i')],treeEl=document.querySelector('.tree');
const score=c=>c.acc+c.speed+(isSprint()?c.grip:0);

async function startRace(){
  sndInit();
  const btns=[$('start'),$('again')];
  if(!T){btns.forEach(b=>{b.disabled=true;b.dataset.t=b.textContent;b.textContent='Chargement de la piste 3D…'});
    try{await load3D()}catch(e){btns.forEach(b=>{b.disabled=false;b.textContent='3D indisponible sur cet appareil'});console.error(e);return}
    btns.forEach(b=>{b.disabled=false;b.textContent=b.dataset.t})}
  const ch=CH;CH=null;
  const sprint=ch?ch.mode==='sprint':isSprint();
  if(sprint&&!G.sprint){btns.forEach(b=>{b.dataset.t=b.textContent;b.textContent='Construction de la route…'});await new Promise(r=>setTimeout(r,30))}
  setActive(sprint?'sprint':'drag');
  if(sprint)btns.forEach(b=>{if(b.dataset.t)b.textContent=b.dataset.t});
  const me=mk(ch?ch.car:byId(S.sel));
  let pool=CARS.filter(c=>c.id!==me.car.id&&Math.abs(score(c)-score(me.car))<=(sprint?30:24));if(pool.length<3)pool=CARS.filter(c=>c.id!==me.car.id).sort((a,b)=>Math.abs(score(a)-score(me.car))-Math.abs(score(b)-score(me.car))).slice(0,6);
  const op=mk(pool[Math.floor(Math.random()*pool.length)]);
  me.lane=sprint?2.1:2.2;op.lane=sprint?-2.1:-2.2;op.react=.17+Math.random()*.2;op.target=.86+Math.random()*.11;op.skill=.9+Math.random()*.08;op.gas=true;
  const gkey=(sprint?'s:':'d:')+me.car.id;
  window.gameStart(ch?'daily':sprint?'sprint':'drag');
  R={gkey,ghost:S.ghost[gkey]||null,rec:[0],challenge:ch,me,op,sprint,t:0,phase:'stage',green:2+Math.random()*1.1,msg:'',msgT:0,end:null,goal:sprint?END:DIST};
  $('raceTitle').textContent=ch?'Défi du jour':sprint?'Sprint':'Drag race';
  $('meName').textContent=full(me.car);$('meImg').src=me.car.photo;
  $('opName').textContent=full(op.car);$('opImg').src=op.car.photo;
  lights.forEach(l=>l.className='');
  $('lpName').textContent='Frein';$('lp').hidden=!sprint;$('shifter').hidden=sprint;document.querySelector('.dash').hidden=!sprint;$('dhud').hidden=sprint;document.querySelector('.stage').classList.toggle('drag',!sprint);$('kGear').textContent='N';
  $('lp').setAttribute('aria-label',sprint?'Frein : maintenir':'Embrayage : passer la vitesse');
  $('gearLbl').textContent=sprint?'Boîte auto':'Rapport';
  $('arcZone').style.display=sprint?'none':'';
  $('ghostTag').hidden=true;
  $('hud').hidden=!sprint;$('dmgRow').hidden=!sprint;$('fade').classList.remove('on');
  gas=false;brake=false;setPedals();hint('Attends le vert, puis appuie sur l\'accélérateur.');
  show('race');resize3D();placeRace();sndStart();
  let last=performance.now();
  cancelAnimationFrame(raf);
  let acc=0,fr=0,ft=0;
  const STEP=1/120;
  const loop=now=>{
    const rdt=Math.min((now-last)/1000,.1);last=now;
    let dt=rdt;if(R.slowT>0){R.slowT-=rdt;dt=rdt*.33}
    acc+=dt;let n=0;while(acc>=STEP&&n<24){tick(STEP);acc-=STEP;n++;if(R.phase==='done')break}
    render3D(dt);hud();sndUpdate(dt);
    // résolution adaptative : si le téléphone peine, on baisse un peu la finesse
    fr++;ft+=rdt;if(fr>=45){const fps=fr/ft;fr=0;ft=0;const pr=G.r.getPixelRatio();
      if(fps<48&&pr>.85){G.r.setPixelRatio(Math.max(.85,pr-.2));resize3D()}
      else if(fps>58&&pr<Math.min(devicePixelRatio||1,1.5)-.01&&!G.lowered){G.r.setPixelRatio(Math.min(pr+.1,1.5));resize3D()}
      if(fps<40)G.lowered=true}
    if(R.phase!=='done')raf=requestAnimationFrame(loop);
  };
  raf=requestAnimationFrame(loop);
}
function flash(t){if(R){R.msg=t;R.msgT=1}}
function tick(dt){
  const {me,op}=R;R.t+=dt;
  if(R.phase==='stage'){
    [.5,1,1.5].forEach((s,i)=>{if(R.t>=s&&lights[i].className!=='on'){lights[i].className='on';sndLight(false)}});
    if(R.t>=R.green){sndLight(true);R.phase='run';R.t0=R.t;lights.forEach(l=>l.className='g');hint('Vert ! Accélère !')}
    return;
  }
  if(R.phase!=='run')return;
  const el=R.t-R.t0;
  if(!op.started&&el>=op.react)op.started=true;
  if(!R.sprint&&op.started&&op.shiftT<=0&&op.g<4&&rpmOf(op)>=op.target){op.shiftT=qual(rpmOf(op),true)[1];op.g++;op.flame=.14;op.target=.86+Math.random()*.11}
  if(R.sprint){aiCtrl(op);if(me.started)physS(me,dt,gas,brake,true);if(op.started)physS(op,dt,op.gas,op.brake,false)}
  else{if(me.started)phys(me,dt);if(op.started)phys(op,dt)}
  if(me.fin==null){R.recT=(R.recT||0)+dt;while(R.recT>=GSTEP){R.recT-=GSTEP;R.rec.push(Math.round(me.x*10)/10)}}
  for(const p of [me,op])if(p.fin==null&&p.x>=R.goal){p.fin=el}
  if(R.msgT>0)R.msgT-=dt;
  if(me.fin!=null&&R.end==null)R.end=R.t+(op.fin!=null?1.4:2.4);
  if(op.fin!=null&&me.fin==null&&R.end==null&&el>op.fin+(R.sprint?20:8))R.end=R.t;
  if(!me.started&&el>6)R.end=R.t;
  if(R.end!=null&&R.t>=R.end){R.phase='done';finish(false)}
}

/* ================= Pédalier ================= */
let gas=false,brake=false;
const hint=t=>{$('hint').textContent=t};
function setPedals(){
  $('gas').classList.toggle('on',gas);
  if(R&&!R.sprint){const me=R.me;$('shifter').classList.toggle('off',!(R.phase==='run'&&me.started&&me.fin==null&&me.g<4))}
  if(R&&R.sprint){$('lp').classList.toggle('on',brake);$('lp').classList.remove('off');return}
  const me=R&&R.me,can=me&&R.phase==='run'&&me.started&&me.fin==null&&me.g<4;
  $('lp').classList.toggle('off',!can);
}
const buzz=ms=>{try{navigator.vibrate&&navigator.vibrate(ms)}catch(e){}};
let AC=null;
function audioOn(){try{if(!AC)AC=new (window.AudioContext||window.webkitAudioContext)();if(AC.state==='suspended')AC.resume()}catch(e){}}
function beep(f,d=.12,v=.12,at=0){if(!AC)return;try{const t=AC.currentTime+at,o=AC.createOscillator(),g=AC.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+.01);g.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(g).connect(SND.master||AC.destination);o.start(t);o.stop(t+d+.02)}catch(e){}}

/* ================= Son (synthétisé, aucun fichier) =================
   Moteur : on calcule les explosions de chaque cylindre et les résonances de l'échappement,
   à trois régimes de référence, puis on fond ces boucles entre elles selon le régime réel. */
const SND={on:S.sound!==false};
const ENG={
  '2cv':{cyl:2,idle:900,max:5200,refs:[1100,2600,5000],res:[[210,.012,1],[690,.004,.5],[1500,.0018,.22]],noise:.35,body:.9,vol:.95,jit:.06},
  rav4:{cyl:4,idle:800,max:6600,refs:[1000,3000,6000],res:[[150,.016,1],[480,.006,.45],[1150,.0025,.18]],noise:.18,body:1,vol:.9,jit:.025},
  royale:{cyl:8,idle:550,max:3400,refs:[650,1600,3200],res:[[95,.022,1],[300,.008,.5],[720,.003,.2]],noise:.12,body:1.1,vol:1,jit:.02}
};
const LOOPS={};
function engineBuffer(e,ref){
  const sr=AC.sampleRate,cycle=120/ref,cycles=Math.max(6,Math.round(.6/cycle)),n=Math.round(cycle*cycles*sr),buf=AC.createBuffer(1,n,sr),d=buf.getChannelData(0);
  const step=cycle/e.cyl;let seed=7;const rr=()=>(seed=(seed*16807)%2147483647)/2147483647;
  for(let c=0;c<cycles*e.cyl;c++){
    const t0=Math.round((c*step+(rr()-.5)*e.jit*step)*sr),amp=.85+rr()*.3;
    const ph=e.res.map(()=>rr()*6.28);
    const L=Math.min(n,Math.round(.12*sr));
    for(let i=0;i<L;i++){const t=i/sr;let v=0;
      e.res.forEach(([f,dec,a],k)=>{v+=a*Math.exp(-t/dec)*Math.sin(6.2832*f*t+ph[k])});
      v+=e.noise*Math.exp(-t/.003)*(rr()*2-1);
      d[(t0+i+n)%n]+=v*amp*e.body}
  }
  // léger lissage et normalisation
  let pk=0;for(let i=0;i<n;i++)pk=Math.max(pk,Math.abs(d[i]));for(let i=0;i<n;i++)d[i]=d[i]/pk*.85;
  return buf;
}
function sndInit(){
  audioOn();if(!AC||SND.master)return;
  const m=SND.master=AC.createGain();m.gain.value=SND.on?.9:0;
  const comp=AC.createDynamicsCompressor();comp.threshold.value=-12;comp.ratio.value=3;m.connect(comp).connect(AC.destination);
  const len=AC.sampleRate*2,buf=AC.createBuffer(1,len,AC.sampleRate),d=buf.getChannelData(0);for(let i=0;i<len;i++)d[i]=Math.random()*2-1;SND.noise=buf;
}
function setMute(on){SND.on=on;S.sound=on;save();if(SND.master)SND.master.gain.setTargetAtTime(on?.9:0,AC.currentTime,.05);$('mute').setAttribute('aria-pressed',String(!on));$('mute').classList.toggle('off',!on)}
function mkEngine(id,level){
  if(!SND.master)return null;const e=ENG[id]||ENG.rav4;
  if(!LOOPS[id])LOOPS[id]=e.refs.map(r=>engineBuffer(e,r));
  const mix=AC.createGain(),lp=AC.createBiquadFilter();lp.type='lowpass';lp.Q.value=.7;lp.frequency.value=900;
  const sh=AC.createWaveShaper(),cv=new Float32Array(1024);for(let i=0;i<1024;i++){const x=i/512-1;cv[i]=Math.tanh(x*1.6)/Math.tanh(1.6)}sh.curve=cv;
  const out=AC.createGain();out.gain.value=0;
  const src=LOOPS[id].map((b,i)=>{const s=AC.createBufferSource();s.buffer=b;s.loop=true;const gn=AC.createGain();gn.gain.value=0;s.connect(gn).connect(mix);s.start(AC.currentTime,Math.random()*b.duration);return {s,gn,ref:e.refs[i]}});
  mix.connect(lp).connect(sh).connect(out).connect(SND.master);
  return {e,src,lp,out,level,stop(){try{out.gain.setTargetAtTime(0,AC.currentTime,.12);src.forEach(x=>x.s.stop(AC.currentTime+.7))}catch(_){}}};
}
/* crissement de pneu : sons tonals instables, pas un souffle */
function mkSqueal(){
  const o1=AC.createOscillator(),o2=AC.createOscillator(),g=AC.createGain(),bp=AC.createBiquadFilter();
  o1.type='triangle';o2.type='triangle';o1.frequency.value=1180;o2.frequency.value=1710;bp.type='bandpass';bp.frequency.value=1400;bp.Q.value=1.2;g.gain.value=0;
  o1.connect(bp);o2.connect(bp);bp.connect(g).connect(SND.master);o1.start();o2.start();
  return {g,o1,o2,stop(){try{g.gain.setTargetAtTime(0,AC.currentTime,.05);o1.stop(AC.currentTime+.4);o2.stop(AC.currentTime+.4)}catch(_){}}};
}
function mkNoise(type,f,q){
  const s=AC.createBufferSource();s.buffer=SND.noise;s.loop=true;const fl=AC.createBiquadFilter();fl.type=type;fl.frequency.value=f;fl.Q.value=q;const g=AC.createGain();g.gain.value=0;
  s.connect(fl).connect(g).connect(SND.master);s.start();return {g,fl,stop(){try{g.gain.setTargetAtTime(0,AC.currentTime,.08);s.stop(AC.currentTime+.5)}catch(_){}}};
}
function sndStart(){
  sndInit();if(!SND.master)return;
  sndStop(true);if(AC.state==='suspended')AC.resume();
  // son moteur synthétique désactivé : pas assez crédible. En attente de vrais enregistrements.
  SND.me=null;SND.op=null;
  SND.sq=mkSqueal();SND.grass=mkNoise('lowpass',180,.7);SND.scrape=mkNoise('bandpass',2800,6);SND.wind=mkNoise('lowpass',380,.5);
  SND.live=true;clearTimeout(SND.susp);
}
function sndStop(now){
  for(const k of ['me','op','sq','grass','scrape','wind'])if(SND[k]){SND[k].stop();SND[k]=null}
  SND.live=false;clearTimeout(SND.susp);
  // on met l'audio en veille une fois la course finie : plus aucun bruit de fond
  if(AC&&!now)SND.susp=setTimeout(()=>{if(!SND.live)AC.suspend()},1500);
}
const lv=(node,v,tc=.04)=>{if(node)(node.g||node).gain.setTargetAtTime(v,AC.currentTime,tc)};
function engineSet(en,p,throttle,att){
  if(!en)return;const e=en.e,t=AC.currentTime;
  let r=p.started&&!p.crash?(p.shiftT>0?Math.max(.3,rpmOf(p)*.72):rpmOf(p)):0;
  if(p.fin!=null)r=Math.min(r,.5);
  let rpm=e.idle+(e.max-e.idle)*Math.min(r,1);
  if(r>.99)rpm-=Math.abs(Math.sin(t*28))*e.max*.06; // rupteur qui coupe
  // fondu entre les trois boucles selon le régime (échelle logarithmique)
  const lr=Math.log(rpm),refs=e.refs.map(Math.log);
  en.src.forEach((x,i)=>{
    let w;if(lr<=refs[0])w=i===0?1:0;else if(lr>=refs[2])w=i===2?1:0;
    else{const j=lr<refs[1]?0:1,f=(lr-refs[j])/(refs[j+1]-refs[j]);w=i===j?1-f:i===j+1?f:0}
    x.gn.gain.setTargetAtTime(w,t,.04);x.s.playbackRate.setTargetAtTime(rpm/x.ref,t,.03);
  });
  const on=throttle&&p.shiftT<=0&&!p.crash&&p.fin==null&&p.started;
  en.lp.frequency.setTargetAtTime(on?1600+r*4200:700+r*900,t,.05);
  en.out.gain.setTargetAtTime(e.vol*att*en.level*(on?.62:.3)*(p.shiftT>0?.45:1),t,.03);
}
function sndUpdate(dt){
  if(!SND.master||!R||!SND.live)return;
  const {me,op}=R,el=R.t0?R.t-R.t0:0,cr=me.crash,t=AC.currentTime;
  engineSet(SND.me,me,gas,1);
  const gap=Math.abs(op.x-me.x);engineSet(SND.op,op,R.sprint?op.gas:true,1/(1+gap/10));
  const v=cr?cr.speed:me.v;
  lv(SND.wind,v>20?Math.min(.08,((v-20)/45)**2*.08):0,.2);
  let sq=0;if(!R.sprint&&me.started&&el<.9&&me.v<12&&gas)sq=.1;
  if(me.slipping)sq=Math.max(sq,.05+Math.min(me.slip,1.2)*.07);
  if(cr&&cr.speed>2&&!cr.grass&&cr.y<.05)sq=Math.max(sq,Math.min(.2,cr.speed/60));
  lv(SND.sq,sq,.05);
  if(sq>0){SND.sq.o1.frequency.setTargetAtTime(1080+Math.random()*220,t,.03);SND.sq.o2.frequency.setTargetAtTime(1620+Math.random()*260,t,.03)}
  lv(SND.grass,cr&&cr.grass&&cr.speed>.8?Math.min(.45,cr.speed/16):0,.06);
  lv(SND.scrape,cr&&cr.scrapeT>0?.18:0,.02);if(cr&&cr.scrapeT>0)cr.scrapeT-=dt;
}
function oneShot(type,f,q,dur,vol,f2){
  if(!SND.master)return;const t=AC.currentTime,s=AC.createBufferSource();s.buffer=SND.noise;s.playbackRate.value=.8+Math.random()*.4;
  const fl=AC.createBiquadFilter();fl.type=type;fl.frequency.setValueAtTime(f,t);if(f2)fl.frequency.exponentialRampToValueAtTime(f2,t+dur);fl.Q.value=q;
  const gn=AC.createGain();gn.gain.setValueAtTime(vol,t);gn.gain.exponentialRampToValueAtTime(.001,t+dur);
  s.connect(fl).connect(gn).connect(SND.master);s.start(t,Math.random());s.stop(t+dur+.05);
}
function tone(type,f,dur,vol,f2,at=0){
  if(!SND.master)return;const t=AC.currentTime+at,o=AC.createOscillator(),gn=AC.createGain();o.type=type;o.frequency.setValueAtTime(f,t);if(f2)o.frequency.exponentialRampToValueAtTime(f2,t+dur);
  gn.gain.setValueAtTime(0,t);gn.gain.linearRampToValueAtTime(vol,t+.008);gn.gain.exponentialRampToValueAtTime(.001,t+dur);o.connect(gn).connect(SND.master);o.start(t);o.stop(t+dur+.05);
}
const sndShift=()=>{oneShot('bandpass',3000,3,.04,.12);tone('sine',120,.06,.15,70)};
const sndPop=()=>{oneShot('highpass',700,.7,.05,.5);tone('sine',75,.09,.35,45)};
function sndImpact(s,mine){
  const k=mine?1:.4;
  tone('sine',85,.4,Math.min(.8,.25+s*.035)*k,30);oneShot('lowpass',420,.8,.3,Math.min(.9,.3+s*.04)*k,80);
  oneShot('bandpass',1600+Math.random()*900,1.5,.18+Math.min(s,20)*.012,Math.min(.55,.12+s*.025)*k);
  if(s>12&&mine)for(let i=0;i<6;i++)tone('sine',3200+Math.random()*3500,.06+Math.random()*.1,.04,null,.03+Math.random()*.22);
}
const sndLight=green=>{tone('sine',green?1320:880,green?.4:.14,.1)};
const sndFoul=()=>{tone('square',150,.6,.12);tone('square',157,.6,.1)};
document.addEventListener('visibilitychange',()=>{if(!AC)return;if(document.hidden)AC.suspend();else if(R&&R.phase!=='done')AC.resume()});
function gasDown(){
  audioOn();
  if(!R||$('race').hidden||gas)return;
  gas=true;setPedals();
  const {me}=R;
  if(R.phase==='stage'){R.phase='done';sndFoul();setTimeout(()=>sndStop(),900);lights.forEach(l=>l.className='x');render3D(0);buzz(200);setTimeout(()=>finish(true),700);return}
  if(R.phase!=='run')return;
  me.gasOff=false;
  if(!me.started){me.started=true;me.react=R.t-R.t0;flash(me.react<.2?'Départ parfait':me.react<.35?'Bon départ':'Départ lent');
    hint(R.sprint?'Freine quand le panneau passe au rouge, puis réaccélère dans le virage.':'Garde l\'accélérateur enfoncé. Tire le levier (+) quand les voyants passent au bleu.');setPedals()}
}
function gasUp(){
  if(!gas)return;gas=false;setPedals();
  if(R&&!R.sprint&&R.me.started&&R.me.fin==null){R.me.gasOff=true;hint('Remets les gaz !')}
}
function leftDown(){
  audioOn();
  if(!R||$('race').hidden)return;
  if(R.sprint){brake=true;setPedals();return}
  if(R.phase!=='run')return;
  const {me}=R;
  knob('up');
  if(!me.started||me.fin!=null||me.g>=4||me.shiftT>0)return;
  const q=qual(rpmOf(me),true);if(q[0]==='Parfait')me.perfect++;beep(q[0]==='Parfait'?660:420,.05,.08);
  me.g++;me.shiftT=q[1];me.flame=.14;sndShift();sndPop();flash(q[0]);buzz(q[0]==='Parfait'?20:50);
  if(me.g>=4)hint('5e rapport : pied au plancher jusqu\'à la ligne.');
  setPedals();
}
function leftUp(){if(brake){brake=false;setPedals()}}
function knob(dir){const k=$('knob');k.classList.remove('up','dn');void k.offsetWidth;k.classList.add(dir);clearTimeout(k._t);k._t=setTimeout(()=>k.classList.remove(dir),150)}
function downShift(){if(!R||R.sprint||R.phase!=='run')return;knob('dn');const {me}=R;if(me.started&&me.g>0&&me.fin==null&&me.shiftT<=0){me.g--;me.shiftT=.12}}
{ // tirer le levier vers soi (ou toucher) = rapport supérieur, le pousser = rapport inférieur
  const el=$('shifter');let y0=null,done=false;
  el.addEventListener('pointerdown',e=>{e.preventDefault();audioOn();try{el.setPointerCapture(e.pointerId)}catch(_){}y0=e.clientY;done=false});
  el.addEventListener('pointermove',e=>{if(y0==null||done)return;const dy=e.clientY-y0;if(dy>10){done=true;leftDown()}else if(dy<-14){done=true;downShift()}});
  const end=()=>{if(y0!=null&&!done)leftDown();y0=null};
  el.addEventListener('pointerup',end);el.addEventListener('pointercancel',()=>{y0=null});
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
for(const [id,down,up] of [['gas',gasDown,gasUp],['lp',leftDown,leftUp]]){
  const el=$(id);
  el.addEventListener('pointerdown',e=>{e.preventDefault();try{el.setPointerCapture(e.pointerId)}catch(_){}down()});
  el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);el.addEventListener('lostpointercapture',up);
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
document.addEventListener('keydown',e=>{
  if($('race').hidden||e.repeat)return;
  if(['ArrowUp','KeyW','Space'].includes(e.code)){e.preventDefault();gasDown()}
  if(['ArrowRight','ArrowDown','KeyS','KeyD','Enter','ShiftLeft','ShiftRight'].includes(e.code)){e.preventDefault();leftDown()}
  if(['ArrowLeft','KeyA'].includes(e.code)&&R&&!R.sprint){e.preventDefault();downShift()}
});
document.addEventListener('keyup',e=>{
  if(['ArrowUp','KeyW','Space'].includes(e.code))gasUp();
  if(['ArrowRight','ArrowDown','KeyS','KeyD','Enter','ShiftLeft','ShiftRight'].includes(e.code))leftUp();
});

/* ================= Tableau de bord ================= */
const A0=-225,A1=45,ang=r=>A0+(A1-A0)*r;
function arc(r0,r1,rad=78){const p=a=>{const t=(a-90)*Math.PI/180;return [100+rad*Math.cos(t),100+rad*Math.sin(t)]};const a=ang(r0)+90,b=ang(r1)+90,[x0,y0]=p(a),[x1,y1]=p(b);return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${rad} ${rad} 0 ${b-a>180?1:0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`}
$('arcBase').setAttribute('d',arc(0,1));$('arcZone').setAttribute('d',arc(.88,.98));$('arcRed').setAttribute('d',arc(.98,1));
$('ticks').innerHTML=Array.from({length:9},(_,i)=>{const r=i/8,t=(ang(r))*Math.PI/180,c=Math.cos(t),s=Math.sin(t);return `<line class="tick" x1="${100+66*c}" y1="${100+66*s}" x2="${100+58*c}" y2="${100+58*s}"/><text class="lbl" x="${100+46*c}" y="${100+46*s+4}">${i}</text>`}).join('');
const RIGHT='M9 26V14a5 5 0 0 1 5-5h8M17 4l5 5-5 5',LEFT='M21 26V14a5 5 0 0 0-5-5H8M13 4L8 9l5 5';
function cornerInfo(){
  const {me}=R;let first=null,urgent=null;
  for(const sg of TR.segs){if(!sg.R||sg.s0+sg.L<me.x)continue;
    const d=sg.s0-me.x;if(d>170)break;
    const vsm=safeV(me.car.grip,sg.R),vs=Math.floor(vsm*3.6/5)*5;
    const need=(me.v*me.v-vsm*vsm)/(2*brakeMax(me)*.72);
    const c={d,vs,vk:vsm*3.6,dir:sg.d,inside:d<=0,brakeNow:d>0&&me.v>vsm*.99&&need>=d-12-me.v*.25,ok:me.v<=vsm*TOL};
    if(!first)first=c;if(c.brakeNow&&!urgent)urgent=c;
  }
  return urgent||first;
}
const LEDS=[...document.querySelectorAll('#leds i')];
function hud(){
  const {me,op}=R;
  if(!R.sprint){
    const r=me.started?(me.shiftT>0?.4:rpmOf(me)):(R.phase==='run'?.2:.12),n=Math.max(0,Math.min(10,Math.round((r-.5)/(.88-.5)*10)));
    const mode=r>=.995?'lim':r>=.88?'shift':'';
    if(mode!==R.ledMode||n!==R.ledN){R.ledMode=mode;R.ledN=n;$('leds').className=mode;LEDS.forEach((l,i)=>l.classList.toggle('on',i<n||!!mode))}
    const gtxt=me.started?String(me.g+1):'N';$('dGear').textContent=gtxt;$('kGear').textContent=gtxt;
    $('dKmh').textContent=Math.round(me.v*3.6);$('dRest').textContent=Math.max(0,Math.ceil(DIST-me.x))+' m';
  }
  $('gear').textContent=me.started?me.g+1:'N';
  const kmh=Math.round((me.crash?me.crash.speed:me.v)*3.6);$('kmh').textContent=kmh;
  let r=me.started?(me.shiftT>0?.55:rpmOf(me)):.12;
  if((me.gasOff||(R.sprint&&!gas))&&me.shiftT<=0)r=Math.max(r-.05,.12);
  r=Math.max(r,.1125)+(r>.97?(Math.random()-.5)*.012:0);
  $('needle').setAttribute('transform',`rotate(${ang(Math.min(r,1))+90} 100 100)`);
  $('slight').setAttribute('fill',r>=.98?'#ff5e7e':(!R.sprint&&r>=.88)?'#7fb2f5':'#1f2730');
  if(R.sprint){const d=Math.round(me.dmg||0);if(d!==R.lastD){R.lastD=d;$('dmgV').textContent=(100-d)+' %';$('dmgB').style.width=(100-d)+'%';
    const col=d<25?'#35d07f':d<60?'#ffb020':'#ff4d5e';$('dmgB').style.background=col;$('carIco').style.fill=col}}
  $('pMe').style.width=Math.min(me.x/R.goal,1)*100+'%';$('pOp').style.width=Math.min(op.x/R.goal,1)*100+'%';
  $('msg').textContent=R.msgT>0?R.msg:'';
  treeEl.style.opacity=R.phase==='run'&&R.t-R.t0>2.5?0:1;
  if(R.sprint){
    const live=me.fin==null&&R.phase==='run'&&!me.crash,c=live?cornerInfo():null;
    $('hSpd').textContent=kmh;
    let st='';
    if(c&&(c.inside||c.d<160)){
      $('curve').hidden=c.inside;$('limit').hidden=false;$('limNum').textContent=c.vs;
      $('cArrow').setAttribute('d',c.dir>0?'M15 28v-6a4 4 0 0 1 4-4h5M21.5 15l3 3-3 3':'M25 28v-6a4 4 0 0 0-4-4h-5M18.5 15l-3 3 3 3');
      $('cDist').textContent=`${Math.max(0,Math.round(c.d/10)*10)} m`;
      if(kmh>c.vs&&(c.inside||c.d<90||c.brakeNow))st=kmh>c.vk*TOL?'over':'warn';
    }else{$('curve').hidden=true;$('limit').hidden=true}
    $('hspd').className='spd '+st;$('limit').classList.toggle('over',st==='over'||(c&&c.brakeNow));
    $('kmh').className=st;
    const fcw=!!(c&&c.brakeNow);$('fcw').hidden=!fcw;
    if(fcw&&!R.cued){R.cued=true;beep(1250,.09,.14);beep(1250,.09,.14,.13);buzz(30)}if(!fcw)R.cued=false;
    if(st&&c&&c.inside){R.bt=(R.bt||0)-1/60;if(R.bt<=0){beep(st==='over'?990:740,.1,.1);R.bt=st==='over'?.3:.55}}else R.bt=0;
  }
  setPedals();
}
const ICON={win:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 lose:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
 tie:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9h12M6 15h12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>'};
let RES={};
/* écran de résultat commun à tous les jeux */
function showResult(o){
  RES=o;
  $('rGame').textContent=o.game;
  $('rBadge').className='rbadge '+o.tone;$('rBadge').innerHTML=ICON[o.tone];
  $('rTitle').textContent=o.title;$('rTitle').className=o.tone;
  $('rWhy').textContent=o.why||'';
  const rr=(o.rows||[]).slice();rr.push(['Pièces gagnées',o.coins>0?'Comptage…':'0',o.coins>0?1:0]);
  $('rRows').innerHTML=rr.map((r,i)=>`<div${r[2]?' class="hi"':''}><span>${r[0]}</span><b${i===rr.length-1?' id="rCoins"':''}>${r[1]}</b></div>`).join('');
  // Le serveur compte les pièces : il refuse une partie trop courte ou au-delà des plafonds.
  credit(o.coins,o.score).then(a=>{const el=$('rCoins');if(!el)return;
    const why={'too-fast':' (partie trop courte)','daily-cap':' (plafond du jour atteint)',capped:' (plafond du jeu)',offline:' (serveur injoignable)',counted:' (déjà comptée)'}[a.reason]||'';
    el.textContent=(a.granted>0?'+'+a.granted:'0')+(o.coins>a.granted?why:'');renderHome()});
  if(!o.reward)$('reward').hidden=true;
  $('again').textContent=o.againLabel||'Rejouer';$('back').textContent=o.backLabel||'Accueil';
  show('result');
}
window.showResult=showResult;
function finish(fault){
  cancelAnimationFrame(raf);
  const {me,op}=R;
  const win=!fault&&!R.dnf&&me.fin!=null&&(op.fin==null||me.fin<op.fin);
  const where=R.sprint?'sur le sprint':'sur 402 mètres';
  const dnf=R.dnf;
  const rTitle=fault?'Faux départ':dnf?'Abandon':win?'Victoire':'Pas cette fois';
  const rWhy=fault?'Tu es parti avant le vert. C\'est éliminatoire.'
    :dnf?'Ta voiture est trop endommagée pour continuer.'
    :win?`Tu bats la ${full(op.car)} ${where}.`
    :me.fin==null?'Tu n\'as pas franchi la ligne.':`La ${full(op.car)} passe la ligne ${(me.fin-op.fin).toFixed(2)} s avant toi.`;
  const rows=[];
  if(!fault){
    rows.push(['Ton temps',me.fin!=null?me.fin.toFixed(2)+' s':'—']);
    rows.push(['Temps du rival',op.fin!=null?op.fin.toFixed(2)+' s':'—']);
    rows.push(['Réaction',me.react!=null?me.react.toFixed(3)+' s':'—']);
    rows.push(R.sprint?['Sorties de route',String(me.crashes)]:['Passages parfaits',me.perfect+' sur 4']);
    if(R.sprint)rows.push(['État du véhicule',(100-Math.round(me.dmg||0))+' %']);
    if(R.challenge){const c=R.challenge,ok=!R.dnf&&me.fin!=null&&me.fin<=c.target;rows.push(['Défi du jour ('+c.target.toFixed(2)+' s)',ok?'Réussi':'Raté',ok?1:0]);if(ok){const prev=S.daily[c.date];if(!prev||me.fin<prev)S.daily[c.date]=me.fin}}
    const rec=R.sprint?S.bestS:S.best;
    if(me.fin!=null){const b=rec[me.car.id];if(!b||me.fin<b){rec[me.car.id]=me.fin;rows.push(['Nouveau record','Oui · fantôme enregistré',1]);S.ghost[R.gkey]=R.rec.concat([Math.round(me.x*10)/10])}}
  }
  const rw=$('reward');rw.hidden=true;
  gas=false;brake=false;
  setTimeout(()=>sndStop(),win?1200:250);
  save();
  const game=R.challenge?'Défi du jour':R.sprint?'Sprint':'Drag race';
  let coins=fault?0:(me.fin!=null?20:0)+(win?50:0)+(rows.some(r=>r[0]==='Nouveau record')?30:0)+(!R.sprint?me.perfect*5:0)+(rows.some(r=>r[0].startsWith('Défi du jour')&&r[1]==='Réussi')?100:0);
  // Le temps part au classement des amis ; le serveur le refuse s'il est impossible.
  const score=!fault&&!R.dnf&&me.fin!=null?{board:R.sprint?'sprint':'drag',value:+me.fin.toFixed(3),car:me.car.id}:null;
  showResult({game,coins,score,tone:win?'win':'lose',title:rTitle,why:rWhy,rows,reward:!rw.hidden,againLabel:R.challenge?'Retenter le défi':'Revanche',backLabel:'Changer de voiture',
    again:()=>{CH=R&&R.challenge||null;startRace()},back:()=>{renderDeck();show('garage')}});
}
$('start').addEventListener('click',()=>{if(S.mode==='guess'){window.Mini&&window.Mini.guess();return}if(S.mode==='higher'){window.Mini&&window.Mini.higher();return}if(S.mode==='chrono'){window.Mini&&window.Mini.chrono();return}startRace()});
$('again').addEventListener('click',()=>RES.again&&RES.again());
$('back').addEventListener('click',()=>{sndStop();RES.back?RES.back():window.showScreen('garage')});
$('rHome').addEventListener('click',()=>{sndStop();window.showScreen('garage')});
/* quitter une course en cours */
$('raceQuit').addEventListener('click',()=>{if(!R)return;R.phase='done';cancelAnimationFrame(raf);gas=false;brake=false;sndStop();renderDeck();show('garage')});
document.body.dataset.screen='garage';renderDeck();renderHome();addEventListener('load',renderHome);boosterState();
$('mute').addEventListener('click',()=>{sndInit();setMute(!SND.on)});setMute(SND.on);
load3D().catch(()=>{});
