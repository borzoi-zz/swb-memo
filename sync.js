/* Googleドライブとの同期。TODOアプリと同じ方式（アプリ専用領域・ページごとログインへ移動して戻る）。
   クライアントIDとログイン情報は、同じ公開元のTODOアプリと共有する。 */
(function(){
"use strict";
const SWB=window.SWB;
const SCOPE="https://www.googleapis.com/auth/drive.appdata",FILE_NAME="swb-memo.json";
const CIDK="todo_client_id",TOK="todo_token",STK="todo_oauth_state";
/* ログインの自動更新: ON=このアプリでログイン済み / OFF=利用者が無効化 / BLOCK=自動では通らなかった（手動ログインまで再試行しない） */
const AUTO="swb_auth_on",OFF="swb_auth_off",BLOCK="swb_auth_block",TRY="swb_auth_try",SILENT="swb_auth_silent",HINT="swb_auth_hint",TAB="swb_auth_tab";
const RETRY_MS=10*60*1000;
const nav={go:(u,silent)=>{if(silent)location.replace(u);else location.href=u;}};
/* クライアントIDをここに書くと端末ごとの入力が不要になる（公開されても問題ない値） */
const DEFAULT_CLIENT_ID="";
const API="https://www.googleapis.com/drive/v3/files",UP="https://www.googleapis.com/upload/drive/v3/files";
const meta=SWB.meta;
let busy=false,again=false,tm=null,errText="";

const get=k=>{try{return localStorage.getItem(k);}catch(e){return null;}};
const put=(k,v)=>{try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,v);return true;}catch(e){return false;}};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const clientId=()=>(get(CIDK)||DEFAULT_CLIENT_ID).trim();
const redirectUri=()=>location.origin+location.pathname.replace(/index\.html$/,"");
function token(){try{const t=JSON.parse(get(TOK)||"null");if(t&&t.exp>Date.now())return t.v;}catch(e){}return null;}

