"use strict";
const CLASSES=["エルフ","ロイヤル","ウィッチ","ドラゴン","ナイトメア","ビショップ","ネメシス"];
const KINDS_M=["疑問","癖・ミス","カードの使いどころ","勝ち筋","相手の脅威","大局観"];
const KINDS_V=[...KINDS_M,"配信者との差"];
const KINDS=[...KINDS_V,"その他"];
const FULL_KINDS=["疑問","配信者との差","その他"];
const isFull=k=>FULL_KINDS.includes(k);
/* 大局観: 段階ごとの考え方を p.big に持つ。備考は p.note。試合全体の気づきなので区切りは付けない */
const BIG="大局観";
const BIG_FIELDS=[["m","マリガン"],["early","序盤"],["mid","中盤"],["late","終盤"],["end","エンドゲーム"]];
const bigVals=p=>BIG_FIELDS.map(([k])=>(p.big&&p.big[k])||"");
const bigRows=p=>BIG_FIELDS.map(([k,l])=>[l,(p.big&&p.big[k])||""]).filter(([,v])=>v.trim());
const normKind=k=>k==="悩んだ"?"疑問":(KINDS.includes(k)?k:"その他");
const cardsOf=x=>Array.isArray(x&&x.cards)?x.cards.filter(c=>typeof c==="string"&&c.trim()):[];
const cnt=p=>Math.max(1,Number(p&&p.count)||1);
const isOpen=p=>p.kind==="疑問"&&(p.status||"未解決")!=="解決済み";
const STATUSES=["未解決","解決済み"];
/* 気づきの範囲: general=全般 / matchup=対面特化（そのメモの相手クラス向け）。未設定は全般 */
const scopeOf=p=>p&&p.scope==="matchup"?"matchup":"general";
const scopeText=p=>scopeOf(p)==="matchup"?(p.oppClass?"vs "+p.oppClass+"専用":"対面特化"):"";
const SCOPES=[["general","全般"],["matchup","対面特化"]];
const TURNS=[["m","マリガン"],["early","序盤（～進化前）"],["mid","中盤（黄進化）"],["late","終盤（紫進化）"],["end","エンドゲーム"]];
/* 区切りキー: ""=全体。旧データのターン数(1〜9,10+)は読み込み時に変換する */
function normTurn(t){
  t=String(t==null?"":t).trim();
  if(!t||t==="g"||t==="全体")return "";
  if(TURNS.some(x=>x[0]===t))return t;
  if(t==="マリガン")return "m";
  if(t==="10+")return "end";
  const n=parseInt(t,10);
  return isNaN(n)||n<1?"":(n<=4?"early":n<=6?"mid":n<=9?"late":"end");
}
function normTurns(o){
  const r={};if(!o||typeof o!=="object")return r;
  for(const k in o){const nk=normTurn(k);const t=o[k];if(!nk||!t||typeof t!=="object")continue;
    const c=r[nk]||(r[nk]={flow:"",refl:"",imgs:[]});
    if(t.flow)c.flow=c.flow?c.flow+"\n"+t.flow:t.flow;
    if(t.refl)c.refl=c.refl?c.refl+"\n"+t.refl:t.refl;
    if(Array.isArray(t.imgs))c.imgs.push(...t.imgs);}
  return r;
}
const turnLabel=t=>{const k=normTurn(t);const f=TURNS.find(x=>x[0]===k);return f?f[1]:"";};
const S={base:"",shared:false,db:null,dl:null,assets:null,sample:null,sum:{},sumBusy:false,sumCtl:null,sumErr:"",fs:{set:"",oppClass:"",oppDeck:"",myDeck:"",tag:"",src:""},uid:null,decks:[],matches:[],videos:[],points:[],conf:{},tab:"home",memoType:"match",slow:false,err:"",
  fm:{set:"",oppClass:"",oppDeck:"",tag:"",q:""},fp:{set:"",oppClass:"",oppDeck:"",myDeck:"",kind:"",scope:"",status:"",tag:"",card:"",sort:"",q:""},sets:[],settings:[],cards:[],setSel:0,lastKind:"",pre:{set:"",myDeck:null,oppClass:""}};
const COLS=["decks","matches","videos","points","sets","cards"];
const SUBS=[...COLS,"settings"];

function h(tag,props,...kids){
  const e=document.createElement(tag);let val;
  for(const k in (props||{})){const v=props[k];
    if(v==null||v===false)continue;
    if(k==="class")e.className=v;
    else if(k==="value")val=v;
    else if(k.startsWith("on"))e.addEventListener(k.slice(2),v);
    else e.setAttribute(k,v===true?"":v);
  }
  (function add(list){for(const c of list){if(c==null||c===false)continue;if(Array.isArray(c))add(c);else e.append(c.nodeType?c:String(c));}})(kids);
  if(val!==undefined)e.value=val;
  return e;
}
const $=s=>document.querySelector(s);
const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");};
const tagsOf=x=>Array.isArray(x&&x.tags)?x.tags.filter(t=>typeof t==="string"):[];
const canWrite=()=>!!(S.db&&S.base);
const allConf=()=>SUBS.every(k=>S.conf[k]);
const clone=o=>JSON.parse(JSON.stringify(o));
let toastTimer;
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove("show"),2600);}

/* ---------- データ層 ---------- */
const colRef=name=>S.db.doc(S.base).collection(name);
function errMsg(e){return "保存に失敗しました"+(e&&e.code?"（"+e.code+"）":"");}
function subscribe(){
  SUBS.forEach(name=>{
    colRef(name).onSnapshot(snap=>{
      S[name]=snap.docs.map(d=>Object.assign({},d.data(),{id:d.id}));
      if(name==="points")S.points.forEach(p=>{p.kind=normKind(p.kind);});
      S.conf[name]=!snap.metadata.fromCache;
      refresh();
    },e=>{S.err="データを読み込めません（"+(e&&e.code||"error")+"）。ページを開き直してください。";refresh();});
  });
  setTimeout(()=>{if(!allConf()){S.slow=true;refresh();}},10000);
}
function refresh(){
  if(S.tab==="points"&&document.activeElement&&document.activeElement.id==="kw"){renderPointsList();return;}
  if(S.tab==="memos"&&document.activeElement&&document.activeElement.id==="kw"){renderMemoList();return;}
  renderMain();
}

/* ---------- 共通部品 ---------- */
const classIdx=c=>CLASSES.indexOf(c);
const LEGACY_SET=10;
const setOf=x=>Number(x&&x.set)||LEGACY_SET;
const setLabel=n=>"第"+n+"弾";
function setList(){
  const st=new Set([LEGACY_SET]);
  S.sets.forEach(x=>{const n=Number(x.num);if(n>0)st.add(n);});
  [S.decks,S.matches,S.videos,S.points].forEach(l=>l.forEach(x=>st.add(setOf(x))));
  return [...st].sort((a,b)=>b-a);
}
const setOpts=()=>setList().map(n=>[String(n),setLabel(n)]);
const defaults=()=>S.settings.find(x=>x.id==="defaults")||{};
function defaultSet(){const n=Number(defaults().set);return n>0?n:setList()[0];}
const deckById=id=>S.decks.find(d=>d.id===id);
const deckLabel=id=>{if(!id)return"";const d=deckById(id);return d?d.name:"(削除済み)";};
function classChip(cls,deckId){
  if(!cls&&!deckId)return h("span",{class:"mute"},"未記入");
  return h("span",{class:"cc"},cls?h("i",{class:"dot c"+classIdx(cls)}):null,cls||"",deckId?h("span",{class:"mute"},"／"+deckLabel(deckId)):null);
}
function btn(label,onclick,cls){return h("button",{type:"button",class:"btn "+(cls||""),onclick},label);}
function sel(opts,value,onchange,attrs){return h("select",Object.assign({value:value||"",onchange:e=>onchange(e.target.value)},attrs||{}),opts.map(([v,l])=>h("option",{value:v},l)));}
function seg(opts,value,onchange){return h("div",{class:"seg"},opts.map(([v,l])=>h("button",{type:"button",class:v===value?"on":"",onclick:()=>onchange(v)},l)));}
function chips(list){return list.length?h("div",{class:"chips"},list.map(t=>h("span",{class:"chip"},t))):null;}
function fieldRow(label,text){return text?h("div",{class:"fr"},h("span",{class:"lb"},label),h("div",{class:"tx"},text)):null;}
function allTags(){
  const cnt={};
  [S.matches,S.videos,S.points].forEach(l=>l.forEach(x=>tagsOf(x).forEach(t=>{cnt[t]=(cnt[t]||0)+1;})));
  return Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a]||a.localeCompare(b));
}
function tagCount(t){return [S.matches,S.videos,S.points].reduce((n,l)=>n+l.filter(x=>tagsOf(x).includes(t)).length,0);}
function allCards(){
  const m={};
  S.cards.forEach(c=>{if(c.name&&!(c.name in m))m[c.name]=0;});
  S.points.forEach(p=>cardsOf(p).forEach(n=>{m[n]=(m[n]||0)+1;}));
  return Object.keys(m).map(name=>({name,n:m[name]})).sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name));
}
function deckOptions(cls,set){
  const list=S.decks.filter(d=>(!cls||d.class===cls)&&(!set||setOf(d)===Number(set))).slice().sort((a,b)=>setOf(b)-setOf(a)||classIdx(a.class)-classIdx(b.class)||String(a.name).localeCompare(String(b.name)));
  return list.map(d=>[d.id,(cls?"":d.class+"／")+d.name+(set?"":"（"+setOf(d)+"弾）")]);
}
function modal(build){
  return new Promise(res=>{
    const bg=h("div",{class:"modalbg"});
    const close=v=>{bg.remove();res(v);};
    bg.append(h("div",{class:"modal",role:"dialog","aria-modal":"true"},build(close)));
    bg.addEventListener("click",e=>{if(e.target===bg)close(null);});
    document.body.append(bg);
    const f=bg.querySelector("input,button.pri");if(f)f.focus();
  });
}
function askConfirm(msg,okLabel,danger){
  return modal(close=>[h("p",{},msg),h("div",{class:"row"},btn("キャンセル",()=>close(false)),btn(okLabel||"OK",()=>close(true),danger?"pri danger":"pri"))]).then(v=>v===true);
}
function askText(title,initial){
  return modal(close=>{
    const inp=h("input",{type:"text",value:initial||""});
    inp.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing&&e.keyCode!==229)close(inp.value);});
    return [h("p",{},title),inp,h("div",{class:"row"},btn("キャンセル",()=>close(null)),btn("決定",()=>close(inp.value),"pri"))];
  });
}
function tagEditor(tags,onChange){return listEditor(tags,onChange,"タグを入力してEnter（例: マリガン）",allTags);}
function cardEditor(cards,onChange){return listEditor(cards,onChange,"カード名を入力してEnter",()=>allCards().map(c=>c.name));}
function listEditor(tags,onChange,ph,sugFn){
  const chipsEl=h("div",{class:"chips"}),sugEl=h("div",{class:"chips"});
  const inp=h("input",{type:"text",placeholder:ph,enterkeyhint:"done"});
  function draw(){
    chipsEl.replaceChildren(...tags.map(t=>h("button",{type:"button",class:"chip",onclick:()=>{tags.splice(tags.indexOf(t),1);draw();onChange();}},t+" ×")));
    sugEl.replaceChildren(...sugFn().filter(t=>!tags.includes(t)).slice(0,12).map(t=>h("button",{type:"button",class:"chip off",onclick:()=>add(t)},"+ "+t)));
  }
  function add(t){t=String(t).replace(/[,，、]/g," ").trim();if(!t||tags.includes(t))return;tags.push(t);draw();onChange();}
  inp.addEventListener("keydown",e=>{if(e.isComposing||e.keyCode===229)return;if(e.key==="Enter"||e.key===","){e.preventDefault();add(inp.value);inp.value="";}});
  inp.addEventListener("blur",()=>{if(inp.value.trim()){add(inp.value);inp.value="";}});
  draw();
  return h("div",{},chipsEl,inp,sugEl);
}

