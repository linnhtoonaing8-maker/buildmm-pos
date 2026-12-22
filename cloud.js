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
function persistLocal(){if(dbOwner)localStorage.setItem('buildmmposv4:'+dbOwner,JSON.stringify(db))}
function stopListeners(){cloudUnsubs.forEach(f=>{try{f()}catch(e){}});cloudUnsubs=[]}
try{
 firebase.initializeApp(firebaseConfig);
 firebase.firestore().enablePersistence({synchronizeTabs:true}).catch(()=>{});
 firebase.auth().onAuthStateChanged(async u=>{
  stopListeners();cloudCache={};cloudReady=false;cloudUser=u;
  document.getElementById('loginOverlay').style.display=u?'none':'block';
  if(!u){dbOwner=null;db=sampleDb('Zuu ဆိုင်');render();return}
  if(cloudRegistering)return;
  cloudReady=true;await cloudPull(u.uid);writeRegistry(u);
 });
}catch(e){document.getElementById('loginMsg').textContent='Cloud ချိတ်မရဘူး — လိုင်း စစ်ပြီး ပြန်ဖွင့်ပါ'}
function loginErr(e){document.getElementById('loginMsg').textContent=e.code==='auth/invalid-credential'?'Email/စကားဝှက် မှားနေတယ်':e.code==='auth/email-already-in-use'?'ဒီ Email နဲ့ အကောင့်ရှိပြီးသား — ဝင်မည် နှိပ်ပါ':e.code==='auth/weak-password'?'စကားဝှက် အနည်းဆုံး ၆ လုံး ထားပါ':'မအောင်မြင်ဘူး — လိုင်း စစ်ကြည့်ပါ'}
async function cloudLogin(){try{await firebase.auth().signInWithEmailAndPassword(document.getElementById('loginEmail').value.trim(),document.getElementById('loginPass').value)}catch(e){loginErr(e)}}
async function cloudReset(){const em=document.getElementById('loginEmail').value.trim();if(!em){loginErr({code:'x'});document.getElementById('loginMsg').textContent='Email အရင် ထည့်ပါ';return}try{await firebase.auth().sendPasswordResetEmail(em);document.getElementById('loginMsg').style.color='#0d9488';document.getElementById('loginMsg').textContent='စကားဝှက် ပြန်သတ်မှတ်ရန် Email ပို့ပြီးပြီ ✓'}catch(e){loginErr(e)}}
async function cloudRegister(){
 cloudRegistering=true;
 try{
  const cred=await firebase.auth().createUserWithEmailAndPassword(document.getElementById('loginEmail').value.trim(),document.getElementById('loginPass').value);
  cloudUser=cred.user;
  const shop=prompt('ဆိုင်အမည် ထည့်ပါ','ကျွန်တော့်ဆိုင်')||'ကျွန်တော့်ဆိုင်';
  db=confirm('နမူနာ ပစ္စည်းတွေနဲ့ အရင် စမ်းမလား?\n(Cancel ဆိုရင် အလွတ်က စမယ်)')?sampleDb(shop):emptyDb(shop);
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
    if(ch.type==='removed'){db[col]=db[col].filter((it,i)=>itemKey(col,it,i)!==ch.doc.id);delete cloudCache[key];changed=true}
    else if(cloudCache[key]!==JSON.stringify(ch.doc.data())){
     cloudCache[key]=JSON.stringify(ch.doc.data());
     const idx=db[col].findIndex((it,i)=>itemKey(col,it,i)===ch.doc.id);
     if(idx>=0)db[col][idx]=ch.doc.data();else db[col].push(ch.doc.data());
     changed=true;
    }
   });
   if(changed){persistLocal();render()}
  }));
 });
}
async function cloudPull(uid){
 try{
  const base=firebase.firestore().collection('shops').doc(uid);
  let local=null;
  try{local=JSON.parse(localStorage.getItem('buildmmposv4:'+uid)||'null')}catch(e){}
  const meta=await base.collection('meta').doc('settings').get();
  dbOwner=uid;
  if(meta.exists){
   const assembled=emptyDb();assembled.settings=meta.data().settings;assembled.updatedAt=meta.data().updatedAt||0;
   for(const col of COLLECTIONS){
    const snap=await base.collection(col).get();
    snap.forEach(d=>{assembled[col].push(d.data());cloudCache[col+'/'+d.id]=JSON.stringify(d.data())});
   }
   if(local&&(local.updatedAt||0)>(assembled.updatedAt||0)){db=local;persistLocal();render();await cloudPushNow()}
   else{db=assembled;persistLocal();render();toast('Cloud data ဆွဲယူပြီးပြီ ✓')}
  }else{
   const old=await base.get();
   if(old.exists&&old.data().data){db=JSON.parse(old.data().data)}
   else if(local){db=local}
   else{db=emptyDb()}
   persistLocal();render();await cloudPushNow();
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
  const seen=new Set();
  COLLECTIONS.forEach(col=>{
   (db[col]||[]).forEach((item,i)=>{
    const id=itemKey(col,item,i),key=col+'/'+id,json=JSON.stringify(item);
    seen.add(key);
    if(cloudCache[key]!==json){ops.push(b=>b.set(base.collection(col).doc(id),item));cloudCache[key]=json}
   });
  });
  Object.keys(cloudCache).forEach(key=>{
   if(!seen.has(key)){const[col,id]=key.split('/');ops.push(b=>b.delete(base.collection(col).doc(id)));delete cloudCache[key]}
  });
  for(let i=0;i<ops.length;i+=400){
   const batch=firebase.firestore().batch();
   ops.slice(i,i+400).forEach(op=>op(batch));
   await batch.commit();
  }
  if(st)st.textContent='Cloud: သိမ်းပြီးပြီ ✓ '+new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
 }catch(e){if(st)st.textContent='Cloud: လိုင်းမရသေးဘူး — ပြန်ရရင် အလိုအလျောက် တက်မယ်';console.log('cloud push',e)}
}
function cloudPush(){if(!cloudUser||dbOwner!==cloudUser.uid)return;clearTimeout(cloudTimer);cloudTimer=setTimeout(cloudPushNow,1200)}
async function cloudLogout(){
 if(!confirm('အကောင့်က ထွက်မလား?'))return;
 stopListeners();cloudCache={};cloudReady=false;cloudUser=null;dbOwner=null;
 db=sampleDb('Zuu ဆိုင်');render();
 await firebase.auth().signOut();
}

function writeRegistry(u){try{firebase.firestore().collection('registry').doc(u.uid).set({shopName:(db.settings&&db.settings.shopName)||'',email:u.email||'',lastSeen:Date.now()},{merge:true})}catch(e){}}
