const firebaseConfig={apiKey:"AIzaSyDBquzOUdGDmtautNshR2E-GIwQds7Qf0k",authDomain:"buildmm-pos.firebaseapp.com",projectId:"buildmm-pos",storageBucket:"buildmm-pos.firebasestorage.app",messagingSenderId:"588999445597",appId:"1:588999445597:web:88656d67a2cb851ba611b4"};
let cloudUser=null,cloudTimer=null,cloudReady=false,cloudRegistering=false,cloudUnsubs=[];
const COLLECTIONS=['products','sales','customers','onlineOrders','stockLog','closings','repayments'];
let cloudCache={};
function emptyDb(shop){return{products:[],sales:[],customers:[],orders:[],history:[],stockLog:[],onlineOrders:[],closings:[],repayments:[],settings:{shopName:shop||'ကျွန်တော့်ဆိုင်',owner:'',phone:'',address:'',footer:'ကျေးဇူးတင်ပါတယ်'},updatedAt:0}}
function sampleDb(shop){const d=emptyDb(shop);d.products=[
 {id:1,name:'သီးစုံအချဉ်ပေါင်း',price:13500,cost:9000,stock:86,barcode:'8901111111111'},
 {id:2,name:'ကြက်ခြေထောက်',price:17500,cost:12000,stock:54,barcode:'8901111111112'},
 {id:3,name:'အမဲခေါက်',price:19500,cost:14000,stock:8,barcode:'8901111111113'},
 {id:4,name:'ဝက်ခေါက်',price:18500,cost:13000,stock:41,barcode:'8901111111114'},
 {id:5,name:'ကြက်တောင်ပံ',price:16500,cost:11000,stock:5,barcode:'8901111111115'},
 {id:6,name:'၃မျိုးဆက် အိုးစိမ်ဗူး',price:25000,cost:17000,stock:23,barcode:'8901111111116'}];
 d.isSample=true;return d}