/* ---------- 画像 ---------- */
const validBlob=s=>typeof s==="string"&&/^[A-Za-z0-9_-]{8,64}$/.test(s);
const imgsOf=x=>Array.isArray(x&&x.images)?x.images.filter(validBlob):[];
function showImage(id){modal(close=>[h("img",{src:blobSrc(id),"data-bid":id,alt:"スクリーンショット"}),h("div",{class:"row"},btn("閉じる",()=>close(null),"pri"))]);}
function thumbs(ids){
  return ids.length?h("div",{class:"thumbs"},ids.map(id=>h("div",{class:"th"},h("img",{src:blobSrc(id),"data-bid":id,alt:"スクリーンショット",loading:"lazy",onclick:()=>showImage(id)})))):null;
}
async function addImages(ids,files,onChange,redraw){
  if(!S.assets){toast("画像を保存できません");return;}
  for(const f of files){
    if(!/^image\/(png|jpeg|gif|webp)$/.test(f.type)){toast("対応形式は PNG・JPEG・GIF・WebP です");continue;}
    try{toast("画像をアップロード中…");const r=await S.assets.upload(f);ids.push(r.id);onChange();redraw();toast("画像を追加しました");}
    catch(e){toast("画像のアップロードに失敗しました"+(e&&e.code?"（"+e.code+"）":""));}
  }
}
function imageField(ids,onChange){
  if(!S.assets)return null;
  const box=h("div");
  const file=h("input",{type:"file",accept:"image/png,image/jpeg,image/gif,image/webp",multiple:true,class:"hide",
    onchange:e=>{const fs=[...e.target.files];e.target.value="";addImages(ids,fs,onChange,draw);}});
  function draw(){
    box.replaceChildren(
      ids.length?h("div",{class:"thumbs"},ids.map(id=>h("div",{class:"th"},
        h("img",{src:blobSrc(id),"data-bid":id,alt:"スクリーンショット",onclick:()=>showImage(id)}),
        h("button",{type:"button","aria-label":"画像を外す",onclick:()=>{ids.splice(ids.indexOf(id),1);onChange();draw();}},"×")))):null,
      h("div",{class:"row wrap"},btn("画像を追加",()=>file.click(),"sm"),h("span",{class:"mute"},"このエリアの入力欄でCtrl+V（貼り付け）でも追加できます")),file);
  }
  box.addFiles=fs=>addImages(ids,fs,onChange,draw);
  draw();
  return box;
}
function withPaste(container,ib){
  if(!ib)return;
  container.addEventListener("paste",e=>{
    const items=[...((e.clipboardData&&e.clipboardData.items)||[])].filter(i=>i.kind==="file"&&String(i.type).startsWith("image/"));
    if(!items.length)return;
    e.preventDefault();e.stopPropagation();
    ib.addFiles(items.map(i=>i.getAsFile()).filter(Boolean));
  });
}

/* ---------- 画面: 共通 ---------- */
const TABS=[["home","⌂","ホーム"],["memos","☰","メモ"],["summary","≣","まとめ"],["pre","⚑","試合前"],["points","✓","ポイント"],["settings","⚙","設定"]];
function renderNav(){
  $("#nav").replaceChildren(...TABS.map(([k,ic,l])=>h("button",{"data-tab":k,onclick:()=>{S.tab=k;renderMain();window.scrollTo(0,0);}},h("b",{},ic),l)));
}
function renderMain(){
  const m=$("#main");m.replaceChildren();
  document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("on",b.dataset.tab===S.tab));
  if(S.err)m.append(h("div",{class:"banner err"},S.err));
  else if(S.base&&S.shared)m.append(h("div",{class:"banner"},"ユーザーを識別できないため、共有領域に保存しています。別の画面（アプリ内表示とブラウザなど）で開くと、保存先が異なりデータが見えないことがあります。"));
  if(!S.err&&S.base&&!allConf())m.append(h("div",{class:"banner"},S.slow?"データを取得できていません。通信状況を確認してください。":"同期中…"));
  ({home:viewHome,memos:viewMemos,summary:viewSummary,pre:viewPre,points:viewPoints,settings:viewSettings})[S.tab](m);
}
const byDate=(a,b)=>String(b.date||"").localeCompare(String(a.date||""))||(b.createdAt||0)-(a.createdAt||0);

function memoCard(type,x){
  const pts=S.points.filter(p=>p.sourceType===type&&p.sourceId===x.id);
  const qs=pts.filter(p=>p.kind==="疑問"),un=qs.filter(isOpen).length;
  const tf=x.turns&&typeof x.turns==="object"?Object.values(x.turns).map(t=>t&&t.flow).find(Boolean):"";
  const body=type==="match"?(x.reflection||x.flow||tf):(x.memo||tf);
  return h("div",{class:"card click",onclick:()=>openEditor(type,x.id)},
    h("div",{class:"row wrap"},h("b",{},x.date||""),h("span",{class:"badge"},type==="match"?"対戦":"動画"),h("span",{class:"badge"},setLabel(setOf(x))),
      type==="match"&&x.first?h("span",{class:"badge"},x.first):null,h("span",{class:"sp"}),
      qs.length?h("span",{class:"badge "+(un?"warn":"ok")},un?"未解決 "+un+"/"+qs.length:"疑問 解決済み "+qs.length):null,
      pts.length>qs.length?h("span",{class:"badge"},"気づき "+(pts.length-qs.length)):null),
    type==="video"&&(x.title||x.streamer)?h("div",{},[x.title,x.streamer].filter(Boolean).join(" / ")):null,
    h("div",{class:"vs"},classChip(x.myClass,x.myDeckId),h("span",{class:"mute"},"vs"),classChip(x.oppClass,x.oppDeckId)),
    body?h("div",{class:"mute"},String(body).replace(/\s+/g," ").slice(0,90)):null,
    chips(tagsOf(x)));
}
function goCard(c){S.fp.card=c;S.tab="points";renderMain();window.scrollTo(0,0);}
function pointBody(p,v){
  const full=isFull(p.kind);
  return [
    full?[fieldRow("場面・盤面",p.situation),fieldRow(v?"配信者の操作":"自分の選択",p.choice),
      fieldRow(v?"自分ならどうする／違い":"別の選択肢",p.alternative),fieldRow("結論・学び",p.conclusion)]:null,
    p.kind===BIG?bigRows(p).map(([l,t])=>fieldRow(l,t)):null,
    fieldRow(p.kind===BIG?"備考":full?"メモ":"一言メモ",p.note),
    cardsOf(p).length?h("div",{class:"chips"},cardsOf(p).map(c=>h("button",{type:"button",class:"chip",title:"このカードで絞り込む",onclick:()=>goCard(c)},"🃏 "+c))):null];
}
async function again(p,b){
  b.disabled=true;
  try{await colRef("points").doc(p.id).update({count:cnt(p)+1,lastAt:today(),updatedAt:Date.now()});toast("記録しました（"+(cnt(p)+1)+"回）");}
  catch(err){toast(errMsg(err));b.disabled=false;}
}
function againBtn(p){return h("button",{type:"button",class:"btn sm",disabled:!canWrite(),onclick:e=>again(p,e.currentTarget)},"またやった");}
function openSrcBtn(p){const v=p.sourceType==="video";return btn("元メモを開く",()=>{const list=v?S.videos:S.matches;if(list.some(x=>x.id===p.sourceId))openEditor(p.sourceType,p.sourceId,p.id);else toast("元のメモが見つかりません");},"sm");}
const habitBadge=p=>p.kind==="癖・ミス"?h("span",{class:"badge warn"},cnt(p)+"回"+(p.lastAt?"・最終 "+p.lastAt:"")):null;
function pointCard(p){
  const q=p.kind==="疑問",open=isOpen(p);
  const v=p.sourceType==="video";
  return h("div",{class:"card"+(q&&!open?" done":"")},
    h("div",{class:"row wrap"},h("span",{class:"badge k"},p.kind||"その他"),scopeText(p)?h("span",{class:"badge warn"},scopeText(p)):null,turnLabel(p.turn)?h("span",{class:"badge"},turnLabel(p.turn)):null,
      q?h("span",{class:"badge "+(open?"warn":"ok")},open?"未解決":"解決済み"):null,habitBadge(p),
      h("span",{class:"sp"}),h("span",{class:"mute"},setLabel(setOf(p))+" "+(v?"動画 ":"対戦 ")+(p.date||""))),
    h("div",{class:"vs"},classChip(p.myClass,p.myDeckId),h("span",{class:"mute"},"vs"),classChip(p.oppClass,p.oppDeckId)),
    pointBody(p,v),
    thumbs(imgsOf(p)),
    chips(tagsOf(p)),
    h("div",{class:"row wrap",style:"margin-top:10px"},
      q?h("button",{type:"button",class:"btn sm",disabled:!canWrite(),onclick:async e=>{
        const b=e.currentTarget;b.disabled=true;
        try{await colRef("points").doc(p.id).update({status:open?"解決済み":"未解決",updatedAt:Date.now()});}catch(err){toast(errMsg(err));b.disabled=false;}
      }},open?"解決済みにする":"未解決に戻す"):null,
      p.kind==="癖・ミス"?againBtn(p):null,
      openSrcBtn(p)));
}

/* ---------- 画面: ホーム ---------- */
function viewHome(m){
  const un=S.points.filter(isOpen).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  m.append(h("h1",{},"シャドバWB メモ"));
  listDrafts().forEach(([k,v])=>m.append(h("div",{class:"banner"},
    h("div",{},"保存されていない下書きがあります（"+(v.type==="video"?"動画メモ":"対戦メモ")+(v.id?"の編集":"・新規")+" "+fmtTime(v.savedAt)+"）"+(navigator.onLine===false?"　現在は圏外です":"")),
    h("div",{class:"row",style:"margin-top:6px"},btn("続きを開く",()=>openEditor(v.type,v.id||null,null,{restore:true}),"sm pri"),
      btn("破棄",async()=>{if(await askConfirm("この下書きを破棄しますか？","破棄する",true)){clearDraft(k);renderMain();}},"sm")))));
  m.append(
    h("div",{class:"two"},h("button",{type:"button",class:"btn pri",disabled:!canWrite(),onclick:()=>openEditor("match")},"＋ 対戦メモ"),
      h("button",{type:"button",class:"btn pri",disabled:!canWrite(),onclick:()=>openEditor("video")},"＋ 動画メモ")),
    h("div",{class:"card row wrap",style:"justify-content:space-around;text-align:center"},
      h("div",{},h("b",{},S.matches.length),h("div",{class:"mute"},"対戦メモ")),
      h("div",{},h("b",{},S.videos.length),h("div",{class:"mute"},"動画メモ")),
      h("div",{},h("b",{},un.length),h("div",{class:"mute"},"未解決の疑問"))));
  m.append(h("div",{class:"row wrap",style:"margin-top:8px"},
    h("button",{type:"button",class:"btn",disabled:!canWrite(),onclick:openImportNotes},"メモ帳から取り込む"),
    h("button",{type:"button",class:"btn",onclick:openExportQuestions},"未解決の疑問を書き出す")));
  m.append(h("h2",{},"未解決の疑問"));
  if(!un.length)m.append(h("div",{class:"empty"},"未解決の疑問はありません"));
  un.slice(0,6).forEach(p=>m.append(pointCard(p)));
  if(un.length>6)m.append(btn("未解決をすべて見る（"+un.length+"件）",()=>{S.fp.status="未解決";S.tab="points";renderMain();}));
  m.append(h("h2",{},"最近のメモ"));
  const recent=[...S.matches.map(x=>["match",x]),...S.videos.map(x=>["video",x])].sort((a,b)=>byDate(a[1],b[1])).slice(0,5);
  if(!recent.length)m.append(h("div",{class:"empty"},"まだメモがありません。上のボタンから作成できます。"));
  recent.forEach(([t,x])=>m.append(memoCard(t,x)));
}

