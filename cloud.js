const firebaseConfig={apiKey:"AIzaSyDBquzOUdGDmtautNshR2E-GIwQds7Qf0k",authDomain:"buildmm-pos.firebaseapp.com",projectId:"buildmm-pos",storageBucket:"buildmm-pos.firebasestorage.app",messagingSenderId:"588999445597",appId:"1:588999445597:web:88656d67a2cb851ba611b4"};
let cloudUser=null,cloudTimer=null,cloudReady=false;
try{
 firebase.initializeApp(firebaseConfig);
 firebase.firestore().enablePersistence({synchronizeTabs:true}).catch(()=>{});
 firebase.auth().onAuthStateChanged(async u=>{
  cloudUser=u;
  document.getElementById('loginOverlay').style.display=u?'none':'block';
  if(u&&!cloudReady){cloudReady=true;await cloudPull();}
 });
}catch(e){document.getElementById('loginMsg').textContent='Cloud ချိတ်မရဘူး — လိုင်း စစ်ပြီး ပြန်ဖွင့်ပါ'}
function loginErr(e){document.getElementById('loginMsg').textContent=e.code==='auth/invalid-credential'?'Email/စကားဝှက် မှားနေတယ်':e.code==='auth/email-already-in-use'?'ဒီ Email နဲ့ အကောင့်ရှိပြီးသား — ဝင်မည် နှိပ်ပါ':e.code==='auth/weak-password'?'စကားဝှက် အနည်းဆုံး ၆ လုံး ထားပါ':'မအောင်မြင်ဘူး — လိုင်း စစ်ကြည့်ပါ'}
async function cloudLogin(){try{await firebase.auth().signInWithEmailAndPassword(document.getElementById('loginEmail').value.trim(),document.getElementById('loginPass').value)}catch(e){loginErr(e)}}
async function cloudReset(){const em=document.getElementById('loginEmail').value.trim();if(!em){loginErr({code:'x'});document.getElementById('loginMsg').textContent='Email အရင် ထည့်ပါ';return}try{await firebase.auth().sendPasswordResetEmail(em);document.getElementById('loginMsg').style.color='#0d9488';document.getElementById('loginMsg').textContent='စကားဝှက် ပြန်သတ်မှတ်ရန် Email ပို့ပြီးပြီ ✓'}catch(e){loginErr(e)}}
async function cloudRegister(){
 try{
  await firebase.auth().createUserWithEmailAndPassword(document.getElementById('loginEmail').value.trim(),document.getElementById('loginPass').value);
  const shop=prompt('ဆိုင်အမည် ထည့်ပါ','ကျွန်တော့်ဆိုင်')||'ကျွန်တော့်ဆိုင်';
  if(db.isSample&&confirm('နမူနာ ပစ္စည်းတွေ ဖျက်ပြီး အလွတ်က စမလား?\n(မဖျက်ရင် နမူနာနဲ့ စမ်းလို့ရတယ်)')){
    db={products:[],sales:[],customers:[],orders:[],history:[],stockLog:[],onlineOrders:[],closings:[],repayments:[],settings:{shopName:shop,owner:'',phone:'',address:'',footer:'ကျေးဇူးတင်ပါတယ်'}};
  }else if(db.settings){db.settings.shopName=shop}
  db.isSample=false;save();render();toast('အကောင့် ဖွင့်ပြီးပြီ ✓');
 }catch(e){loginErr(e)}
}
const COLLECTIONS=['products','sales','customers','onlineOrders','stockLog','closings','repayments'];
let cloudCache={};
function itemKey(col,item,i){return String(item.id||item.ts||(col+'-'+i))}
async function cloudPull(){
 try{
  const base=firebase.firestore().collection('shops').doc(cloudUser.uid);
  const meta=await base.collection('meta').doc('settings').get();
  if(meta.exists){
   const assembled={products:[],sales:[],customers:[],orders:[],history:[],stockLog:[],onlineOrders:[],closings:[],repayments:[],settings:meta.data().settings,updatedAt:meta.data().updatedAt||0};
   for(const col of COLLECTIONS){
    const snap=await base.collection(col).get();
    snap.forEach(d=>{assembled[col].push(d.data());cloudCache[col+'/'+d.id]=JSON.stringify(d.data())});
   }
   if((assembled.updatedAt||0)>=(db.updatedAt||0)){db=assembled;localStorage.setItem('buildmmposv4',JSON.stringify(db));render();toast('Cloud data ဆွဲယူပြီးပြီ ✓')}
   else cloudPushNow();
  }else{
   const old=await base.get();
   if(old.exists&&old.data().data){
    const cloudDb=JSON.parse(old.data().data);
    if((cloudDb.updatedAt||0)>=(db.updatedAt||0)){db=cloudDb;localStorage.setItem('buildmmposv4',JSON.stringify(db));render()}
   }
   cloudPushNow();
  }
  COLLECTIONS.forEach(col=>{
   base.collection(col).onSnapshot(snap=>{
    if(snap.metadata.hasPendingWrites)return;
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
    if(changed){localStorage.setItem('buildmmposv4',JSON.stringify(db));render()}
   });
  });
 }catch(e){console.log('cloud pull',e);const st=document.getElementById('syncStatus');if(st)st.textContent='Cloud: ဆွဲယူမရဘူး — လိုင်း စစ်ပါ'}
}
async function cloudPushNow(){
 if(!cloudUser)return;
 const st=document.getElementById('syncStatus');
 try{
  const base=firebase.firestore().collection('shops').doc(cloudUser.uid);
  const batch=firebase.firestore().batch();
  let writes=0;
  batch.set(base.collection('meta').doc('settings'),{settings:db.settings||{},updatedAt:db.updatedAt||Date.now()});writes++;
  const seen=new Set();
  COLLECTIONS.forEach(col=>{
   (db[col]||[]).forEach((item,i)=>{
    const id=itemKey(col,item,i),key=col+'/'+id,json=JSON.stringify(item);
    seen.add(key);
    if(cloudCache[key]!==json){batch.set(base.collection(col).doc(id),item);cloudCache[key]=json;writes++}
   });
  });
  Object.keys(cloudCache).forEach(key=>{
   if(!seen.has(key)){const[col,id]=key.split('/');batch.delete(base.collection(col).doc(id));delete cloudCache[key];writes++}
  });
  await batch.commit();
  if(st)st.textContent='Cloud: သိမ်းပြီးပြီ ✓ '+new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
 }catch(e){if(st)st.textContent='Cloud: လိုင်းမရသေးဘူး — ပြန်ရရင် အလိုအလျောက် တက်မယ်';console.log('cloud push',e)}
}
function cloudPush(){if(!cloudUser)return;clearTimeout(cloudTimer);cloudTimer=setTimeout(cloudPushNow,1200)}
function cloudLogout(){if(confirm('အကောင့်က ထွက်မလား?')){cloudReady=false;firebase.auth().signOut()}}