/* ---------- ログイン ---------- */
async function flush(){
  /* ログイン画面へ移る前に、入力中の下書きを端末へ書く（app.js側が用意） */
  try{if(typeof window.flushDrafts==="function")window.flushDrafts();}catch(e){}
}
async function login(silent){
  silent=silent===true;
  if(!clientId()){toast("先にクライアントIDを保存してください");return;}
  if(navigator.onLine===false){status();return;}
  const st=uid()+uid();
  if(!put(STK,st)){errText="この端末に保存できないため、ログインできません";status();return;}
  put(SILENT,silent?st:null);
  await flush();
  const q={client_id:clientId(),redirect_uri:redirectUri(),response_type:"token",scope:SCOPE,state:st,include_granted_scopes:"true"};
  if(silent){q.prompt="none";if(get(HINT))q.login_hint=get(HINT);}
  nav.go("https://accounts.google.com/o/oauth2/v2/auth?"+new URLSearchParams(q),silent);
}
/* 期限が切れていたら、画面操作なしでGoogleへ行って戻る。入力中・編集画面やダイアログを開いている間はしない */
function canRefresh(){
  if(!clientId()||!get(AUTO)||get(OFF)||get(BLOCK)||token())return false;
  if(navigator.onLine===false||document.hidden)return false;
  if(Date.now()-(+get(TRY)||0)<RETRY_MS)return false;
  if(document.querySelector(".sheet,.modalbg"))return false;
  const a=document.activeElement;
  return !(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
}
/* 電波が弱いと onLine=true でも移動に失敗し、アプリが画面ごと消える。先にGoogleへ届くか確かめる */
async function reachable(){
  const c=new AbortController(),k=setTimeout(()=>c.abort(),4000);
  try{await fetch("https://www.googleapis.com/discovery/v1/apis?name=drive",{cache:"no-store",signal:c.signal});return true;}
  catch(e){return false;}finally{clearTimeout(k);}
}
let refreshing=false;
async function maybeRefresh(){
  if(refreshing||!canRefresh())return false;
  refreshing=true;
  try{
    if(!await reachable()||!canRefresh())return false;
    put(TRY,String(Date.now()));
    try{sessionStorage.setItem(TAB,S.tab);}catch(e){}
    await login(true);return true;
  }finally{refreshing=false;}
}
function restoreTab(){
  try{const t=sessionStorage.getItem(TAB);if(t){sessionStorage.removeItem(TAB);S.tab=t;renderMain();}}catch(e){}
}
/* 次の自動更新で同じアカウントを選べるように、ログイン中のメールアドレスを端末にだけ覚える */
async function rememberAccount(){
  if(get(HINT)||!token())return;
  try{const j=await api("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)");if(j&&j.user&&j.user.emailAddress)put(HINT,j.user.emailAddress);}catch(e){}
}
function finishLogin(){
  const p=new URLSearchParams(location.hash.slice(1));
  if(!p.get("state"))return;
  const ok=p.get("state")===get(STK),silent=ok&&get(SILENT)===p.get("state");put(STK,null);put(SILENT,null);
  history.replaceState(null,"",location.pathname);
  if(ok&&p.get("access_token")){
    put(TOK,JSON.stringify({v:p.get("access_token"),exp:Date.now()+((+p.get("expires_in")||3600)-60)*1000}));
    put(AUTO,"1");put(BLOCK,null);put(TRY,null);
  }else if(silent){put(BLOCK,"1");}   /* 自動更新が通らない（再同意が必要など）。ボタンからのログインに任せる */
  else errText="ログインできませんでした"+(p.get("error")?"（"+p.get("error")+"）":"");
}

/* ---------- 状態表示 ---------- */
const hhmm=t=>{const d=new Date(t);return ("0"+d.getHours()).slice(-2)+":"+("0"+d.getMinutes()).slice(-2);};
function statusText(){
  const w=meta.dirty?"（未同期の変更あり）":"";
  if(SWB.saveFailed())return "この端末に保存できません。バックアップを取ってください";
  if(busy)return "同期中…";
  if(navigator.onLine===false)return "オフライン。操作はこの端末に保存されます"+w;
  if(!clientId())return "この端末のみに保存中。同期するには「設定」でクライアントIDを入れてください";
  if(errText)return "同期エラー: "+errText+w;
  if(!token())return (get(BLOCK)?"Googleの確認が必要です。":"同期するには")+"「ログインして同期」を押してください"+w;
  if(meta.dirty)return "未同期の変更あり";
  return meta.lastSync?"Googleドライブと同期済み "+hhmm(meta.lastSync):"未同期";
}
function status(){
  const bar=document.getElementById("syncbar");if(!bar)return;
  bar.replaceChildren();
  const s=document.createElement("span");s.textContent=statusText();s.style.flex="1";
  const b=document.createElement("button");b.type="button";b.className="btn sm";
  b.textContent=clientId()&&!token()?"ログインして同期":"今すぐ同期";
  b.onclick=()=>{if(clientId()&&token())sync();else if(clientId())login();else{S.tab="settings";renderMain();}};
  bar.append(s,b);
  const bn=document.getElementById("sync-state");if(bn)bn.textContent=statusText();
}

/* ---------- Googleドライブ ---------- */
async function api(url,opt,mode){
  opt=opt||{};
  opt.headers=Object.assign({Authorization:"Bearer "+token()},opt.headers);
  const c=new AbortController(),k=setTimeout(()=>c.abort(),mode==="blob"||opt.body instanceof Blob?60000:20000);opt.signal=c.signal;
  try{
    const r=await fetch(url,opt);
    if(r.status===401){put(TOK,null);throw {login:true};}
    if(!r.ok){let m="";try{m=(await r.json()).error.message;}catch(e){}throw {message:"Drive "+r.status+" "+String(m).slice(0,100)};}
    return mode==="blob"?await r.blob():await r.json();
  }finally{clearTimeout(k);}
}
async function findFiles(name){
  const j=await api(API+"?"+new URLSearchParams({spaces:"appDataFolder",q:"name='"+name+"'",orderBy:"createdTime",fields:"files(id,modifiedTime)"}));
  return j.files||[];
}
async function downloadJson(id){
  const j=await api(API+"/"+id+"?alt=media");
  if(!j||j.app!=="swb-memo"||!Array.isArray(j.docs))throw {message:"Driveのファイルを読み取れませんでした"};
  return j;
}
function uploadJson(id,body){
  const json=JSON.stringify(body);
  if(id)return api(UP+"/"+id+"?uploadType=media&fields=id,modifiedTime",{method:"PATCH",headers:{"Content-Type":"application/json"},body:json});
  return multipart({name:FILE_NAME,parents:["appDataFolder"]},"application/json",json);
}
function multipart(metaObj,type,content){
  const b="swb"+uid();
  const body=new Blob(["--"+b+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(metaObj)+"\r\n--"+b+"\r\nContent-Type: "+type+"\r\n\r\n",content,"\r\n--"+b+"--"]);
  return api(UP+"?uploadType=multipart&fields=id,modifiedTime",{method:"POST",headers:{"Content-Type":"multipart/related; boundary="+b},body});
}
async function syncImages(){
  for(const im of SWB.pendingImages()){
    const name="img-"+im.id;
    const ex=await findFiles(name);
    if(!ex.length)await multipart({name,parents:["appDataFolder"]},im.type||"application/octet-stream",im.blob);
    SWB.markUploaded(im.id);
  }
}
async function fetchImage(id){
  if(!clientId()||!token()||navigator.onLine===false)return null;
  const f=(await findFiles("img-"+id))[0];
  return f?await api(API+"/"+f.id+"?alt=media",{},"blob"):null;
}
async function sync(){
  if(busy){again=true;return;}
  if(!clientId()||!token()||navigator.onLine===false){status();return;}
  busy=true;errText="";status();
  try{
    const f=(await findFiles(FILE_NAME))[0];
    if(f&&f.modifiedTime!==meta.lastMod){
      const rem=await downloadJson(f.id);
      const ahead=SWB.mergeRemote(rem.docs);
      meta.lastMod=f.modifiedTime;if(ahead)meta.dirty=true;
      SWB.saveMeta();
    }
    await syncImages();
    if(meta.dirty||(!f&&SWB.count()>0)){
      const v=SWB.version();
      const res=await uploadJson(f&&f.id,{app:"swb-memo",version:3,updatedAt:Date.now(),docs:SWB.exportAll()});
      meta.lastMod=res.modifiedTime||null;
      if(SWB.version()===v)meta.dirty=false;
    }
    meta.lastSync=Date.now();
    put(AUTO,"1");await rememberAccount();
  }catch(e){
    if(!(e&&e.login))errText=(e instanceof TypeError||(e&&e.name==="AbortError"))?"通信できませんでした。後で自動的に再試行します":(e&&e.message)||String(e);
  }
  busy=false;SWB.saveMeta();status();
  if(again){again=false;schedule(500);}
}
/* 同じファイルを上書きするので、保存は最後の変更から5秒後に行う */
function schedule(ms){clearTimeout(tm);tm=setTimeout(sync,ms==null?5000:ms);}

/* ---------- 設定画面 ---------- */
function settingsCard(){
  const inp=h("input",{type:"text",value:clientId(),placeholder:"xxxx.apps.googleusercontent.com",autocomplete:"off",autocapitalize:"off",spellcheck:"false"});
  return h("div",{class:"card"},
    h("p",{class:"mute",style:"margin-top:0"},"同期するとPCとスマホで同じメモを使えます。TODOアプリで設定済みなら、クライアントIDはそのまま使われます。"),
    h("div",{id:"sync-state",class:"mute",style:"margin-bottom:8px"},statusText()),
    h("div",{class:"f"},h("span",{class:"lb"},"GoogleのクライアントID"),inp),
    h("div",{class:"f"},h("span",{class:"lb"},"Googleに登録する「承認済みのリダイレクトURI」"),h("div",{style:"user-select:all;overflow-wrap:anywhere"},redirectUri())),
    h("label",{class:"row",style:"margin:10px 0"},h("input",{type:"checkbox",style:"width:auto",...(get(OFF)?{}:{checked:true}),onchange:e=>{put(OFF,e.target.checked?null:"1");if(e.target.checked){put(BLOCK,null);put(TRY,null);}}}),
      h("span",{},"ログインの期限が切れたら自動で更新する")),
    h("div",{class:"row wrap",style:"justify-content:flex-start"},
      btn("IDを保存",()=>{put(CIDK,inp.value.trim()||null);toast("保存しました");status();renderMain();},"sm"),
      btn(clientId()&&!token()?"ログインして同期":"今すぐ同期",()=>{if(clientId()&&token())sync();else login();},"sm pri")));
}

window.SWBSync={sync,schedule,status,login,settingsCard,fetchImage,maybeRefresh,nav};
SWB.hooks.change=()=>{status();schedule();};
SWB.hooks.status=status;
SWB.hooks.fetchImage=fetchImage;
finishLogin();
const resume=()=>maybeRefresh().then(r=>{if(!r)sync();});
window.addEventListener("online",()=>{status();resume();});
window.addEventListener("offline",status);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)resume();else if(meta.dirty)sync();});
setInterval(()=>{if(!document.hidden)sync();},60000);
/* 画面の描画が終わってから、タブを戻し、必要なら自動でログインを更新する */
SWB.ready.then(()=>{status();setTimeout(()=>{restoreTab();status();resume();},300);});
})();