/* ---------- 画面: メモ一覧 ---------- */
function viewMemos(m){
  m.append(h("div",{class:"row"},h("h1",{style:"margin:0"},"メモ"),h("span",{class:"sp"}),
    h("button",{type:"button",class:"btn pri sm",disabled:!canWrite(),onclick:()=>openEditor(S.memoType)},"＋ 新規")));
  m.append(h("div",{style:"margin:10px 0"},seg([["match","対戦メモ"],["video","動画メモ"]],S.memoType,v=>{S.memoType=v;renderMain();})));
  const f=S.fm;
  m.append(h("div",{class:"grid"},
    sel([["","弾: すべて"],...setOpts()],f.set,v=>{f.set=v;f.oppDeck="";renderMain();}),
    sel([["","相手クラス: すべて"],...CLASSES.map(c=>[c,c])],f.oppClass,v=>{f.oppClass=v;f.oppDeck="";renderMain();}),
    sel([["","相手デッキ: すべて"],...deckOptions(f.oppClass,f.set)],f.oppDeck,v=>{f.oppDeck=v;renderMain();}),
    sel([["","タグ: すべて"],...allTags().map(t=>[t,t])],f.tag,v=>{f.tag=v;renderMain();}),
    h("input",{type:"search",id:"kw",placeholder:"キーワード検索",value:f.q,oninput:e=>{f.q=e.target.value;renderMemoList();}})));
  m.append(h("div",{id:"mlist"}));
  renderMemoList();
}
function renderMemoList(){
  const box=$("#mlist");if(!box)return;
  const f=S.fm,t=S.memoType,q=f.q.trim().toLowerCase();
  const list=(t==="match"?S.matches:S.videos).filter(x=>{
    if(f.set&&String(setOf(x))!==f.set)return false;
    if(f.oppClass&&x.oppClass!==f.oppClass)return false;
    if(f.oppDeck&&x.oppDeckId!==f.oppDeck)return false;
    if(f.tag&&!tagsOf(x).includes(f.tag))return false;
    if(q&&![x.flow,x.reflection,x.memo,x.title,x.streamer,...(x.turns&&typeof x.turns==="object"?Object.values(x.turns).flatMap(t=>[t&&t.flow,t&&t.refl]):[]),...tagsOf(x),deckLabel(x.myDeckId),deckLabel(x.oppDeckId)].join(" ").toLowerCase().includes(q))return false;
    return true;}).sort(byDate);
  box.replaceChildren(...(list.length?list.map(x=>memoCard(t,x)):[h("div",{class:"empty"},"該当するメモがありません")]));
}

/* ---------- 画面: まとめ（統合ビュー） ---------- */
const cut=(s,n)=>String(s||"").replace(/\s+/g," ").trim().slice(0,n||500);
const hashStr=s=>{let x=5381;for(let i=0;i<s.length;i++)x=((x<<5)+x+s.charCodeAt(i))|0;return String(x);};
function sectionData(){
  const f=S.fs;
  const okMemo=x=>{
    if(f.set&&String(setOf(x))!==f.set)return false;
    /* クラス・デッキ未選択で登録したメモも含める */
    if(f.oppClass&&x.oppClass&&x.oppClass!==f.oppClass)return false;
    if(f.oppDeck&&x.oppDeckId&&x.oppDeckId!==f.oppDeck)return false;
    if(f.myDeck&&x.myDeckId&&x.myDeckId!==f.myDeck)return false;
    if(f.tag&&!tagsOf(x).includes(f.tag))return false;
    return true;};
  const items=[];
  if(f.src!=="video")S.matches.filter(okMemo).forEach(x=>items.push(["match",x]));
  if(f.src!=="match")S.videos.filter(okMemo).forEach(x=>items.push(["video",x]));
  items.sort((a,b)=>byDate(a[1],b[1]));
  const secs=[...TURNS.map(([k,l])=>({key:k,label:l,entries:[]})),{key:"all",label:"全体のメモ",entries:[]}];
  const by={};secs.forEach(s=>{by[s.key]=s;});
  for(const [type,x] of items){
    const label=setLabel(setOf(x))+" "+(x.myClass||"?")+" vs "+(x.oppClass||"?")+(type==="video"&&x.title?"「"+x.title+"」":"");
    const base={type,id:x.id,date:x.date||"",label,myDeck:deckLabel(x.myDeckId),oppDeck:deckLabel(x.oppDeckId)};
    const pts=S.points.filter(p=>p.sourceType===type&&p.sourceId===x.id).sort((a,b)=>(a.order||0)-(b.order||0));
    const turns=normTurns(x.turns);
    for(const [k] of TURNS){
      const t=turns[k]||{};const mine=pts.filter(p=>normTurn(p.turn)===k);
      const imgs=Array.isArray(t.imgs)?t.imgs.filter(validBlob):[];
      if(!(t.flow||t.refl||mine.length||imgs.length))continue;
      by[k].entries.push(Object.assign({},base,{flow:t.flow||"",refl:t.refl||"",points:mine,imgs}));
    }
    const loose=pts.filter(p=>!normTurn(p.turn));
    const flow=type==="match"?x.flow:x.memo,refl=type==="match"?x.reflection:"",imgs=imgsOf(x);
    if(flow||refl||loose.length||imgs.length)by.all.entries.push(Object.assign({},base,{flow:flow||"",refl:refl||"",points:loose,imgs}));
  }
  return secs;
}
function sectionText(sec){
  return sec.entries.map(e=>{
    const m=e.type==="match";
    const lines=[];
    if(e.flow)lines.push((m?"展開: ":"配信者の動き: ")+cut(e.flow));
    if(e.refl)lines.push((m?"反省: ":"気づき: ")+cut(e.refl));
    e.points.forEach(p=>{
      const cs=(scopeOf(p)==="matchup"?"［"+(scopeText(p)||"対面特化")+"］":"")+(cardsOf(p).length?"［カード: "+cardsOf(p).join("、")+"］":"");
      if(isFull(p.kind))lines.push(p.kind+(p.kind==="疑問"?"（"+(p.status||"未解決")+"）":"")+cs+": "+(p.note?"メモ="+cut(p.note)+" / ":"")+"場面="+cut(p.situation)+" / "+(m?"自分の選択=":"配信者の操作=")+cut(p.choice)+" / "+(m?"別の選択肢=":"自分ならどうする=")+cut(p.alternative)+" / 結論="+cut(p.conclusion));
      else if(p.kind===BIG)lines.push(p.kind+cs+": "+[...bigRows(p),["備考",p.note||""]].filter(([,t])=>t.trim()).map(([l,t])=>l+"="+cut(t)).join(" / "));
      else lines.push(p.kind+cs+": "+cut(p.note)+(p.kind==="癖・ミス"?"（"+cnt(p)+"回）":""));
    });
    return "【"+(m?"対戦メモ":"動画視聴メモ")+" "+e.date+" "+e.label+(e.myDeck||e.oppDeck?"（"+e.myDeck+" vs "+e.oppDeck+"）":"")+"】\n"+lines.join("\n");
  }).join("\n\n").slice(0,20000);
}
function sampleErrMsg(e){
  const c=e&&e.code;
  if(c==="not_granted")return "Claudeの利用が許可されていないため、要約できません。";
  if(c==="rate_limited")return "短時間に呼び出しすぎ、または利用上限に達しました。しばらくしてから試してください。";
  if(c==="sampling_disabled")return "このアカウントではClaudeによる要約を利用できません。";
  if(c==="prompt_too_large")return "メモが多すぎます。絞り込んでから要約してください。";
  if(c==="invalid_json")return "要約の形式が不正でした。もう一度試してください。";
  return "要約に失敗しました"+(c?"（"+c+"）":"")+"。もう一度試してください。";
}
async function summarize(keys){
  if(!S.sample||S.sumBusy)return;
  const secs=sectionData().filter(s=>s.entries.length&&(!keys||keys.includes(s.key)));
  if(!secs.length){toast("要約する内容がありません");return;}
  const payload=secs.map(s=>({key:s.key,section:s.label,memos:sectionText(s)}));
  const prompt="あなたはカードゲーム「シャドウバース ワールズビヨンド」のプレイ記録を整理するアシスタントです。以下は、場面別（マリガン、序盤（進化前まで）、中盤（黄進化）、終盤（紫進化）、エンドゲーム、全体のメモ）に分類された、プレイヤー本人の対戦メモと動画視聴メモです。\n\n"+
    "各セクションごとに、複数のメモの内容を統合して日本語で要約してください。\n"+
    "- 重複する内容はまとめ、共通する傾向や繰り返し出てくる悩みを優先する\n"+
    "- 対戦メモ（自分のプレイ）と動画メモ（配信者のプレイ）で判断が違う点があれば「配信者との差」として明記する\n"+
    "- 疑問（答えが出ていない判断）のうち未解決のものは残す。解決済みのものは結論を一言で添える\n"+
    "- 癖・ミスは回数が多いものを優先し、カードの使いどころ・勝ち筋・相手の脅威はカード名を添えてまとめる\n"+
    "- 箇条書き（「・」で始める）で最大5行、1行は60文字程度まで\n"+
    "- メモに書かれていない内容を推測で足さない\n\n"+
    "出力はJSONのみ: {\"sections\":{\"<key>\":\"要約テキスト\"}}。keyは入力のkeyをそのまま使うこと。\n\n入力:\n"+JSON.stringify(payload);
  const ctl=new AbortController();
  S.sumBusy=true;S.sumCtl=ctl;S.sumErr="";renderMain();
  try{
    const r=await S.sample.json(prompt,{signal:ctl.signal,cache:{gcTime:86400000}});
    const obj=r&&r.sections&&typeof r.sections==="object"?r.sections:(r&&typeof r==="object"?r:{});
    for(const s of secs){
      let t=obj[s.key];if(Array.isArray(t))t=t.map(v=>String(v)).join("\n");
      if(typeof t==="string"&&t.trim())S.sum[s.key]={text:t.trim(),sig:hashStr(sectionText(s))};
    }
  }catch(e){if(!e||e.code!=="cancelled")S.sumErr=sampleErrMsg(e);}
  S.sumBusy=false;S.sumCtl=null;renderMain();
}
function entryView(e){
  const m=e.type==="match";
  return h("div",{class:"ent"},
    h("div",{class:"row wrap"},h("span",{class:"badge"},m?"対戦":"動画"),h("b",{},e.date),
      h("button",{type:"button",class:"chip",onclick:()=>openEditor(e.type,e.id)},e.label+" を開く"),
      (e.myDeck||e.oppDeck)?h("span",{class:"mute"},e.myDeck+" vs "+e.oppDeck):null),
    fieldRow(m?"展開":"配信者の動き",e.flow),fieldRow(m?"反省":"気づき・自分との違い",e.refl),
    thumbs(e.imgs),
    e.points.map(p=>h("div",{class:"card",style:"margin:8px 0"},
      h("div",{class:"row wrap"},h("span",{class:"badge k"},p.kind||"その他"),
        p.kind==="疑問"?h("span",{class:"badge "+(isOpen(p)?"warn":"ok")},p.status||"未解決"):null,habitBadge(p)),
      pointBody(p,!m),thumbs(imgsOf(p)))));
}
function viewSummary(m){
  const f=S.fs;
  const reset=()=>{S.sum={};S.sumErr="";renderMain();};
  m.append(h("h1",{},"まとめ"),
    h("div",{class:"mute",style:"margin-bottom:10px"},"（相手クラス・デッキで絞り込むと、クラス・デッキ未選択のメモも一緒に表示します）対戦メモと動画メモを、場面（マリガン〜エンドゲーム）ごとに統合して表示します。「要約」で、Claudeに内容をまとめてもらえます（指示文をClaudeに貼り、返事を貼り戻します）。"));
  m.append(h("div",{style:"margin-bottom:10px"},seg([["","すべて"],["match","対戦のみ"],["video","動画のみ"]],f.src,v=>{f.src=v;reset();})));
  m.append(h("div",{class:"grid"},
    sel([["","弾: すべて"],...setOpts()],f.set,v=>{f.set=v;f.oppDeck="";f.myDeck="";reset();}),
    sel([["","相手クラス: すべて"],...CLASSES.map(c=>[c,c])],f.oppClass,v=>{f.oppClass=v;f.oppDeck="";reset();}),
    sel([["","相手デッキ: すべて"],...deckOptions(f.oppClass,f.set)],f.oppDeck,v=>{f.oppDeck=v;reset();}),
    sel([["","自分／配信者のデッキ: すべて"],...deckOptions("",f.set)],f.myDeck,v=>{f.myDeck=v;reset();}),
    sel([["","タグ: すべて"],...allTags().map(t=>[t,t])],f.tag,v=>{f.tag=v;reset();})));
  const secs=sectionData().filter(s=>s.entries.length);
  const total=secs.reduce((n,s)=>n+s.entries.length,0);
  m.append(h("div",{class:"row wrap",style:"margin:12px 0"},
    S.sample?h("button",{type:"button",class:"btn pri",disabled:S.sumBusy||!secs.length,onclick:()=>summarize(null)},S.sumBusy?"要約中…":"すべて要約する"):h("span",{class:"mute"},"要約機能はこの環境では使えません"),
    S.sumBusy?btn("中止",()=>{if(S.sumCtl)S.sumCtl.abort();},"sm"):null,
    h("span",{class:"sp"}),h("span",{class:"mute"},secs.length?(total+"件の記入"):"")));
  if(S.sumErr)m.append(h("div",{class:"banner err"},S.sumErr));
  if(!secs.length){m.append(h("div",{class:"empty"},"条件に合うメモがありません"));return;}
  secs.forEach(s=>{
    const sm=S.sum[s.key];
    const stale=sm&&sm.sig!==hashStr(sectionText(s));
    m.append(h("div",{class:"card"},
      h("div",{class:"row"},h("b",{class:"sp"},s.label),h("span",{class:"badge"},s.entries.length+"件"),
        S.sample?h("button",{type:"button",class:"btn sm",disabled:S.sumBusy,onclick:()=>summarize([s.key])},sm?"再要約":"要約"):null),
      sm?h("div",{class:"sumbox"},sm.text):null,
      stale?h("div",{class:"mute"},"要約のあとにメモが更新されています。再要約してください。"):null,
      h("details",{open:!sm},h("summary",{class:"mute",style:"cursor:pointer;margin-top:8px"},"元のメモを見る"),s.entries.map(entryView))));
  });
}