function persistLocal(){if(dbOwner){localStorage.setItem('buildmmposv4:'+dbOwner,JSON.stringify(db));localStorage.setItem('buildmmposv4_owner',dbOwner)}}
function stopListeners(){cloudUnsubs.forEach(f=>{try{f()}catch(e){}});cloudUnsubs=[]}
try{
 if(localStorage.getItem('buildmmposv4_owner')&&db&&db.onlineOrders&&db.onlineOrders.length)document.getElementById('loginOverlay').style.display='none';
 firebase.initializeApp(firebaseConfig);
 firebase.firestore().enablePersistence({synchronizeTabs:true}).catch(()=>{});
 firebase.auth().onAuthStateChanged(async u=>{
  stopListeners();cloudCache={};cloudReady=false;cloudUser=u;
  document.getElementById('loginOverlay').style.display=u?'none':'block';
  if(!u){dbOwner=null;db=sampleDb('Zuu ဆိုင်');render();return}
  if(cloudRegistering)return;
  await cloudPull(u.uid);cloudReady=true;render();writeRegistry(u);
 });
}catch(e){document.getElementById('loginMsg').textContent='Cloud ချိတ်မရဘူး — လိုင်း စစ်ပြီး ပြန်ဖွင့်ပါ'}
function loginErr(e){document.getElementById('loginMsg').textContent=e.code==='auth/invalid-credential'?'Email/စကားဝှက် မှားနေတယ်':e.code==='auth/email-already-in-use'?'ဒီ Email နဲ့ အကောင့်ရှိပြီးသား — ဝင်မည် နှိပ်ပါ':e.code==='auth/weak-password'?'စကားဝှက် အနည်းဆုံး ၆ လုံး ထားပါ':(e.code==='auth/invalid-email'||e.code==='auth/missing-email')?'Email ထည့်ပါ (ဥပမာ — shop@gmail.com)':e.code==='auth/missing-password'?'စကားဝှက် ထည့်ပါ':'မအောင်မြင်ဘူး — လိုင်း စစ်ကြည့်ပါ'}
async function cloudLogin(){try{await firebase.auth().signInWithEmailAndPassword(document.getElementById('loginEmail').value.trim(),document.getElementById('loginPass').value)}catch(e){loginErr(e)}}
async function cloudReset(){const em=document.getElementById('loginEmail').value.trim();if(!em){loginErr({code:'x'});document.getElementById('loginMsg').textContent='Email အရင် ထည့်ပါ';return}try{await firebase.auth().sendPasswordResetEmail(em);document.getElementById('loginMsg').style.color='#0d9488';document.getElementById('loginMsg').textContent='စကားဝှက် ပြန်သတ်မှတ်ရန် Email ပို့ပြီးပြီ ✓'}catch(e){loginErr(e)}}
let regMode=false;
async function cloudRegister(){
 const m=document.getElementById('loginMsg');
 if(!regMode){regMode=true;document.querySelector('#loginOverlay p').textContent='အကောင့်အသစ် ဖွင့်ပါ';document.getElementById('regBtn').textContent='✓ အကောင့် ဖွင့်မည်';m.style.color='#0d9488';m.textContent='Email နဲ့ စကားဝှက် (၆ လုံးအထက်) ထည့်ပြီး ✓ ခလုတ် နှိပ်ပါ';document.getElementById('loginEmail').focus();return}
 const em=document.getElementById('loginEmail').value.trim(),pw=document.getElementById('loginPass').value;
 if(!em||!em.includes('@')){m.style.color='#dc2626';m.textContent='Email အစစ် ထည့်ပါ (ဥပမာ — htoo123@gmail.com)';document.getElementById('loginEmail').focus();return}
 if(pw.length<6){m.style.color='#dc2626';m.textContent='စကားဝှက် အနည်းဆုံး ၆ လုံး ထားပါ';return}
 m.style.color='#0d9488';m.textContent='အကောင့် ဖွင့်နေပါတယ်…';
 cloudRegistering=true;
 try{
  const cred=await firebase.auth().createUserWithEmailAndPassword(document.getElementById('loginEmail').value.trim(),document.getElementById('loginPass').value);
  cloudUser=cred.user;
  const shop=prompt('ဆိုင်အမည် ထည့်ပါ','ကျွန်တော့်ဆိုင်')||'ကျွန်တော့်ဆိုင်';
  db=emptyDb(shop);
  dbOwner=cloudUser.uid;cloudCache={};cloudReady=true;
  save();render();await cloudPushNow();startListeners(cloudUser.uid);writeRegistry(cloudUser);
  toast('အကောင့် ဖွင့်ပြီးပြီ ✓');
 }catch(e){loginErr(e)}
 cloudRegistering=false;
}
function itemKey(col,item,i){return String(item.id||item.ts||(col+'-'+i))}
function startListeners(uid){
 stopListeners();
 const base=firebase.firestore().collection('shops').doc(uid);
 cloudUnsubs.push(base.collection('meta').doc('settings').onSnapshot(snap=>{
  if(!cloudUser||cloudUser.uid!==uid||snap.metadata.hasPendingWrites||!snap.exists)return;
  const s=snap.data().settings;
  if(s&&JSON.stringify(s)!==JSON.stringify(db.settings)){db.settings=s;persistLocal();render()}
 }));
 COLLECTIONS.forEach(col=>{
  cloudUnsubs.push(base.collection(col).onSnapshot(snap=>{
   if(!cloudUser||cloudUser.uid!==uid||snap.metadata.hasPendingWrites)return;
   let changed=false;
   snap.docChanges().forEach(ch=>{
    const key=col+'/'+ch.doc.id;
    if(((db.settings||{}).deletedKeys||[]).includes(key)&&ch.type!=='removed')return;
    if(ch.type==='removed'){db[col]=db[col].filter((it,i)=>itemKey(col,it,i)!==ch.doc.id);delete cloudCache[key];changed=true}
    else if(cloudCache[key]!==JSON.stringify(ch.doc.data())){
     cloudCache[key]=JSON.stringify(ch.doc.data());
     const data=ch.doc.data();if(col==='onlineOrders'&&data.id==null)data.id=ch.doc.id; /* bridge doc: keep string id 'web_ZUU-…' */
     const idx=db[col].findIndex((it,i)=>itemKey(col,it,i)===ch.doc.id);
     if(idx>=0)db[col][idx]=data;else db[col].push(data);
     changed=true;
    }
   });
   if(changed){persistLocal();clearTimeout(window._renderT);window._renderT=setTimeout(render,120)}
  }));
 });
}
async function cloudPull(uid){
 try{
  const base=firebase.firestore().collection('shops').doc(uid);
  let local=null;
  try{local=JSON.parse(localStorage.getItem('buildmmposv4:'+uid)||'null')}catch(e){}
  if(local&&local.onlineOrders){dbOwner=uid;db=local;render()} /* show cached orders instantly, refresh in background */
  const meta=await base.collection('meta').doc('settings').get();
  dbOwner=uid;
  if(meta.exists){
   const assembled=emptyDb();assembled.settings=meta.data().settings;assembled.updatedAt=meta.data().updatedAt||0;
   await Promise.all(COLLECTIONS.map(async col=>{
    const snap=await base.collection(col).get();
    snap.forEach(d=>{const data=d.data();if(col==='onlineOrders'&&data.id==null)data.id=d.id;assembled[col].push(data);cloudCache[col+'/'+d.id]=JSON.stringify(d.data())});
   }));
   db=assembled;
   if(local){for(const col of COLLECTIONS){const ids=new Set(db[col].map((it,i)=>itemKey(col,it,i)));
    (local[col]||[]).forEach((it,i)=>{const k=itemKey(col,it,i);if(!ids.has(k)&&!((db.settings||{}).deletedKeys||[]).includes(col+'/'+k))db[col].push(it)})}}
   persistLocal();render();setTimeout(cloudPushNow,1500);toast('Cloud data ဆွဲယူပြီးပြီ ✓')
  }else{
   const old=await base.get();
   if(old.exists&&old.data().data){db=JSON.parse(old.data().data)}
   else if(local){db=local}
   else{db=emptyDb()}
   persistLocal();render();setTimeout(cloudPushNow,1500);
  }
  if(cloudUser&&cloudUser.uid===uid)startListeners(uid);
 }catch(e){console.log('cloud pull',e);const st=document.getElementById('syncStatus');if(st)st.textContent='Cloud: ဆွဲယူမရဘူး — လိုင်း စစ်ပါ'}
}
async function cloudPushNow(){
 if(!cloudUser||dbOwner!==cloudUser.uid)return;
 const uid=cloudUser.uid;
 const st=document.getElementById('syncStatus');
 try{
  const base=firebase.firestore().collection('shops').doc(uid);
  const ops=[];
  ops.push(b=>b.set(base.collection('meta').doc('settings'),{settings:db.settings||{},updatedAt:db.updatedAt||Date.now()}));
  const seen=new Set();const pendingCache={};
  COLLECTIONS.forEach(col=>{
   (db[col]||[]).forEach((item,i)=>{
    const id=itemKey(col,item,i),key=col+'/'+id,json=JSON.stringify(item);
    seen.add(key);
    if(cloudCache[key]!==json){
      if(col==='products'&&cloudCache[key]){try{const old=JSON.parse(cloudCache[key]);const delta=(item.stock||0)-(old.stock||0);
       const copy={...item};delete copy.stock;
       ops.push(b=>b.set(base.collection(col).doc(id),{...copy,stock:firebase.firestore.FieldValue.increment(delta)},{merge:true}));
      }catch(e){ops.push(b=>b.set(base.collection(col).doc(id),item))}}
      else ops.push(b=>b.set(base.collection(col).doc(id),item));
      pendingCache[key]=json}
   });
  });
  /* Website bridge orders are owned by the bridge, not this POS: never sweep-delete onlineOrders/web_*,
     even if a stale local copy has not seen them yet. Also drop any such key recorded before this guard. */
  /* explicit user delete of a payment-failed Website order is honoured via deletedKeys below */
  Object.keys(cloudCache).forEach(key=>{if(key.startsWith('onlineOrders/web_')&&!((db.settings||{}).deletedKeys||[]).includes(key))return;if(!seen.has(key)){db.settings=db.settings||{};db.settings.deletedKeys=[...new Set([...(db.settings.deletedKeys||[]),key])].slice(-500);const[col,id]=key.split('/');ops.push(b=>b.delete(base.collection(col).doc(id)));pendingCache[key]=null}});
  for(let i=0;i<ops.length;i+=400){
   const batch=firebase.firestore().batch();
   ops.slice(i,i+400).forEach(op=>op(batch));
   await batch.commit();
  }
  Object.entries(pendingCache).forEach(([k,v])=>{if(v===null)delete cloudCache[k];else cloudCache[k]=v});
  if(st)st.textContent='Cloud: သိမ်းပြီးပြီ ✓ '+new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
 }catch(e){if(st)st.textContent='Cloud: လိုင်းမရသေးဘူး — ပြန်ရရင် အလိုအလျောက် တက်မယ်';console.log('cloud push',e)}
}
function cloudPush(){if(!cloudUser||dbOwner!==cloudUser.uid)return;clearTimeout(cloudTimer);cloudTimer=setTimeout(cloudPushNow,1200)}
async function cloudLogout(){
 if(typeof ownerOnly==='function'&&!ownerOnly())return;
 if(!confirm('အကောင့်က ထွက်မလား?'))return;
 stopListeners();cloudCache={};cloudReady=false;cloudUser=null;dbOwner=null;
 db=sampleDb('Zuu ဆိုင်');render();
 await firebase.auth().signOut();
}

