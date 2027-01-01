/* 端末内の保存（IndexedDB）と、画面側から見た「claude」互換の部品。
   画面（app.js）は claude.use("db") などを呼ぶだけで、保存先がClaudeかこの端末かを知らない。 */
(function(){
"use strict";
const DBN="swb-memo",STORE="docs",BLOBS="blobs",META="meta";
const COLS=["decks","matches","videos","points","sets","cards","summaries","settings"];
const PLACEHOLDER="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const validId=s=>typeof s==="string"&&/^[A-Za-z0-9_.~:@+-]{1,100}$/.test(s)&&s!=="."&&s!=="..";
const mem=new Map();      // "col/id" -> {k,col,id,data,updatedAt,deleted?}
const blobMem=new Map();  // id -> {id,blob,type,uploaded}
const urls=new Map();     // id -> object URL
const lis={};             // col -> Set(callback)
const pending=new Set();
const meta={dirty:false,lastMod:null,lastSync:0};
const hooks={change:()=>{},status:()=>{},fetchImage:null};
let idb=null,saveFailed=false,version=0;

const rand=n=>{
  const a="abcdefghijklmnopqrstuvwxyz0123456789";let s="";
  let c;try{c=crypto.getRandomValues(new Uint8Array(n));}catch(e){c=Array.from({length:n},()=>Math.floor(Math.random()*256));}
  for(let i=0;i<n;i++)s+=a[c[i]%36];return s;
};
const newId=()=>"d"+Date.now().toString(36)+rand(8);

/* ---------- IndexedDB ---------- */
function openIDB(){
  return new Promise(res=>{
    if(typeof indexedDB==="undefined"||!indexedDB){res(null);return;}
    try{
      const rq=indexedDB.open(DBN,1);
      rq.onupgradeneeded=()=>{const d=rq.result;
        d.createObjectStore(STORE,{keyPath:"k"});d.createObjectStore(BLOBS,{keyPath:"id"});d.createObjectStore(META,{keyPath:"key"});};
      rq.onsuccess=()=>res(rq.result);rq.onerror=()=>res(null);rq.onblocked=()=>res(null);
    }catch(e){res(null);}
  });
}
const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
function makeUrl(b){try{if(b.blob&&!urls.has(b.id)&&typeof URL.createObjectURL==="function")urls.set(b.id,URL.createObjectURL(b.blob));}catch(e){}}
async function loadAll(){
  idb=await openIDB();
  if(!idb){saveFailed=true;return;}
  try{
    const t=idb.transaction([STORE,META,BLOBS],"readonly");
    const [docs,m,bl]=await Promise.all([req(t.objectStore(STORE).getAll()),req(t.objectStore(META).get("state")),req(t.objectStore(BLOBS).getAll())]);
    docs.forEach(r=>{if(r&&r.k)mem.set(r.k,r);});
    if(m&&m.v)Object.assign(meta,m.v);
    bl.forEach(b=>{blobMem.set(b.id,b);makeUrl(b);});
  }catch(e){saveFailed=true;}
  try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();}catch(e){}
}
function persist(store,rec){
  if(!idb)return;
  try{
    const t=idb.transaction(store,"readwrite");t.objectStore(store).put(rec);
    t.onerror=t.onabort=()=>{saveFailed=true;hooks.status();};
  }catch(e){saveFailed=true;hooks.status();}
}
const persistMeta=()=>persist(META,{key:"state",v:Object.assign({},meta)});

/* ---------- 書き込みと通知 ---------- */
function snapshot(col){
  const docs=[];
  mem.forEach(r=>{if(r.col===col&&!r.deleted)docs.push({id:r.id,data:()=>JSON.parse(JSON.stringify(r.data))});});
  return {docs,metadata:{fromCache:false}};
}
function emit(col){(lis[col]||[]).forEach(cb=>{try{cb(snapshot(col));}catch(e){console.error(e);}});}
function notify(col){if(pending.has(col))return;pending.add(col);setTimeout(()=>{pending.delete(col);emit(col);},0);}
function write(col,id,data,deleted){
  const k=col+"/"+id,prev=mem.get(k);
  const rec={k,col,id,data:deleted?{}:data,updatedAt:Math.max(Date.now(),prev?prev.updatedAt+1:0)};
  if(deleted)rec.deleted=true;
  mem.set(k,rec);persist(STORE,rec);
  version++;meta.dirty=true;persistMeta();notify(col);hooks.change();
}
const clean=o=>JSON.parse(JSON.stringify(o===undefined?{}:o));

function docRef(col,id){
  const k=col+"/"+id;
  return {id,
    async set(data){write(col,id,clean(data));},
    async update(patch){const cur=mem.get(k);write(col,id,Object.assign({},cur&&!cur.deleted?cur.data:{},clean(patch)));},
    async delete(){write(col,id,{},true);},
    async get(){const r=mem.get(k);const ok=!!(r&&!r.deleted);return {exists:ok,data:()=>ok?JSON.parse(JSON.stringify(r.data)):undefined,metadata:{fromCache:false}};}};
}
function colRef(col){
  if(!COLS.includes(col))throw new Error("unknown collection "+col);
  return {
    doc(id){return docRef(col,id||newId());},
    onSnapshot(cb,errCb){
      (lis[col]=lis[col]||new Set()).add(cb);
      setTimeout(()=>{if(lis[col].has(cb)){try{cb(snapshot(col));}catch(e){console.error(e);}}},0);
      return ()=>lis[col].delete(cb);
    }};
}
const db={doc(path){
  const seg=String(path).split("/").filter(Boolean);
  if(seg.length>=6)return docRef(seg[seg.length-2],seg[seg.length-1]);   // …/<コレクション>/<id>
  return {collection:colRef};                                            // アプリの基本パス
}};

/* ---------- 同期用 ---------- */
function mergeRemote(list){
  const changed=new Set(),rk=new Map();
  (Array.isArray(list)?list:[]).forEach(r=>{
    if(!r||!COLS.includes(r.col)||!validId(r.id))return;
    const k=r.col+"/"+r.id;rk.set(k,r);
    const l=mem.get(k);
    if(!l||(+r.updatedAt||0)>l.updatedAt){
      const rec={k,col:r.col,id:r.id,data:r.deleted?{}:(r.data&&typeof r.data==="object"?r.data:{}),updatedAt:+r.updatedAt||0};
      if(r.deleted)rec.deleted=true;
      mem.set(k,rec);persist(STORE,rec);changed.add(r.col);
    }
  });
  changed.forEach(notify);
  let ahead=false;
  mem.forEach((l,k)=>{const r=rk.get(k);if(!r||l.updatedAt>(+r.updatedAt||0))ahead=true;});
  return ahead;
}
const exportAll=()=>[...mem.values()].map(r=>{const o={col:r.col,id:r.id,data:r.data,updatedAt:r.updatedAt};if(r.deleted)o.deleted=true;return o;});

/* ---------- 画像 ---------- */
async function shrink(file){
  const keep={blob:file,type:file.type};
  try{
    if(typeof createImageBitmap!=="function"||typeof document==="undefined")return keep;
    const bm=await createImageBitmap(file);
    const sc=Math.min(1,1600/Math.max(bm.width,bm.height));
    if(sc===1&&file.size<600000)return keep;
    const c=document.createElement("canvas");c.width=Math.round(bm.width*sc);c.height=Math.round(bm.height*sc);
    c.getContext("2d").drawImage(bm,0,0,c.width,c.height);
    const blob=await new Promise(r=>c.toBlob(r,"image/jpeg",0.85));
    return blob?{blob,type:"image/jpeg"}:keep;
  }catch(e){return keep;}
}
async function addImage(file){
  const s=await shrink(file);
  const rec={id:"i"+rand(14),blob:s.blob,type:s.type,uploaded:false};
  blobMem.set(rec.id,rec);persist(BLOBS,rec);makeUrl(rec);
  version++;meta.dirty=true;persistMeta();hooks.change();
  return {id:rec.id};
}
const fetching=new Set();
async function ensureBlob(id){
  if(fetching.has(id)||blobMem.has(id)||!hooks.fetchImage)return;
  fetching.add(id);
  try{
    const b=await hooks.fetchImage(id);
    if(b){
      const rec={id,blob:b,type:b.type,uploaded:true};
      blobMem.set(id,rec);persist(BLOBS,rec);makeUrl(rec);
      document.querySelectorAll('img[data-bid="'+id+'"]').forEach(i=>{i.src=urls.get(id)||PLACEHOLDER;});
    }
  }catch(e){}
  fetching.delete(id);
}
window.blobSrc=id=>{const u=urls.get(id);if(u)return u;ensureBlob(id);return PLACEHOLDER;};

/* ---------- ダウンロード ---------- */
const downloads={async save({filename,data}){
  const blob=new Blob([data],{type:/\.json$/.test(filename)?"application/json":"text/plain"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=filename;
  document.body.append(a);a.click();
  setTimeout(()=>{a.remove();URL.revokeObjectURL(a.href);},1500);
}};

/* ---------- Claudeへの質問（コピーして貼り戻す方式） ---------- */
function parseReply(text){
  let t=String(text||"").trim().replace(/^```[a-zA-Z]*\s*/,"").replace(/```\s*$/,"");
  const i=t.indexOf("{"),j=t.lastIndexOf("}");
  if(i<0||j<i)throw new Error("json");
  return JSON.parse(t.slice(i,j+1));
}
function manualAI(prompt,opts){
  const parse=(opts&&opts.parse)||parseReply;
  return new Promise((resolve,reject)=>{
    modal(close=>{
      const ta=h("textarea",{rows:5,readonly:true,value:prompt,style:"font-size:13px"});
      const reply=h("textarea",{rows:6,placeholder:"Claudeの返事をここに貼り付け",style:"font-size:14px"});
      const err=h("div",{class:"banner err hide"});
      return [h("p",{style:"font-weight:600;margin-bottom:6px"},"Claudeに聞く"),
        h("p",{class:"mute",style:"margin-bottom:6px"},"① 下の指示文をコピーして、Claudeアプリ（またはclaude.ai）に貼って送ります。"),
        ta,
        h("div",{class:"row",style:"justify-content:flex-start;margin-top:6px"},btn("指示文をコピー",async()=>{
          try{await navigator.clipboard.writeText(prompt);toast("コピーしました");}catch(e){ta.focus();ta.select();toast("選択しました。コピーしてください");}},"sm")),
        h("p",{class:"mute",style:"margin:10px 0 6px"},"② Claudeの返事（JSON）を貼り付けて「反映する」を押します。"),
        reply,err,
        h("div",{class:"row"},btn("キャンセル",()=>close({cancel:true})),btn("反映する",()=>{
          try{close({v:parse(reply.value)});}
          catch(e){err.textContent="返事を読み取れませんでした。Claudeの返事（{ から } まで）をそのまま貼ってください。";err.classList.remove("hide");}
        },"pri"))];
    }).then(r=>{if(r&&r.v!==undefined)resolve(r.v);else reject({code:"cancelled"});});
  });
}

/* ---------- claude 互換 ---------- */
const ready=loadAll();
window.claude={use:async name=>{
  await ready;
  switch(name){
    case "db":return db;
    case "user":return {id:async()=>"local"};
    case "downloads":return downloads;
    case "assets":return {upload:addImage};
    case "sample":return {json:manualAI,manual:true};
    default:return null;
  }}};
window.SWB={meta,hooks,mergeRemote,exportAll,persistMeta,
  version:()=>version,count:()=>mem.size,ready,
  saveFailed:()=>saveFailed,hasStorage:()=>!!idb,
  saveMeta(){persistMeta();},
  pendingImages:()=>[...blobMem.values()].filter(b=>!b.uploaded),
  markUploaded(id){const b=blobMem.get(id);if(b){b.uploaded=true;persist(BLOBS,b);}},
  dump:()=>exportAll()};
})();