/* ---------- 画面: ポイント一覧 ---------- */
function viewPoints(m){
  const f=S.fp;
  m.append(h("div",{class:"row"},h("h1",{style:"margin:0"},"ポイント"),h("span",{class:"sp"}),btn("未解決の疑問を書き出す",openExportQuestions,"sm")));
  m.append(h("div",{class:"mute"},"状態は「疑問」にだけあります。"),h("div",{style:"margin:4px 0 10px"},seg([["","すべて"],["未解決","未解決の疑問"],["解決済み","解決済みの疑問"]],f.status,v=>{f.status=v;renderMain();})));
  m.append(h("div",{style:"margin-bottom:10px"},seg([["","新しい順"],["count","回数の多い順（癖・ミス）"]],f.sort,v=>{f.sort=v;renderMain();})));
  m.append(h("div",{class:"grid"},
    sel([["","弾: すべて"],...setOpts()],f.set,v=>{f.set=v;f.oppDeck="";f.myDeck="";renderMain();}),
    sel([["","相手クラス: すべて"],...CLASSES.map(c=>[c,c])],f.oppClass,v=>{f.oppClass=v;f.oppDeck="";renderMain();}),
    sel([["","相手デッキ: すべて"],...deckOptions(f.oppClass,f.set)],f.oppDeck,v=>{f.oppDeck=v;renderMain();}),
    sel([["","自分のデッキ: すべて"],...deckOptions("",f.set)],f.myDeck,v=>{f.myDeck=v;renderMain();}),
    sel([["","種類: すべて"],...KINDS.map(k=>[k,k])],f.kind,v=>{f.kind=v;renderMain();}),
    sel([["","範囲: すべて"],...SCOPES],f.scope,v=>{f.scope=v;renderMain();}),
    sel([["","カード: すべて"],...allCards().map(c=>[c.name,c.name+"（"+c.n+"）"])],f.card,v=>{f.card=v;renderMain();}),
    sel([["","タグ: すべて"],...allTags().map(t=>[t,t])],f.tag,v=>{f.tag=v;renderMain();}),
    h("input",{type:"search",id:"kw",placeholder:"キーワード検索",value:f.q,oninput:e=>{f.q=e.target.value;renderPointsList();}})));
  m.append(h("div",{id:"plist"}));
  renderPointsList();
}
function renderPointsList(){
  const box=$("#plist");if(!box)return;
  const f=S.fp,q=f.q.trim().toLowerCase();
  const list=S.points.filter(p=>{
    if(f.set&&String(setOf(p))!==f.set)return false;
    if(f.oppClass&&p.oppClass!==f.oppClass)return false;
    if(f.oppDeck&&p.oppDeckId!==f.oppDeck)return false;
    if(f.myDeck&&p.myDeckId!==f.myDeck)return false;
    if(f.kind&&p.kind!==f.kind)return false;
    if(f.scope&&scopeOf(p)!==f.scope)return false;
    if(f.status&&!(p.kind==="疑問"&&(p.status||"未解決")===f.status))return false;
    if(f.card&&!cardsOf(p).includes(f.card))return false;
    if(f.tag&&!tagsOf(p).includes(f.tag))return false;
    if(q&&![p.note,...bigVals(p),p.situation,p.choice,p.alternative,p.conclusion,...cardsOf(p),...tagsOf(p),deckLabel(p.myDeckId),deckLabel(p.oppDeckId)].join(" ").toLowerCase().includes(q))return false;
    return true;}).sort((a,b)=>{
    if(f.sort==="count"){const ca=a.kind==="癖・ミス"?cnt(a):0,cb=b.kind==="癖・ミス"?cnt(b):0;if(ca!==cb)return cb-ca;
      const la=String(a.lastAt||"");const lb=String(b.lastAt||"");if(la!==lb)return lb.localeCompare(la);}
    return String(b.date||"").localeCompare(String(a.date||""))||(b.updatedAt||0)-(a.updatedAt||0);});
  box.replaceChildren(h("div",{class:"mute",style:"margin:8px 0"},list.length+"件"),...(list.length?list.map(pointCard):[h("div",{class:"empty"},"該当するポイントがありません")]));
}

/* ---------- 画面: 試合前に見る ---------- */
function preItem(p){
  return h("div",{class:"ent"},
    h("div",{class:"row wrap"},habitBadge(p),turnLabel(p.turn)?h("span",{class:"badge"},turnLabel(p.turn)):null,
      scopeText(p)?h("span",{class:"badge warn"},scopeText(p)):(p.oppClass?h("span",{class:"badge"},"vs "+p.oppClass):null),h("span",{class:"sp"}),h("span",{class:"mute"},p.date||"")),
    pointBody(p,p.sourceType==="video"),
    h("div",{class:"row wrap",style:"margin-top:6px"},p.kind==="癖・ミス"?againBtn(p):null,openSrcBtn(p)));
}
function viewPre(m){
  const f=S.pre;
  const set=f.set||String(defaultSet());
  const dk=deckById(defaults().myDeckId);
  const deck=f.myDeck===null?(dk&&String(setOf(dk))===set?dk.id:""):f.myDeck;
  m.append(h("h1",{},"試合前に見る"),
    h("div",{class:"mute",style:"margin-bottom:10px"},"自分のデッキの大局観・癖・ミス・カードの使いどころを確認します。相手クラスを選ぶと、その相手向けの気づき・相手の脅威・勝ち筋も出て、他クラス向けの対面特化は隠れます。"),
    h("div",{class:"grid"},
      sel(setOpts(),set,v=>{f.set=v;f.myDeck="";renderMain();}),
      sel([["","（デッキ未選択）"],...deckOptions("",set)],deck,v=>{f.myDeck=v;renderMain();}),
      sel([["","相手クラス: 指定なし"],...CLASSES.map(c=>[c,c])],f.oppClass,v=>{f.oppClass=v;renderMain();})));
  const inSet=S.points.filter(p=>String(setOf(p))===set);
  const section=(title,list,empty,groupByCard)=>{
    m.append(h("div",{class:"pre-h"},h("h2",{style:"margin:0"},title),h("span",{class:"badge"},list.length+"件")));
    if(!list.length){m.append(h("div",{class:"mute"},empty));return;}
    if(!groupByCard){list.forEach(p=>m.append(h("div",{class:"card"},preItem(p))));return;}
    const g={};
    list.forEach(p=>{const cs=cardsOf(p);(cs.length?cs:["（カード未指定）"]).forEach(c=>{(g[c]=g[c]||[]).push(p);});});
    Object.keys(g).sort((a,b)=>g[b].length-g[a].length||a.localeCompare(b)).forEach(c=>
      m.append(h("div",{class:"card"},h("b",{},"🃏 "+c),g[c].map(preItem))));
  };
  if(!deck)m.append(h("div",{class:"empty"},"デッキを選ぶと、大局観・癖・ミス・カードの使いどころが表示されます。"));
  else{
    /* 相手クラスを選んだら、他クラス向けの対面特化は隠す。未選択なら全部出す */
    const mine=inSet.filter(p=>p.myDeckId===deck&&(!f.oppClass||scopeOf(p)==="general"||p.oppClass===f.oppClass));
    section("大局観",mine.filter(p=>p.kind===BIG),"このデッキの大局観はまだありません");
    section("癖・ミス",mine.filter(p=>p.kind==="癖・ミス").sort((a,b)=>cnt(b)-cnt(a)||String(b.lastAt||"").localeCompare(String(a.lastAt||""))),"このデッキの癖・ミスはまだありません");
    section("カードの使いどころ",mine.filter(p=>p.kind==="カードの使いどころ"),"このデッキのカードの使いどころはまだありません",true);
  }
  if(f.oppClass){
    section("相手の脅威（"+f.oppClass+"）",inSet.filter(p=>p.kind==="相手の脅威"&&p.oppClass===f.oppClass),"この相手クラスの脅威はまだありません",true);
    if(deck)section("勝ち筋（vs "+f.oppClass+"）",inSet.filter(p=>p.kind==="勝ち筋"&&p.myDeckId===deck&&p.oppClass===f.oppClass),"このデッキ×相手クラスの勝ち筋はまだありません",true);
  }
}