async function writeRegistry(u){try{const ref=firebase.firestore().collection('registry').doc(u.uid);
 const snap=await ref.get();const d=snap.exists?snap.data():{};
 if(!d.firstSeen)await ref.set({firstSeen:Date.now()},{merge:true});
 await ref.set({shopName:(db.settings&&db.settings.shopName)||'',email:u.email||'',lastSeen:Date.now()},{merge:true});
 const paidUntil=d.paidUntil||((d.firstSeen||Date.now())+14*864e5);
 if(Date.now()>paidUntil){const o=document.getElementById('loginOverlay');o.style.display='block';
  document.getElementById('loginMsg').textContent='အခမဲ့စမ်းသုံးချိန် ကုန်သွားပြီ — လစဉ်ကြေး သွင်းပြီး ဆက်သုံးပါ။ ဆက်သွယ်ရန် BuildMM';}
 }catch(e){}}

/* Website bridge adapter — deployed pos-bridge Edge Function.
   Sends fresh Firebase ID token; bridge verifies uid == POS_SHOP_UID.
   Receipt URL returned is transient: app.js renders it, never persists. */
window.POS_BRIDGE_URL=window.POS_BRIDGE_URL||'https://ewnrzzuaruwotwkpchkm.supabase.co/functions/v1/pos-bridge';
async function posBridgeCall(payload){
 if(!window.POS_BRIDGE_URL)throw new Error('Website ချိတ်ဆက်မှု မသတ်မှတ်ရသေးပါ');
 if(!cloudUser||dbOwner!==cloudUser.uid)throw new Error('POS account ဝင်ထားမှ ရမယ်');
 const token=await cloudUser.getIdToken();
 const res=await fetch(window.POS_BRIDGE_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(payload)});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||('Bridge error '+res.status));
 return data;
}
window.posBridgeReceipt=async orderNo=>{
 const d=await posBridgeCall({action:'receipt',orderNo});
 return {url:d.url,ocrSummary:d.receiptCheck,paidAmount:d.paidAmount,transferType:d.transferType,expiresIn:d.expiresIn};
};
window.posBridgeStatusSync=async payload=>{
 return posBridgeCall({action:'status',orderNo:payload.orderNo,result:payload.action,verifiedPaid:payload.verifiedPaid,confirmedAt:payload.confirmedAt||payload.queuedAt});
};
