/* Googleドライブとの同期。TODOアプリと同じ方式（アプリ専用領域・ページごとログインへ移動して戻る）。
   クライアントIDとログイン情報は、同じ公開元のTODOアプリと共有する。 */
(function(){
"use strict";
const SWB=window.SWB;
const SCOPE="https://www.googleapis.com/auth/drive.appdata",FILE_NAME="swb-memo.json";
const CIDK="todo_client_id",TOK="todo_token",STK="todo_oauth_state";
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
async function login(){
  if(!clientId()){toast("先にクライアントIDを保存してください");return;}
  if(navigator.onLine===false){status();return;}
  const st=uid()+uid();
  if(!put(STK,st)){errText="この端末に保存できないため、ログインできません";status();return;}
  await flush();
  location.href="https://accounts.google.com/o/oauth2/v2/auth?"+new URLSearchParams({client_id:clientId(),redirect_uri:redirectUri(),response_type:"token",scope:SCOPE,state:st,include_granted_scopes:"true"});
}
function finishLogin(){
  const p=new URLSearchParams(location.hash.slice(1));
  if(!p.get("state"))return;
  const ok=p.get("state")===get(STK);put(STK,null);
  history.replaceState(null,"",location.pathname);
  if(ok&&p.get("access_token"))put(TOK,JSON.stringify({v:p.get("access_token"),exp:Date.now()+((+p.get("expires_in")||3600)-60)*1000}));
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
  if(!token())return "同期するには「ログインして同期」を押してください"+w;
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
    h("div",{class:"row wrap",style:"justify-content:flex-start"},
      btn("IDを保存",()=>{put(CIDK,inp.value.trim()||null);toast("保存しました");status();renderMain();},"sm"),
      btn(clientId()&&!token()?"ログインして同期":"今すぐ同期",()=>{if(clientId()&&token())sync();else login();},"sm pri")));
}

window.SWBSync={sync,schedule,status,login,settingsCard,fetchImage};
SWB.hooks.change=()=>{status();schedule();};
SWB.hooks.status=status;
SWB.hooks.fetchImage=fetchImage;
finishLogin();
window.addEventListener("online",()=>{status();sync();});
window.addEventListener("offline",status);
document.addEventListener("visibilitychange",()=>{if(!document.hidden||meta.dirty)sync();});
setInterval(()=>{if(!document.hidden)sync();},60000);
SWB.ready.then(()=>{status();sync();});
})();