/* ---------- 画面: 設定 ---------- */
function viewSettings(m){
  m.append(h("h1",{},"設定"));
  /* 弾 */
  if(!S.setSel)S.setSel=defaultSet();
  const cur=S.setSel;
  m.append(h("h2",{},"デフォルト設定"));
  const df=defaults();
  const dSet=Number(df.set)>0?Number(df.set):0;
  const dDraft={set:dSet||defaultSet(),myClass:df.myClass||"",myDeckId:df.myDeckId||""};
  const dDeckWrap=h("div");
  function drawDDeck(){dDeckWrap.replaceChildren(sel([["","（デッキ未選択）"],...deckOptions(dDraft.myClass,dDraft.set)],dDraft.myDeckId,v=>{dDraft.myDeckId=v;}));}
  const dClass=sel([["","（クラス未選択）"],...CLASSES.map(c=>[c,c])],dDraft.myClass,v=>{dDraft.myClass=v;const dk=deckById(dDraft.myDeckId);if(!dk||(v&&dk.class!==v))dDraft.myDeckId="";drawDDeck();});
  const dSetSel=sel(setOpts(),String(dDraft.set),v=>{dDraft.set=Number(v);const dk=deckById(dDraft.myDeckId);if(!dk||setOf(dk)!==dDraft.set)dDraft.myDeckId="";drawDDeck();});
  drawDDeck();
  m.append(h("div",{class:"card"},
    h("p",{class:"mute",style:"margin-top:0"},"新しい対戦メモを作るとき、最初から入る値です（動画メモでは弾のみ使います）。"),
    h("div",{class:"f"},h("span",{class:"lb"},"弾"),dSetSel),
    h("div",{class:"f"},h("span",{class:"lb"},"自分のクラス／デッキ"),h("div",{class:"grid"},dClass,dDeckWrap)),
    h("div",{class:"row"},
      h("button",{type:"button",class:"btn pri sm",disabled:!canWrite(),onclick:async()=>{
        try{await S.db.doc(S.base).collection("settings").doc("defaults").set({set:dDraft.set,myClass:dDraft.myClass,myDeckId:dDraft.myDeckId,updatedAt:Date.now()});toast("デフォルトを保存しました");}catch(e){toast(errMsg(e));}
      }},"デフォルトを保存"),
      btn("解除",async()=>{try{await S.db.doc(S.base).collection("settings").doc("defaults").delete();toast("デフォルトを解除しました");}catch(e){toast(errMsg(e));}},"sm"))));

  m.append(h("h2",{},"弾の管理"));
  const newNum=h("input",{type:"number",inputmode:"numeric",min:"1",placeholder:"追加する弾の番号（例: 11）"});
  m.append(h("div",{class:"card"},
    setList().map(n=>h("div",{class:"row",style:"margin-bottom:6px"},h("b",{class:"sp"},setLabel(n)),
      h("span",{class:"mute"},"デッキ"+S.decks.filter(d=>setOf(d)===n).length+" / 対戦"+S.matches.filter(x=>setOf(x)===n).length+" / 動画"+S.videos.filter(x=>setOf(x)===n).length))),
    h("div",{class:"row",style:"margin-top:8px"},newNum,
      h("button",{type:"button",class:"btn pri sm",disabled:!canWrite(),style:"white-space:nowrap",onclick:async()=>{
        const n=parseInt(newNum.value,10);if(!(n>0)){toast("弾の番号を入力してください");return;}
        if(setList().includes(n)){toast(setLabel(n)+"はすでにあります");return;}
        S.setSel=n;try{await colRef("sets").doc("s"+n).set({num:n,createdAt:Date.now()});toast(setLabel(n)+"を追加しました");}catch(e){toast(errMsg(e));}
      }},"弾を追加"))));

  m.append(h("h2",{},"デッキ管理（弾ごと）"));
  m.append(h("div",{style:"margin-bottom:8px"},sel(setOpts(),String(cur),v=>{S.setSel=Number(v);renderMain();})));
  const addCls=h("select",{},CLASSES.map(c=>h("option",{value:c},c)));
  const addName=h("input",{type:"text",placeholder:"デッキ名"});
  m.append(h("div",{class:"card"},h("div",{class:"row"},h("div",{style:"width:42%"},addCls),addName,
    h("button",{type:"button",class:"btn pri sm",disabled:!canWrite(),style:"white-space:nowrap",onclick:async()=>{
      const n=addName.value.trim();if(!n)return;
      if(S.decks.some(d=>d.class===addCls.value&&d.name===n&&setOf(d)===cur)){toast("同じデッキが登録済みです");return;}
      try{await colRef("decks").doc().set({class:addCls.value,name:n,set:cur,createdAt:Date.now()});addName.value="";}catch(e){toast(errMsg(e));}
    }},setLabel(cur)+"に追加"))));
  const others=setList().filter(n=>n!==cur&&S.decks.some(d=>setOf(d)===n));
  if(others.length){
    const src=sel(others.map(n=>[String(n),setLabel(n)]),String(others[0]),()=>{});
    m.append(h("div",{class:"card"},h("div",{class:"row wrap"},h("span",{class:"mute"},"他の弾のデッキを"+setLabel(cur)+"にコピー"),h("div",{style:"width:120px"},src),
      h("button",{type:"button",class:"btn sm",disabled:!canWrite(),onclick:async()=>{
        const from=Number(src.value);let c=0;
        try{for(const d of S.decks.filter(x=>setOf(x)===from)){
          if(S.decks.some(x=>setOf(x)===cur&&x.class===d.class&&x.name===d.name))continue;
          await colRef("decks").doc().set({class:d.class,name:d.name,set:cur,createdAt:Date.now()});c++;}
          toast(c+"件コピーしました");}catch(e){toast(errMsg(e));}
      }},"コピー"))));
  }
  CLASSES.forEach(c=>{
    const ds=S.decks.filter(d=>d.class===c&&setOf(d)===cur).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
    if(!ds.length)return;
    m.append(h("div",{class:"card"},h("div",{class:"cc"},h("i",{class:"dot c"+classIdx(c)}),c),
      ds.map(d=>h("div",{class:"row",style:"margin-top:8px"},h("span",{class:"sp"},d.name),
        btn("名前変更",async()=>{const n=await askText("デッキ名を変更",d.name);if(n&&n.trim()&&n.trim()!==d.name)try{await colRef("decks").doc(d.id).update({name:n.trim()});}catch(e){toast(errMsg(e));}},"sm"),
        btn("削除",async()=>{if(await askConfirm("「"+d.name+"」を削除しますか？\n既存のメモには「(削除済み)」と表示されます。","削除",true))try{await colRef("decks").doc(d.id).delete();}catch(e){toast(errMsg(e));}},"sm danger")))));
  });
  m.append(h("h2",{},"タグ管理"));
  const tags=allTags();
  if(!tags.length)m.append(h("div",{class:"mute"},"タグはまだありません"));
  else m.append(h("div",{class:"card"},tags.map(t=>h("div",{class:"row",style:"margin:6px 0"},h("span",{class:"sp"},t+"（"+tagCount(t)+"）"),
    btn("名前変更・統合",async()=>{const n=await askText("「"+t+"」の新しい名前（既存のタグ名にすると統合されます）",t);if(n&&n.trim()&&n.trim()!==t)await retag(t,n.trim());},"sm"),
    btn("削除",async()=>{if(await askConfirm("タグ「"+t+"」を、すべてのメモとポイントから外しますか？","外す",true))await retag(t,null);},"sm danger")))));
  m.append(h("h2",{},"カード名管理"));
  const cl=allCards();
  if(!cl.length)m.append(h("div",{class:"mute"},"カード名はまだありません（気づきにカード名を付けると登録されます）"));
  else m.append(h("div",{class:"card"},cl.map(c=>h("div",{class:"row",style:"margin:6px 0"},h("span",{class:"sp"},c.name+"（"+c.n+"）"),
    btn("名前変更・統合",async()=>{const n=await askText("「"+c.name+"」の新しい名前（既存のカード名にすると統合されます）",c.name);if(n&&n.trim()&&n.trim()!==c.name)await recard(c.name,n.trim());},"sm"),
    btn("削除",async()=>{if(await askConfirm("カード名「"+c.name+"」を、すべてのポイントから外しますか？","外す",true))await recard(c.name,null);},"sm danger")))));
  m.append(h("h2",{},"Googleドライブで同期"));
  m.append(SWBSync.settingsCard());
  m.append(h("h2",{},"バックアップ"));
  const file=h("input",{type:"file",accept:".json,application/json",class:"hide",onchange:e=>{const f=e.target.files[0];e.target.value="";if(f)importJson(f);}});
  m.append(h("div",{class:"card"},h("p",{class:"mute",style:"margin-top:0"},"データはこの端末に保存され、Googleドライブを通じてPCとスマホで同期されます。念のためJSONファイルに書き出して保管できます。"),
    h("div",{class:"row wrap"},
      h("button",{type:"button",class:"btn",disabled:!S.dl||!S.base,onclick:exportJson},"JSONを書き出す"),
      h("button",{type:"button",class:"btn",disabled:!canWrite(),onclick:()=>file.click()},"JSONを読み込む"),file)));
}
async function retag(from,to){
  const jobs=[];
  [["matches",S.matches],["videos",S.videos],["points",S.points]].forEach(([c,l])=>l.forEach(x=>{
    const t=tagsOf(x);if(!t.includes(from))return;
    const nt=[...new Set(t.map(v=>v===from?to:v).filter(Boolean))];
    jobs.push([c,x.id,nt]);}));
  try{for(const [c,id,nt] of jobs)await colRef(c).doc(id).update({tags:nt});toast("タグを更新しました");}catch(e){toast(errMsg(e));}
}
async function recard(from,to){
  try{
    for(const p of S.points){
      const cs=cardsOf(p);if(!cs.includes(from))continue;
      await colRef("points").doc(p.id).update({cards:[...new Set(cs.map(v=>v===from?to:v).filter(Boolean))]});
    }
    const docs=S.cards.filter(c=>c.name===from);
    const hasTo=to&&S.cards.some(c=>c.name===to);
    for(const c of docs){
      if(to&&!hasTo&&c===docs[0])await colRef("cards").doc(c.id).update({name:to});
      else await colRef("cards").doc(c.id).delete();
    }
    toast("カード名を更新しました");
  }catch(e){toast(errMsg(e));}
}
async function exportJson(){
  const data={app:"swb-memo",version:1,exportedAt:new Date().toISOString()};
  COLS.forEach(c=>{data[c]=S[c];});
  try{await S.dl.save({filename:"swb-memo-"+today()+".json",data:JSON.stringify(data,null,2)});toast("書き出しました");}
  catch(e){if(!e||e.code!=="declined")toast("書き出しに失敗しました"+(e&&e.code?"（"+e.code+"）":""));}
}
const validId=s=>typeof s==="string"&&/^[A-Za-z0-9_.~:@+-]{1,100}$/.test(s)&&s!=="."&&s!=="..";
async function importJson(file){
  let obj;
  try{obj=JSON.parse(await file.text());}catch(e){toast("JSONとして読み込めませんでした");return;}
  if(!obj||obj.app!=="swb-memo"){toast("このアプリのバックアップではありません");return;}
  const arr=c=>Array.isArray(obj[c])?obj[c].filter(x=>x&&typeof x==="object"):[];
  const n=COLS.map(c=>arr(c).length);
  if(!n.some(v=>v>0)){toast("読み込めるデータがありません");return;}
  if(!await askConfirm("デッキ"+n[0]+"件・対戦"+n[1]+"件・動画"+n[2]+"件・ポイント"+n[3]+"件を読み込みます。\n同じIDのデータは上書きされます。","読み込む"))return;
  const map={decks:{},matches:{},videos:{}};
  const newId=(c,old)=>{if(map[c][old]!==undefined)return map[c][old];const id=validId(old)?old:colRef(c).doc().id;map[c][old]=id;return id;};
  const rid=(c,old)=>old?newId(c,old):old;
  try{
    let done=0;const total=n.reduce((a,b)=>a+b,0);
    for(const it of arr("sets")){const {id,...r}=it;if(validId(id)){await colRef("sets").doc(id).set(r);}done++;}
    for(const it of arr("cards")){const {id,...r}=it;if(validId(id)){await colRef("cards").doc(id).set(r);}done++;}
    for(const it of arr("decks")){const {id,...r}=it;await colRef("decks").doc(newId("decks",id)).set(r);done++;}
    for(const c of ["matches","videos"])for(const it of arr(c)){const {id,...r}=it;
      r.myDeckId=rid("decks",r.myDeckId);r.oppDeckId=rid("decks",r.oppDeckId);
      await colRef(c).doc(newId(c,id)).set(r);done++;}
    for(const it of arr("points")){const {id,...r}=it;
      const sc=r.sourceType==="video"?"videos":"matches";
      r.sourceId=rid(sc,r.sourceId);r.myDeckId=rid("decks",r.myDeckId);r.oppDeckId=rid("decks",r.oppDeckId);
      await colRef("points").doc(validId(id)?id:undefined).set(r);done++;}
    toast("読み込みました（"+done+"/"+total+"件）");
  }catch(e){toast("読み込み中にエラー"+(e&&e.code?"（"+e.code+"）":""));}
}

/* ---------- 編集画面 ---------- */
/* ---------- 書き出し・取り込み ---------- */
function questionsText(){
  const list=S.points.filter(isOpen);
  const g={};
  list.forEach(p=>{const k=p.sourceType+"/"+p.sourceId;(g[k]=g[k]||[]).push(p);});
  const groups=Object.values(g).sort((a,b)=>String(b[0].date||"").localeCompare(String(a[0].date||"")));
  const side=(c,d)=>(c||"?")+(d?"／"+deckLabel(d):"");
  const out=["【未解決の疑問】"+today()+" 現在 "+list.length+"件",""];
  groups.forEach(ps=>{
    const p0=ps[0],v=p0.sourceType==="video";
    out.push("■ "+(p0.date||"")+" "+(v?"動画":"対戦")+" "+setLabel(setOf(p0))+" "+side(p0.myClass,p0.myDeckId)+" vs "+side(p0.oppClass,p0.oppDeckId));
    ps.slice().sort((a,b)=>(a.order||0)-(b.order||0)).forEach(p=>{
      const one=x=>String(x||"").replace(/\s*\n\s*/g," ");
      const ph=turnLabel(p.turn);
      const main=[p.note,p.situation].filter(Boolean).map(one).join(" / ");
      out.push("・"+(ph?"［"+ph+"］":"")+main+(cardsOf(p).length?"（カード: "+cardsOf(p).join("、")+"）":""));
      /* 空欄でも書き込めるよう、見出しは常に出す */
      out.push("　"+(v?"配信者の操作":"自分の選択")+"："+one(p.choice));
      out.push("　"+(v?"自分ならどうする":"別の選択肢")+"："+one(p.alternative));
      out.push("　結論・学び："+one(p.conclusion));
    });
    out.push("");
  });
  if(!list.length)out.push("未解決の疑問はありません。");
  return out.join("\n").trim()+"\n";
}
function openExportQuestions(){
  const text=questionsText();
  modal(close=>{
    const ta=h("textarea",{rows:12,readonly:true,value:text,style:"font-size:14px"});
    return [h("p",{},"未解決の疑問を書き出します。コピーしてメモ帳などに貼れます。"),ta,
      h("div",{class:"row wrap"},
        btn("コピー",async()=>{try{await navigator.clipboard.writeText(text);toast("コピーしました");}catch(e){ta.focus();ta.select();toast("選択しました。長押し/Ctrl+Cでコピーしてください");}},"sm"),
        S.dl?btn("ファイルに保存",async()=>{try{await S.dl.save({filename:"swb-questions-"+today()+".txt",data:text});toast("書き出しました");}catch(e){if(!e||e.code!=="declined")toast("書き出しに失敗しました");}},"sm"):null,
        h("span",{class:"sp"}),btn("閉じる",()=>close(null),"pri"))];
  });
}
function localParse(text,kinds){
  const alias={"疑問":"疑問","癖":"癖・ミス","ミス":"癖・ミス","癖・ミス":"癖・ミス","使いどころ":"カードの使いどころ","カードの使いどころ":"カードの使いどころ","勝ち筋":"勝ち筋","脅威":"相手の脅威","相手の脅威":"相手の脅威","配信者との差":"配信者との差"};
  const out=[];
  text.split(/\n+/).map(l=>l.replace(/^[\s\-・*•　]+/,"").trim()).filter(Boolean).forEach(l=>{
    const fm=l.match(/^(自分の選択|配信者の操作|選択|別の選択肢|自分ならどうする|結論・学び|結論)\s*[:：]\s*(.*)$/);
    if(fm){const last=out[out.length-1];const key=/選択$|操作$|^選択/.test(fm[1])&&!/別/.test(fm[1])?"choice":/別|自分なら/.test(fm[1])?"alternative":"conclusion";
      if(last&&fm[2].trim())last[key]=fm[2].trim();return null;}
    let kind="疑問";const m=l.match(/^(疑問|癖・ミス|癖|ミス|カードの使いどころ|使いどころ|勝ち筋|相手の脅威|脅威|配信者との差)\s*[:：]\s*(.*)$/);
    if(m){kind=alias[m[1]];l=m[2];}
    const ph=l.match(/^［(.+?)］/);let turn="";
    if(ph){const f2=TURNS.find(x=>x[1]===ph[1]);if(f2)turn=f2[0];l=l.replace(/^［.+?］\s*/,"");}
    let cards=[];const cm=l.match(/[（(]カード[:：]\s*(.+?)[）)]\s*$/);
    if(cm){cards=cm[1].split(/[、,，]/).map(x=>x.trim()).filter(Boolean);l=l.replace(cm[0],"").trim();}
    out.push({kind:kinds.includes(kind)?kind:"疑問",turn,note:l,cards});
  });
  return out;
}
function normParsed(list,kinds){
  return (Array.isArray(list)?list:[]).map(x=>{
    if(!x||typeof x!=="object")return null;
    const str=v=>typeof v==="string"?v.trim():"";
    const kind=kinds.includes(x.kind)?x.kind:"疑問";
    const full=isFull(kind);
    const main=str(x.note)||str(x.situation);
    const p={kind,turn:normTurn(x.phase!=null?x.phase:x.turn),note:"",situation:"",choice:"",alternative:"",conclusion:"",
      cards:[...new Set((Array.isArray(x.cards)?x.cards:[]).map(str).filter(Boolean))].slice(0,10)};
    if(full){p.situation=main;p.choice=str(x.choice);p.alternative=str(x.alternative);p.conclusion=str(x.conclusion);}
    else p.note=main;
    return (p.note||p.situation||p.choice||p.alternative||p.conclusion||p.cards.length)?p:null;
  }).filter(Boolean);
}
function openImportNotes(){
  if(!canWrite()){toast("保存機能が使えないため取り込めません");return;}
  let type="match",busy=false,ctl=null;
  modal(close=>{
    const ta=h("textarea",{rows:10,placeholder:"メモ帳に書いた内容を貼り付けてください。\n例:\n・ランペイジはマリガンでキープするのか？\n・怪腕はもっときつい盤面に打ちたい\n・セザールがつくと面倒",style:"font-size:15px"});
    const typeBox=h("div");
    const err=h("div",{class:"banner err hide"});
    const kinds=()=>(type==="match"?KINDS_M:KINDS_V).filter(k=>k!==BIG);
    const drawType=()=>typeBox.replaceChildren(seg([["match","対戦メモにする"],["video","動画メモにする"]],type,v=>{type=v;drawType();}));
    drawType();
    const go=h("button",{type:"button",class:"btn pri",onclick:run},S.sample?"取り込む（Claudeで分類）":"取り込む");
    async function run(){
      const text=ta.value.trim();if(!text){toast("貼り付ける内容がありません");return;}
      if(busy)return;busy=true;go.disabled=true;err.classList.add("hide");
      let pts=[];
      try{
        if(S.sample){
          ctl=new AbortController();go.textContent="分類中…";
          const names=allCards().slice(0,150).map(c=>c.name);
          const prompt="あなたはカードゲーム「シャドウバース ワールズビヨンド」のプレイメモを整理するアシスタントです。以下はプレイヤー本人がメモ帳に書いた生のメモです。内容を気づき1件ずつに分け、JSONで返してください。\n\n"+
            "種類(kind)は次のいずれか: "+kinds().join("、")+"\n"+
            "- 疑問: 答えが出ていない判断（どちらにすべきか分からない等）\n- 癖・ミス: 繰り返しやりがちなミス\n- カードの使いどころ: 自分のカードをいつ使うか\n- 勝ち筋: 勝ちパターンと必要なパーツ\n- 相手の脅威: 相手のカードの警戒・読み\n"+(type==="video"?"- 配信者との差: 配信者の操作と自分の違い\n":"")+
            "区切り(phase)は次のいずれか。分からなければ空文字: m(マリガン) / early(序盤・進化前) / mid(中盤・黄進化) / late(終盤・紫進化) / end(エンドゲーム)\n"+
            "ルール:\n- 「自分の選択：」「別の選択肢：」「結論・学び：」（動画は「配信者の操作：」「自分ならどうする：」）の見出しが付いた行は、直前の気づきの choice / alternative / conclusion に入れる。見出しだけで中身が空なら空文字のままにする\n- 書かれていないことを推測で足さない。元の言い回しをなるべく残して短く整える\n- note に気づき本文を入れる。kindが疑問のときは note に疑問の内容を入れ、choice(自分の選択)・alternative(別の選択肢)・conclusion(結論)は、メモに明記されている場合だけ入れる\n- cards にはメモに出てくるカード名を入れる。登録済みのカード名と同じカードなら、その表記に合わせる\n- 登録済みカード名: "+JSON.stringify(names)+"\n\n"+
            "出力はJSONのみ: {\"points\":[{\"kind\":\"\",\"phase\":\"\",\"note\":\"\",\"choice\":\"\",\"alternative\":\"\",\"conclusion\":\"\",\"cards\":[]}]}\n\nメモ:\n"+text.slice(0,8000);
          const r=await S.sample.json(prompt,{signal:ctl.signal});
          pts=normParsed(r&&r.points,kinds());
        }else pts=normParsed(localParse(text,kinds()),kinds());
      }catch(e){
        if(!e||e.code!=="cancelled"){err.textContent=S.sample?sampleErrMsg(e).replace("要約","取り込み"):"取り込めませんでした";err.classList.remove("hide");}
        busy=false;go.disabled=false;go.textContent="取り込む（Claudeで分類）";return;}
      busy=false;
      if(!pts.length){err.textContent="気づきを読み取れませんでした。書き方を変えて試してください。";err.classList.remove("hide");go.disabled=false;go.textContent=S.sample?"取り込む（Claudeで分類）":"取り込む";return;}
      close(null);
      openEditor(type,null,null,{points:pts});
      toast(pts.length+"件を取り込みました。内容を確認して保存してください");
    }
    return [h("p",{style:"font-weight:600"},"メモ帳から取り込み"),
      h("p",{class:"mute",style:"margin-bottom:8px"},S.sample?"貼り付けた文章を、Claudeに気づきへ分けてもらいます（指示文をコピーしてClaudeに貼り、返事を貼り戻します）。結果は編集画面で確認・修正してから保存します。":"1行を1件の気づきとして取り込みます。行頭に「癖：」「勝ち筋：」「脅威：」「使いどころ：」と書くと種類が決まります（なければ疑問）。"),
      ta,h("div",{style:"margin-top:8px"},typeBox),err,
      h("div",{class:"row"},btn("キャンセル",()=>{if(ctl)ctl.abort();close(null);}),go)];
  });
}

/* ---------- 下書き（この端末のブラウザに自動保存） ---------- */
const draftPrefix=()=>"swbdraft:"+(S.uid||"shared")+":";
const draftKey=(type,id)=>draftPrefix()+type+":"+(id||"new");
function loadDraft(k){try{const r=localStorage.getItem(k);const v=r?JSON.parse(r):null;return v&&v.d&&Array.isArray(v.pts)?v:null;}catch(e){return null;}}
function clearDraft(k){try{localStorage.removeItem(k);}catch(e){}}
function listDrafts(){
  const out=[];
  try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);
    if(k&&k.startsWith(draftPrefix())){const v=loadDraft(k);if(v)out.push([k,v]);}}}catch(e){}
  return out.sort((a,b)=>(b[1].savedAt||0)-(a[1].savedAt||0));
}
const fmtTime=t=>{const d=new Date(t||0);return (d.getMonth()+1)+"/"+d.getDate()+" "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");};
window.flushDrafts=()=>{window.dispatchEvent(new Event("pagehide"));};
function openEditor(type,id,focusPid,seed){
  if(!canWrite()){toast("保存機能が使えないため編集できません");return;}
  const k=draftKey(type,id);const dr=loadDraft(k);
  if(!dr||(seed&&seed.points)){openEditor2(type,id,focusPid,seed,null);return;}
  if(seed&&seed.restore){openEditor2(type,id,focusPid,null,dr);return;}
  const list=type==="match"?S.matches:S.videos;const ex=id?list.find(x=>x.id===id):null;
  const stale=ex&&(ex.updatedAt||0)!==(dr.baseUpdated||0);
  modal(close=>[h("p",{},"この端末に、保存されていない下書き（"+fmtTime(dr.savedAt)+"）があります。復元しますか？"+(stale?"\n※この下書きのあとにメモが更新されています。復元して保存すると上書きされます。":"")),
    h("div",{class:"row"},btn("破棄して開く",()=>close("discard")),btn("復元する",()=>close("restore"),"pri"))]).then(v=>{
    if(v==="restore")openEditor2(type,id,focusPid,null,dr);
    else if(v==="discard"){clearDraft(k);openEditor2(type,id,focusPid,null,null);}
  });
}
function openEditor2(type,id,focusPid,seed,draft){
  if(!canWrite()){toast("保存機能が使えないため編集できません");return;}
  const list=type==="match"?S.matches:S.videos;
  const existing=id?list.find(x=>x.id===id):null;
  const isM=type==="match";
  const dkey=draftKey(type,id);
  const newRefId=existing?null:colRef(isM?"matches":"videos").doc().id;
  const d=existing?clone(existing):{set:defaultSet(),date:today(),myClass:"",myDeckId:"",oppClass:"",oppDeckId:"",first:"",flow:"",reflection:"",title:"",streamer:"",memo:"",tags:[]};
  d.tags=tagsOf(d).slice();
  d.set=setOf(d);
  d.myDeckNew="";d.oppDeckNew="";
  if(!existing&&isM){const df=defaults();
    if(df.myClass)d.myClass=df.myClass;
    const dk=deckById(df.myDeckId);
    if(dk&&setOf(dk)===d.set&&(!d.myClass||dk.class===d.myClass)){d.myDeckId=dk.id;d.myClass=dk.class;}}
  d.turns=normTurns(d.turns);
  d.images=imgsOf(d).slice();
  const pts=existing?S.points.filter(p=>p.sourceType===type&&p.sourceId===id).sort((a,b)=>(a.order||0)-(b.order||0)||(a.createdAt||0)-(b.createdAt||0)).map(p=>Object.assign(clone(p),{tags:tagsOf(p).slice(),cards:cardsOf(p).slice(),images:imgsOf(p).slice(),turn:normTurn(p.turn),note:p.note||""})):[];
  const openSet=new Set();
  const removed=[];
  if(seed&&Array.isArray(seed.points))seed.points.forEach(sp=>{
    pts.push(Object.assign({id:colRef("points").doc().id,_old:false,kind:"疑問",scope:"general",turn:"",note:"",cards:[],count:1,lastAt:"",situation:"",choice:"",alternative:"",conclusion:"",status:"未解決",tags:[],images:[],createdAt:Date.now()},sp));
    if(sp.turn)openSet.add(sp.turn);});
  let dirty=!!(seed&&seed.points&&seed.points.length),saving=false;
  let dt=null;
  function writeDraft(){
    clearTimeout(dt);if(!dirty)return;
    try{localStorage.setItem(dkey,JSON.stringify({v:1,type,id:id||"",savedAt:Date.now(),baseUpdated:existing?(existing.updatedAt||0):0,d,pts,removed}));}catch(e){}
  }
  const mark=()=>{dirty=true;clearTimeout(dt);dt=setTimeout(writeDraft,500);};
  const onHide=()=>{if(document.visibilityState==="hidden")writeDraft();};
  document.addEventListener("visibilitychange",onHide);window.addEventListener("pagehide",writeDraft);
  if(draft){
    Object.assign(d,draft.d);
    pts.length=0;draft.pts.forEach(p=>pts.push(p));
    removed.length=0;(draft.removed||[]).forEach(r=>removed.push(r));
    pts.forEach(p=>{if(p.turn)openSet.add(p.turn);});
    dirty=true;
  }

  const sheet=h("div",{class:"sheet",role:"dialog","aria-modal":"true"});
  const inner=h("div",{class:"in"});
  sheet.append(inner);
  sheet.addEventListener("input",mark);sheet.addEventListener("change",mark);

  async function closeSheet(force){
    if(!force&&dirty&&!await askConfirm("保存していない変更があります。破棄しますか？","破棄する",true))return;
    document.removeEventListener("keydown",onKey);
    document.removeEventListener("visibilitychange",onHide);window.removeEventListener("pagehide",writeDraft);
    clearTimeout(dt);clearDraft(dkey);
    sheet.remove();document.body.style.overflow="";renderMain();
  }
  function onKey(e){if(e.key==="Escape"&&!document.querySelector(".modalbg"))closeSheet();}
  document.addEventListener("keydown",onKey);

  function ta(key,rows,ph){return h("textarea",{rows,placeholder:ph||"",value:d[key]||"",oninput:e=>{d[key]=e.target.value;}});}
  function field(label,el){return h("label",{class:"f"},h("span",{class:"lb"},label),el);}
  const pickers=[];
  function sidePicker(label,pre){
    const cK=pre+"Class",dK=pre+"DeckId",nK=pre+"DeckNew";
    const deckWrap=h("div");
    const newIn=h("input",{type:"text",placeholder:"新しいデッキ名（例: 超越ウィッチ）",oninput:e=>{d[nK]=e.target.value;}});
    function drawDeck(){
      const s=sel([["","（デッキ未選択）"],...deckOptions(d[cK],d.set),["__new__","＋ 新しいデッキを登録"]],d[dK],v=>{d[dK]=v;newIn.classList.toggle("hide",v!=="__new__");});
      deckWrap.replaceChildren(s,newIn);
      newIn.classList.toggle("hide",d[dK]!=="__new__");
    }
    const cs=sel([["","（クラス未選択）"],...CLASSES.map(c=>[c,c])],d[cK],v=>{
      d[cK]=v;const dk=deckById(d[dK]);if(d[dK]!=="__new__"&&(!dk||dk.class!==v||setOf(dk)!==d.set))d[dK]="";drawDeck();});
    drawDeck();
    const wrap=h("div",{class:"f"},h("span",{class:"lb"},label),h("div",{class:"grid"},cs,deckWrap));
    wrap._pre=pre;wrap._redraw=drawDeck;pickers.push(wrap);
    return wrap;
  }
  const ptBox=h("div");
  function turnFrame(k,l){
    const t=d.turns[k]||(d.turns[k]={flow:"",refl:""});
    t.imgs=Array.isArray(t.imgs)?t.imgs.filter(validBlob):[];
    const legacy=!!(t.flow||t.refl||t.imgs.length);
    const ib=legacy?imageField(t.imgs,mark):null;
    const mine=pts.filter(p=>p.turn===k);
    let first=openSet.has(k);
    const det=h("details",{class:"card tf",open:openSet.has(k),ontoggle:()=>{
      if(det.open)openSet.add(k);else openSet.delete(k);
      if(first){first=false;return;}
      if(det.open&&!pts.some(p=>p.turn===k))addPoint(k,true);}},
      h("summary",{},h("b",{},l),legacy?h("span",{class:"badge",style:"margin-left:8px"},"展開・反省あり"):null,
        mine.length?h("span",{class:"badge warn",style:"margin-left:6px"},"気づき "+mine.length):null),
      legacy?field(isM?"展開（以前の記入）":"展開（配信者の動き・以前の記入）",h("textarea",{rows:3,value:t.flow||"",oninput:e=>{t.flow=e.target.value;}})):null,
      legacy?field(isM?"反省（以前の記入）":"気づき・自分との違い（以前の記入）",h("textarea",{rows:2,value:t.refl||"",oninput:e=>{t.refl=e.target.value;}})):null,
      ib?h("div",{class:"f"},h("span",{class:"lb"},"スクリーンショット（以前の記入）"),ib):null,
      mine.map((p,n)=>pointEditor(p,n)),
      btn("＋ 気づきをもう1件追加",()=>addPoint(k),"sm"));
    withPaste(det,ib);
    return det;
  }
    const looseBox=h("div");
  const kinds=isM?KINDS_M:KINDS_V;
  function drawPts(){
    const loose=pts.filter(p=>!p.turn);
    looseBox.replaceChildren(
      h("div",{class:"row",style:"margin-top:12px"},h("b",{class:"sp"},"気づき（全体）"+(loose.length?" "+loose.length+"件":""))),
      ...loose.map((p,n)=>pointEditor(p,n)),
      h("button",{type:"button",class:"btn pri",style:"width:100%;margin:6px 0",onclick:()=>addPoint("")},"＋ 気づきを追加"));
    ptBox.replaceChildren(...TURNS.map(([k,l])=>turnFrame(k,l)));
  }
  function pointEditor(p,n){
    const v=!isM,full=isFull(p.kind);
    const ptf=(label,key,rows)=>field(label,h("textarea",{rows,value:p[key]||"",oninput:e=>{p[key]=e.target.value;}}));
    const ib=imageField(p.images,mark);
    const usable=p.turn?kinds.filter(k=>k!==BIG):kinds;
    const opts=usable.includes(p.kind)?usable:[...usable,p.kind];
    const kindRow=h("div",{class:"chips kinds",role:"group","aria-label":"種類"},opts.map(k=>h("button",{type:"button",class:"chip"+(k===p.kind?" on":""),"aria-pressed":k===p.kind?"true":"false",onclick:()=>{
      if(k===p.kind)return;
      if(isFull(k)&&!isFull(p.kind)&&p.note&&!p.situation){p.situation=p.note;p.note="";}
      else if(!isFull(k)&&isFull(p.kind)&&!p.note&&p.situation&&!p.choice&&!p.alternative&&!p.conclusion){p.note=p.situation;p.situation="";}
      p.kind=k;S.lastKind=k;mark();drawPts();focusPoint(p.id);}},k)));
    const habit=p.kind==="癖・ミス"?h("div",{class:"row wrap",style:"margin:8px 0"},
      h("span",{},"回数 "+cnt(p)+"回"+(p.lastAt?"（最終 "+p.lastAt+"）":"")),h("span",{class:"sp"}),
      btn("またやった",()=>{p.count=cnt(p)+1;p.lastAt=today();mark();drawPts();},"sm"),
      cnt(p)>1?btn("−1",()=>{p.count=cnt(p)-1;mark();drawPts();},"sm"):null):null;
    const card=h("div",{class:"card pt","data-pid":p.id},
      h("div",{class:"row"},h("b",{class:"sp"},"気づき "+(n+1)),btn("削除",()=>{if(p._old)removed.push(p.id);pts.splice(pts.indexOf(p),1);mark();drawPts();},"sm danger")),
      kindRow,
      full?[ptf("場面・盤面","situation",3),
        ptf(v?"配信者の操作":"自分の選択","choice",3),
        ptf(v?"自分ならどうする／違い":"別の選択肢（こうすればよかった等）","alternative",3),
        ptf("結論・学び","conclusion",3)]
        :p.kind===BIG?[...BIG_FIELDS.map(([k,l])=>field(l,h("textarea",{rows:2,"data-big":k,value:(p.big&&p.big[k])||"",oninput:e=>{(p.big=p.big||{})[k]=e.target.value;}}))),ptf("備考","note",2)]
        :ptf("一言メモ","note",2),
      h("div",{class:"f"},h("span",{class:"lb"},"カード名（任意）"),cardEditor(p.cards,mark)),
      field("範囲",seg(SCOPES,scopeOf(p),x=>{p.scope=x;mark();drawPts();})),
      scopeOf(p)==="matchup"?h("div",{class:"mute",style:"margin:-4px 0 8px"},d.oppClass?"相手クラス「"+d.oppClass+"」向けの気づきとして記録します。":"このメモの「相手クラス」を選ぶと、その相手向けとして記録されます。"):null,
      habit,
      p.kind==="疑問"?field("状態",seg(STATUSES.map(s=>[s,s]),p.status,x=>{p.status=x;mark();drawPts();})):null,
      p.kind===BIG&&!p.turn?null:field("区切り",sel([["","全体"],...TURNS],p.turn||"",x=>{p.turn=x;if(x)openSet.add(x);mark();drawPts();})),
      ib?h("div",{class:"f"},h("span",{class:"lb"},"スクリーンショット"),ib):null,
      h("div",{class:"f"},h("span",{class:"lb"},"タグ"),tagEditor(p.tags,mark)));
    withPaste(card,ib);
    return card;
  }
  function focusPoint(pid){
    const el=sheet.querySelector('[data-pid="'+pid+'"]');if(!el)return;
    const t=el.querySelector("textarea");
    if(t){try{t.focus({preventScroll:true});}catch(e){t.focus();}}
    el.scrollIntoView({behavior:"smooth",block:"nearest"});
  }
  function addPoint(turnKey,silent){
    const k=kinds.includes(S.lastKind)&&!(turnKey&&S.lastKind===BIG)?S.lastKind:kinds[0];
    const np={id:colRef("points").doc().id,_old:false,kind:k,scope:"general",turn:turnKey||"",note:"",cards:[],count:1,lastAt:"",situation:"",choice:"",alternative:"",conclusion:"",status:"未解決",tags:[],images:[],createdAt:Date.now()};
    pts.push(np);if(turnKey)openSet.add(turnKey);
    if(!silent)mark();drawPts();focusPoint(np.id);
  }
  pts.forEach(p=>{if(p._old===undefined)p._old=true;});
  if(focusPid){const fp=pts.find(p=>p.id===focusPid);if(fp&&fp.turn)openSet.add(fp.turn);}

  async function resolveDeck(pre){
    const cls=d[pre+"Class"],did=d[pre+"DeckId"];
    if(did!=="__new__")return did||"";
    const name=(d[pre+"DeckNew"]||"").trim();
    if(!name)return "";
    if(!cls)throw {code:"クラスを選んでからデッキを登録してください",user:true};
    const found=S.decks.find(x=>x.class===cls&&x.name===name&&setOf(x)===d.set);
    if(found)return found.id;
    const ref=colRef("decks").doc();
    await ref.set({class:cls,name,set:d.set,createdAt:Date.now()});
    S.decks.push({id:ref.id,class:cls,name,set:d.set,createdAt:Date.now()});
    return ref.id;
  }
  const saveBtn=h("button",{type:"button",class:"btn pri",onclick:save},"保存");
  async function save(){
    if(saving)return;
    saving=true;saveBtn.disabled=true;
    try{
      await Promise.race([persist(),new Promise((_,rej)=>setTimeout(()=>rej({user:true,code:"保存に時間がかかっています。内容は下書きとして残してあります。もう一度「保存」を押してください"}),15000))]);
      dirty=false;toast("保存しました");closeSheet(true);
    }catch(e){writeDraft();toast(e&&e.user?e.code:errMsg(e));saving=false;saveBtn.disabled=false;}
  }
  async function persist(){
    {
      const myDeckId=await resolveDeck("my"),oppDeckId=await resolveDeck("opp");
      const now=Date.now(),col=isM?"matches":"videos";
      const ref=colRef(col).doc(existing?id:newRefId);
      const doc={set:d.set,date:d.date||today(),myClass:d.myClass||"",myDeckId,oppClass:d.oppClass||"",oppDeckId,tags:d.tags,
        createdAt:existing?(existing.createdAt||now):now,updatedAt:now};
      if(isM){doc.first=d.first||"";doc.flow=d.flow||"";doc.reflection=d.reflection||"";}
      else{doc.title=d.title||"";doc.streamer=d.streamer||"";doc.memo=d.memo||"";}
      const tr={};for(const [k] of TURNS){const t=d.turns[k];if(t&&((t.flow||"").trim()||(t.refl||"").trim()||(t.imgs||[]).length))tr[k]={flow:t.flow||"",refl:t.refl||"",imgs:t.imgs||[]};}
      doc.turns=tr;doc.images=d.images;
      await ref.set(doc);
      let order=0;
      for(const p of pts){
        if(![p.note,...bigVals(p),p.situation,p.choice,p.alternative,p.conclusion].join("").trim()&&!(p.images||[]).length&&!(p.cards||[]).length){if(p._old)removed.push(p.id);continue;}
        const habit=p.kind==="癖・ミス";
        for(const c of (p.cards||[])){if(!S.cards.some(x=>x.name===c)){const cr=colRef("cards").doc();S.cards.push({id:cr.id,name:c});await cr.set({name:c,createdAt:now});}}
        await colRef("points").doc(p.id).set({sourceType:type,sourceId:ref.id,kind:p.kind,scope:scopeOf(p),turn:p.turn||"",note:p.note||"",big:p.big||{},cards:p.cards||[],
          count:habit?cnt(p):0,lastAt:habit?(p.lastAt||doc.date):"",
          situation:p.situation||"",choice:p.choice||"",
          alternative:p.alternative||"",conclusion:p.conclusion||"",status:p.status||"未解決",tags:p.tags,images:p.images||[],
          set:doc.set,date:doc.date,myClass:doc.myClass,myDeckId,oppClass:doc.oppClass,oppDeckId,order:order++,
          createdAt:p.createdAt||now,updatedAt:now});
      }
      for(const rid2 of removed)await colRef("points").doc(rid2).delete();
      clearDraft(dkey);
    }
  }
  async function del(){
    if(!await askConfirm("このメモと、紐づくポイント"+pts.length+"件を削除します。元に戻せません。","削除する",true))return;
    try{
      for(const p of pts)if(p._old)await colRef("points").doc(p.id).delete();
      for(const rid2 of removed)await colRef("points").doc(rid2).delete();
      await colRef(isM?"matches":"videos").doc(id).delete();
      toast("削除しました");closeSheet(true);
    }catch(e){toast("削除に失敗しました"+(e&&e.code?"（"+e.code+"）":""));}
  }

  inner.append(
    h("div",{class:"bar"},btn("← 戻る",()=>closeSheet(),"sm"),h("b",{},(existing?"編集: ":"新規: ")+(isM?"対戦メモ":"動画メモ")),saveBtn),
    looseBox,
    field(isM?"日付":"視聴日",h("input",{type:"date",value:d.date,oninput:e=>{d.date=e.target.value;}})),
    field("弾",sel(setOpts(),String(d.set),v=>{
      d.set=Number(v);
      for(const pre of ["my","opp"]){const dk=deckById(d[pre+"DeckId"]);if(d[pre+"DeckId"]!=="__new__"&&(!dk||setOf(dk)!==d.set))d[pre+"DeckId"]="";}
      pickers.forEach(p=>p._redraw());mark();})));
  if(!isM)inner.append(field("動画タイトル（任意）",h("input",{type:"text",value:d.title||"",oninput:e=>{d.title=e.target.value;}})),
    field("配信者（任意）",h("input",{type:"text",value:d.streamer||"",oninput:e=>{d.streamer=e.target.value;}})));
  inner.append(sidePicker(isM?"自分のクラス／デッキ":"配信者のクラス／デッキ","my"),sidePicker("相手のクラス／デッキ","opp"));
  if(isM)inner.append(field("先攻・後攻（任意）",sel([["","未記入"],["先攻","先攻"],["後攻","後攻"]],d.first,v=>{d.first=v;})));
  else{const ibv=imageField(d.images,mark);
    const vbox=h("div",{},field("動画全体のメモ",ta("memo",6,"気になった点、取り入れたいこと など")),ibv?h("div",{class:"f"},h("span",{class:"lb"},"スクリーンショット"),ibv):null);
    withPaste(vbox,ibv);inner.append(vbox);}
  inner.append(h("div",{class:"f"},h("span",{class:"lb"},"タグ"),tagEditor(d.tags,mark)),
    h("h2",{},"場面ごとの気づき（開くとすぐ書けます）"),ptBox,
    isM?(()=>{const ibm=imageField(d.images,mark);
      const box=h("div",{},h("h2",{},"全体のメモ"),field("全体の展開（補足）",ta("flow",3)),field("全体の反省・勝敗の分かれ目",ta("reflection",4)),ibm?h("div",{class:"f"},h("span",{class:"lb"},"スクリーンショット"),ibm):null);
      withPaste(box,ibm);return box;})():null,
    existing?h("div",{style:"margin-top:30px"},btn("このメモを削除",del,"danger")):null);
  drawPts();
  document.body.append(sheet);document.body.style.overflow="hidden";
  sheet.scrollTop=0;
  if(focusPid)requestAnimationFrame(()=>{const el=sheet.querySelector('[data-pid="'+focusPid+'"]');if(el)el.scrollIntoView({block:"center"});});
}

/* ---------- 起動 ---------- */
async function init(){
  renderNav();renderMain();
  try{if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});}catch(e){}
  const use=async n=>{try{return typeof claude!=="undefined"?await claude.use(n):null;}catch(e){return null;}};
  S.db=await use("db");
  const user=await use("user");
  try{S.uid=user?await user.id():null;}catch(e){S.uid=null;}
  S.dl=await use("downloads");S.assets=await use("assets");S.sample=await use("sample");
  if(!S.db){
    S.err="この端末の保存領域を使えません。ブラウザの設定を確認してください。";
    renderMain();return;
  }
  if(S.uid){S.base="data/users/"+S.uid+"/app";}
  else{S.base="memo/app";S.shared=true;}
  renderMain();
  subscribe();
}
init();
