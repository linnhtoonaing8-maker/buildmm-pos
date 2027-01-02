function isNativeApp() {
  try {
    return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  } catch (e) { return false; }
}
function btPrinter() {
  try {
    const cap = window.Capacitor;
    if (!cap) return null;
    if (cap.Plugins && cap.Plugins.BtPrinter) return cap.Plugins.BtPrinter;
    if (cap.registerPlugin) return cap.registerPlugin('BtPrinter');
    return null;
  } catch (e) { return null; }
}
const BT_ADDR_KEY = 'pos_bt_printer';

function bytesToBase64(u8) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  }
  return btoa(s);
}

/* Pure helper: RGBA pixels (W x H) -> ESC/POS raster bytes.
   GS v 0 (1D 76 30 00), W/8 bytes/row, chunked. Ends with ESC d 4 (feed).
   Threshold 160: black text, green title and grey subtitle all print;
   white background stays blank. */
function escPosRasterFromImageData(W, H, d) {
  const rowBytes = W / 8;
  const bytes = [];
  const push = (...bs) => { for (const b of bs) bytes.push(b & 0xff); };
  push(0x1B, 0x40); // ESC @ — initialise printer
  const CHUNK = 100; // rows per raster command
  for (let y0 = 0; y0 < H; y0 += CHUNK) {
    const rows = Math.min(CHUNK, H - y0);
    push(0x1D, 0x76, 0x30, 0x00, rowBytes & 0xff, (rowBytes >> 8) & 0xff, rows & 0xff, (rows >> 8) & 0xff);
    for (let y = y0; y < y0 + rows; y++) {
      for (let bx = 0; bx < rowBytes; bx++) {
        let b = 0;
        for (let bit = 0; bit < 8; bit++) {
          const px = bx * 8 + bit;
          const i = (y * W + px) * 4;
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (lum < 160) b |= (0x80 >> bit);
        }
        bytes.push(b);
      }
    }
  }
  push(0x1B, 0x64, 0x04); // ESC d 4 — feed 4 lines
  return new Uint8Array(bytes);
}

async function waitFonts() {
  try {
    if (document.fonts && document.fonts.ready) {
      await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2000))]);
    }
  } catch (e) {}
}

function pickBtDevice(devs){
  const list=devs.map((d,i)=>(i+1)+'. '+(d.name||d.address)).join('\n');
  const n=parseInt(prompt('Printer ရွေးပါ — နံပါတ် ရိုက်ပါ\n'+list,'1'));
  return Promise.resolve(devs[n-1]?devs[n-1].address:null);
}
async function ensureBtConnected() {
  const P = btPrinter();
  if (!P) throw new Error('Bluetooth plugin မရှိပါ — App ကနေ ဖွင့်ပေးပါ');
  try {
    const st = await P.isConnected();
    if (st && st.connected) return;
  } catch (e) {}
  const saved = (localStorage.getItem(BT_ADDR_KEY) || '').trim();
  if (saved) {
    try { await P.connect({ address: saved }); return; } catch (e) {}
  }
  const res = await P.listPaired();
  const devs = (res && res.devices) || [];
  if (!devs.length) throw new Error('Pair လုပ်ထားတဲ့ printer မရှိပါ — Settings → Bluetooth မှာ ZM04 ကို pair လုပ်ပေးပါ');
  const addr = await pickBtDevice(devs);
  if (!addr) throw new Error('Printer မရွေးပါ');
  await P.connect({ address: addr });
  localStorage.setItem(BT_ADDR_KEY, addr);
}


async function printCanvasNative(cv){
  try{
    toast('Printer ချိတ်နေပါတယ်…');
    await ensureBtConnected();
    await waitFonts();
    const x=cv.getContext('2d');
    const img=x.getImageData(0,0,cv.width,cv.height);
    const bytes=escPosRasterFromImageData(cv.width,cv.height,img.data);
    await btPrinter().write({data:bytesToBase64(bytes)});
    toast('Print ပြီးပါပြီ ✓');
    return true;
  }catch(e){
    toast('Print မရပါ — '+(e&&e.message?e.message:'Printer ချိတ်လို့ မရပါ'));
    return false;
  }
}

const fmt=n=>Math.round(n).toLocaleString('en-US');
const todayKey=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* Phase 1: Website bridge orders (id 'web_ZUU-…', status 'ငွေစစ်ရန်') — view-only until Phase 2 Confirm */
const isWebsiteOrder=o=>!!o&&(o.source==='Website'||String(o.id||'').startsWith('web_'));
const isWebAwaiting=o=>isWebsiteOrder(o)&&o.status==='ငွေစစ်ရန်';
const webPayLabel=m=>({deposit:'စရံ လွှဲထား',full_product:'ပစ္စည်းဖိုး အပြည့် လွှဲထား',full_all:'ပစ္စည်း + ပို့ခ အပြည့် လွှဲထား',bus_gate:'ကားဂိတ် ပို့ရန်'}[m]||m||'');
const webDeliveryLabel=t=>({home:'အိမ်အရောက် ပို့ရန်',bus_gate:'ကားဂိတ် ချရန်',pickup:'ဆိုင်မှာ လာယူရန်'}[t]||'');
const orderRemaining=o=>o.status==='ငွေမဝင်ပါ'?0:isWebsiteOrder(o)?(o.collectAmount!=null?o.collectAmount:Math.max(0,(o.total||0)-(o.paidClaimed||0))):Math.max(0,(o.total||0)-((o.deposit||0)>0?o.deposit:(o.paidClaimed||0)));
const webMapWarnings=o=>[...(Array.isArray(o.mappingWarnings)?o.mappingWarnings:[]),
  ...(o.items||[]).filter(i=>i.mappingStatus&&!['mapped','ok','matched'].includes(String(i.mappingStatus).toLowerCase())).map(i=>(i.name||'ပစ္စည်း')+' — POS ပစ္စည်း မတွေ့')];
let db=null;try{const _o=localStorage.getItem('buildmmposv4_owner');db=JSON.parse(localStorage.getItem(_o?'buildmmposv4:'+_o:'buildmmposv4')||'null')}catch(e){}
function normDb(){if(!db)return;['products','sales','customers','orders','onlineOrders','stockLog','closings','repayments','staff'].forEach(k=>{if(!Array.isArray(db[k]))db[k]=[]});db.settings=db.settings||{}}normDb();
if(!db){
  db={products:[
    {id:1,name:'သီးစုံအချဉ်ပေါင်း',price:13500,cost:9000,stock:86,barcode:'8901111111111'},
    {id:2,name:'ကြက်ခြေထောက်',price:17500,cost:12000,stock:54,barcode:'8901111111112'},
    {id:3,name:'အမဲခေါက်',price:19500,cost:14000,stock:8,barcode:'8901111111113'},
    {id:4,name:'ဝက်ခေါက်',price:18500,cost:13000,stock:41,barcode:'8901111111114'},
    {id:5,name:'ကြက်တောင်ပံ',price:16500,cost:11000,stock:5,barcode:'8901111111115'},
    {id:6,name:'၃မျိုးဆက် အိုးစိမ်ဗူး',price:25000,cost:17000,stock:23,barcode:'8901111111116'},
  ],sales:[],customers:[],orders:[],history:[],isSample:true,updatedAt:0};
  localStorage.setItem('buildmmposv4',JSON.stringify(db));
}
let dbOwner=localStorage.getItem('buildmmposv4_owner')||null;
function save(){db.updatedAt=Date.now();localStorage.setItem(dbOwner?'buildmmposv4:'+dbOwner:'buildmmposv4',JSON.stringify(db));if(dbOwner)localStorage.setItem('buildmmposv4_owner',dbOwner);if(typeof cloudPush==='function')cloudPush()}
if(!db.stockLog)db.stockLog=[];
if(!db.onlineOrders)db.onlineOrders=[];
if(!db.closings)db.closings=[];
if(!db.repayments)db.repayments=[];
if(!db.staff)db.staff=[];
let currentStaff=localStorage.getItem('posStaff')||null;
function isOwner(){return currentStaff==='ဆိုင်ရှင်'}
function pinHash(p){let h=5381;const t='buildmm'+p;for(let i=0;i<t.length;i++)h=((h<<5)+h+t.charCodeAt(i))>>>0;return 'h'+h.toString(36)}
function ownerOnly(){if(!isOwner()){toast('ဆိုင်ရှင်ပဲ လုပ်လို့ရတယ်');return false}return true}
if(!db.settings)db.settings={shopName:db.shopName||'Zuu ဆိုင်',owner:'',phone:'',address:'',footer:'ကျေးဇူးတင်ပါတယ်'};
/* --- Multi-branch: product.stock = main branch; branchStock={id:qty} others --- */
function branches(){return (db.settings&&db.settings.branches&&db.settings.branches.length)?db.settings.branches:[{id:'main',name:'ဆိုင်မကြီး'}]}
function branchName(id){const b=branches().find(x=>x.id===(id||'main'));return b?b.name:'ဆိုင်မကြီး'}
let curBranch=localStorage.getItem('posBranch')||'main';
function staffBranch(){if(isOwner())return null;const x=(db.staff||[]).find(x=>x.name===currentStaff);return x&&x.branch?x.branch:null}
function curBranchId(){const sb=staffBranch();if(sb&&branches().some(b=>b.id===sb))return sb;return branches().some(b=>b.id===curBranch)?curBranch:'main'}
function setBranch(id){if(staffBranch()){toast('သင့်ဆိုင်ခွဲက '+branchName(staffBranch())+' ပဲ သုံးလို့ရတယ်');return}curBranch=id;localStorage.setItem('posBranch',id);cart={};orderCart={};render();toast('ဆိုင်ခွဲ: '+branchName(id))}
function stockOf(p,bid){bid=bid||curBranchId();return bid==='main'?(p.stock||0):((p.branchStock||{})[bid]||0)}
function setStockOf(p,qty,bid){bid=bid||curBranchId();if(bid==='main')p.stock=qty;else{p.branchStock=p.branchStock||{};p.branchStock[bid]=qty}}
function addStockOf(p,delta,bid){setStockOf(p,stockOf(p,bid)+delta,bid)}
function saleBranch(x){return x.branchId||'main'}
function inCurBranch(x){return branches().length<2||saleBranch(x)===curBranchId()}
function addBranch(){if(!isOwner()){toast('ဆိုင်ရှင်ပဲ ထည့်လို့ရတယ်');return}const n=document.getElementById('brName').value.trim();if(!n){toast('ဆိုင်ခွဲနာမည် ထည့်ပါ');return}
 if(!db.settings.branches)db.settings.branches=[{id:'main',name:'ဆိုင်မကြီး'}];
 if(db.settings.branches.some(b=>b.name===n)){toast('ဒီနာမည် ရှိပြီးသား');return}
 db.settings.branches.push({id:'b'+Date.now(),name:n});document.getElementById('brName').value='';save();render();toast('ဆိုင်ခွဲ ထည့်ပြီးပြီ ✓ — အပေါ်မှာ ရွေးပြီး stock သွင်းပါ')}
function renameBranch(id){const b=branches().find(x=>x.id===id);const n=prompt('ဆိုင်ခွဲနာမည် အသစ်',b.name);if(!n||!n.trim())return;
 if(!db.settings.branches)db.settings.branches=[{id:'main',name:'ဆိုင်မကြီး'}];
 db.settings.branches.find(x=>x.id===id).name=n.trim();save();render()}
function delBranch(id){if(id==='main'){toast('ဆိုင်မကြီး ဖျက်လို့မရပါ');return}
 if(!confirm(branchName(id)+' ကို ဖျက်မလား? အဲဒီဆိုင်ခွဲ stock မှတ်တမ်း ပျောက်မယ်'))return;
 db.settings.branches=branches().filter(b=>b.id!==id);
 db.products.forEach(p=>{if(p.branchStock)delete p.branchStock[id]});
 (db.staff||[]).forEach(x=>{if(x.branch===id)x.branch=null});db.settings.staff=db.staff;
 if(curBranch===id){curBranch='main';localStorage.setItem('posBranch','main')}
 save();render();toast('ဆိုင်ခွဲ ဖျက်ပြီးပြီ')}
function renderAccount(){const el=document.getElementById('accountInfo');if(!el)return;const u=(typeof cloudUser!=='undefined')?cloudUser:null;const created=u&&u.metadata&&u.metadata.creationTime?new Date(u.metadata.creationTime).toLocaleDateString('en-GB'):'—';
 el.innerHTML=[['Account Email',u?u.email:'—'],['ဆိုင်အမည်',(db.settings||{}).shopName||'—'],['လက်ရှိ ဆိုင်ခွဲ',branchName(curBranchId())],['Account ဖွင့်ရက်',created],['Cloud',u?'ချိတ်ထားတယ် ✓':'မချိတ်ထားပါ']].map(([k,v])=>`<div class="totalrow"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}
async function sendPasswordReset(){if(!ownerOnly())return;const u=cloudUser;if(!u||!u.email){toast('Account မဝင်ထားပါ');return}if(!confirm(u.email+' ဆီ password reset link ပို့မလား?'))return;try{await firebase.auth().sendPasswordResetEmail(u.email);toast('Email ပို့ပြီးပြီ ✓')}catch(e){toast('Email ပို့မရဘူး — လိုင်း စစ်ပါ')}}
function renderBranchBar(){renderAccount();
 const bar=document.getElementById('branchBar');if(!bar)return;
 const bs=branches();
 bar.style.display=bs.length>1?'flex':'none';
 bar.innerHTML='<b style="font-size:14px">🏪 ဆိုင်ခွဲ</b>'+bs.map(b=>`<span onclick="setBranch('${b.id}')" style="cursor:pointer;padding:8px 14px;border-radius:999px;font-size:14px;font-weight:700;${curBranchId()===b.id?'background:var(--navy);color:#fff':'background:#eef2f7'}">${esc(b.name)}</span>`).join('')+(staffBranch()?'<small style="color:var(--mut)">(သင့်ဆိုင်ခွဲ သတ်မှတ်ထားတယ်)</small>':'');
 const bl=document.getElementById('branchList');
 if(bl)bl.innerHTML=bs.map(b=>`<div class="item"><span><b>${esc(b.name)}</b><small>${b.id==='main'?'ဆိုင်မကြီး':'ဆိုင်ခွဲ'} · ပစ္စည်း stock စုစုပေါင်း ${db.products.reduce((a,p)=>a+stockOf(p,b.id),0)} ခု</small></span><span><button class="minibtn" onclick="renameBranch('${b.id}')">နာမည်ပြင်</button>${b.id!=='main'&&isOwner()?` <button class="minibtn danger" onclick="delBranch('${b.id}')">ဖျက်</button>`:''}</span></div>`).join('');
 const sb=document.getElementById('stBranch');
 if(sb){const cur=sb.value;sb.innerHTML='<option value="">ဆိုင်ခွဲ မသတ်မှတ်</option>'+bs.map(b=>`<option value="${b.id}">${esc(b.name)}</option>`).join('');sb.value=cur}
}
function logStock(p,change,type,note,bid){
  const now=new Date();bid=bid||curBranchId();
  db.stockLog.push({id:Date.now()+Math.random(),day:todayKey(),time:now.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),product:p.name,change,after:stockOf(p,bid),type,note:note||'',branch:branchName(bid),branchId:bid});
}
let cart={},payMethod='ငွေသား',editId=null,menuId=null,priceMode='retail';
function prodPrice(p){return priceMode==='wholesale'&&p.wsPrice?p.wsPrice:p.price}
function setPriceMode(m){priceMode=m;document.querySelectorAll('#priceToggle span').forEach(x=>x.classList.toggle('on',x.dataset.m===m));render()}
function toast(m){const t=document.getElementById('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2300)}
function go(v){
  document.querySelectorAll('.view').forEach(s=>s.classList.toggle('on',s.id==='v-'+v));
  document.querySelectorAll('#sideNav div,#bottomNav div').forEach(d=>d.classList.toggle('on',d.dataset.v===v));
  window.scrollTo(0,0);render();
}
document.querySelectorAll('#sideNav div,#bottomNav div').forEach(d=>d.onclick=()=>go(d.dataset.v));
document.querySelectorAll('.pay').forEach(p=>p.onclick=()=>{payMethod=p.dataset.pay;document.querySelectorAll('.pay').forEach(x=>x.classList.toggle('on',x===p))});

function handleBarcode(e){
  if(e.key!=='Enter')return;
  const code=e.target.value.trim();
  const p=db.products.find(x=>x.barcode===code);
  if(p){addCart(p.id);toast('တွေ့ပြီ — '+p.name)}else toast('Barcode မတွေ့ပါ');
  e.target.value='';
}
/* Code 39 barcode bars */
const C39={'0':'nnnwwnwnn','1':'wnnwnnnnw','2':'nnwwnnnnw','3':'wnwwnnnnn','4':'nnnwwnnnw','5':'wnnwwnnnn','6':'nnwwwnnnn','7':'nnnwnnwnw','8':'wnnwnnwnn','9':'nnwwnnwnn','A':'wnnnnwnnw','B':'nnwnnwnnw','C':'wnwnnwnnn','D':'nnnnwwnnw','E':'wnnnwwnnn','F':'nnwnwwnnn','G':'nnnnnwwnw','H':'wnnnnwwnn','I':'nnwnnwwnn','J':'nnnnwwwnn','K':'wnnnnnnww','L':'nnwnnnnww','M':'wnwnnnnwn','N':'nnnnwnnww','O':'wnnnwnnwn','P':'nnwnwnnwn','Q':'nnnnnnwww','R':'wnnnnnwwn','S':'nnwnnnwwn','T':'nnnnwnwwn','U':'wwnnnnnnw','V':'nwwnnnnnw','W':'wwwnnnnnn','X':'nwnnwnnnw','Y':'wwnnwnnnn','Z':'nwwnwnnnn','-':'nwnnnnwnw','.':'wwnnnnwnn',' ':'nwwnnnwnn','*':'nwnnwnwnn'};
function barcodeHTML(code,unit){unit=unit||1;
  const clean=('*'+String(code).toUpperCase().replace(/[^0-9A-Z\-. ]/g,'')+'*');
  let bars='';
  for(const ch of clean){
    const pat=C39[ch]||C39['-'];
    for(let i=0;i<9;i++){
      const w=(pat[i]==='w'?3:1.4)*unit;
      if(i%2===0)bars+=`<i style="width:${w}px"></i>`;
      else bars+=`<i style="width:${w}px;background:transparent"></i>`;
    }
    bars+='<i style="width:'+(1.4*unit)+'px;background:transparent"></i>';
  }
  return `<div class="bc-bars">${bars}</div>`;
}
function openSheet(html){
  document.getElementById('sheetContent').innerHTML=html;
  document.getElementById('printArea').innerHTML=html;
  const pb=document.querySelector('#sheetModal .btn.teal');if(pb)pb.style.display='';
  document.getElementById('sheetModal').style.display='flex';
}
function closeSheet(){document.getElementById('sheetModal').style.display='none';
  /* clear sheet/print DOM so short-lived receipt URLs are never left sitting in the page */
  document.getElementById('sheetContent').innerHTML='';document.getElementById('printArea').innerHTML='';
  const pb=document.querySelector('#sheetModal .btn.teal');if(pb)pb.style.display='';}
function printSheet(){window.print()}
let labelProdId=null,labelSize='short';
const LABEL_SIZES={short:{cols:4,unit:.62,label:'အတို'},medium:{cols:3,unit:.85,label:'အလတ်'},long:{cols:2,unit:1.15,label:'အရှည်'}};
function showBarcode(id){
  const p=db.products.find(x=>x.id===id);
  if(!p.barcode){toast('Barcode နံပါတ် မရှိသေးပါ');return}
  labelProdId=id;
  openSheet(`<div style="text-align:left"><b style="font-size:17px">${esc(p.name)}</b>
  <div style="color:var(--mut);font-size:13px;margin:3px 0 13px">Barcode label ထုတ်ရန် · Stock လက်ကျန် ${stockOf(p)} ခု</div>
  <label>အရေအတွက်</label>
  <div class="qtyrow"><button onclick="labelQty(-10)">−10</button><button onclick="labelQty(-1)">−</button>
  <input id="labelQtyInput" type="number" value="24" min="1" max="500" oninput="renderLabels()">
  <button onclick="labelQty(1)">＋</button><button onclick="labelQty(10)">+10</button></div>
  <label>မျဉ်းအရှည် (Label အရွယ်)</label>
  <div class="sizeopts">
    <div class="sizeopt" data-size="short" onclick="setLabelSize('short')">အတို<small>တစ်တန်း ၄ ခု · အထုပ်ငယ်</small></div>
    <div class="sizeopt" data-size="medium" onclick="setLabelSize('medium')">အလတ်<small>တစ်တန်း ၃ ခု · ပုံမှန်</small></div>
    <div class="sizeopt" data-size="long" onclick="setLabelSize('long')">အရှည်<small>တစ်တန်း ၂ ခု · အထုပ်ကြီး</small></div>
  </div>
  <div id="labelPreview"></div></div>`);
  renderLabels();
}
function setLabelSize(sz){labelSize=sz;renderLabels()}
function labelQty(d){
  const inp=document.getElementById('labelQtyInput');
  inp.value=Math.min(500,Math.max(1,(+inp.value||1)+d));
  renderLabels();
}
function renderLabels(){
  const p=db.products.find(x=>x.id===labelProdId);
  const qty=Math.min(500,Math.max(1,+document.getElementById('labelQtyInput').value||1));
  const sz=LABEL_SIZES[labelSize];
  document.querySelectorAll('.sizeopt').forEach(o=>o.classList.toggle('on',o.dataset.size===labelSize));
  const cell=`<div class="label-cell"><b style="font-size:12px">${esc(p.name)}</b>${barcodeHTML(p.barcode,sz.unit)}<div style="letter-spacing:2px;font-size:11px">${p.barcode}</div><b>${fmt(p.price)} ကျပ်</b></div>`;
  const grid=`<div class="label-grid" style="grid-template-columns:repeat(${sz.cols},minmax(0,1fr))">${cell.repeat(qty)}</div>`;
  document.getElementById('labelPreview').innerHTML=grid;
  document.getElementById('printArea').innerHTML=grid;
  const btn=document.querySelector('#sheetModal .btn.teal');
  if(btn)btn.textContent='Print ထုတ်မည် ('+qty+' ခု · '+sz.label+')';
}
let lastReceipt=null;
function showReceipt(s){
  lastReceipt=s;
  const rows=s.items.map(i=>`<div class="r"><span>${i.name} ×${i.qty}</span><span>${fmt(i.price*i.qty)}</span></div>`).join('');
  const payRows=s.split?
    [['ငွေသား',s.split.cash],['KPay',s.split.kpay],['WavePay',s.split.wave],['ကြွေး',s.split.credit]]
      .filter(x=>x[1]>0).map(x=>`<div class="r"><span>${x[0]}</span><span>${fmt(x[1])}</span></div>`).join('')
    :`<div class="r"><span>${s.pay}</span><span>${fmt(s.total)}</span></div>`;
  openSheet(`<div class="receipt"><h2>${db.settings.shopName}</h2><div class="c">${db.settings.address?db.settings.address+'<br>':''}${db.settings.phone?db.settings.phone+'<br>':''}${s.day} · ${s.time}</div><hr>${rows}<hr>
  ${s.discount?`<div class="r"><span>လျှော့ဈေး ${s.discount}%</span><span>-${fmt(s.subtotal-s.total)}</span></div>`:''}
  <div class="r"><b>ကျသင့်ငွေ</b><b>${fmt(s.total)} ကျပ်</b></div><hr>${payRows}<hr><div class="c">${db.settings.footer}</div></div>
  <button class="btn teal" style="margin-top:14px" onclick="shareReceipt()">🖨 Bluetooth Print</button>
  <button class="btn" style="margin-top:9px" onclick="downloadReceipt()">ပုံ သိမ်းမည် / ပို့မည်</button>`);
}
function receiptCanvas(s){
  const W=576,pad=24,lh=44;
  const lines=[];
  lines.push({t:db.settings.shopName,b:1,c:1,size:38});
  if(db.settings.address)lines.push({t:db.settings.address,c:1,size:25});
  if(db.settings.phone)lines.push({t:db.settings.phone,c:1,size:25});
  lines.push({t:s.day+' · '+s.time,c:1,size:26});
  lines.push({dash:1});
  s.items.forEach(i=>{lines.push({l:i.name+' ×'+i.qty,r:fmt(i.price*i.qty),size:29});
    lines.push({l:'  '+fmt(i.price)+' × '+i.qty,size:24,grey:1})});
  lines.push({dash:1});
  if(s.discount)lines.push({l:'လျှော့ဈေး '+s.discount+'%',r:'-'+fmt(s.subtotal-s.total),size:29});
  lines.push({l:'ကျသင့်ငွေ',r:fmt(s.total)+' ကျပ်',b:1,size:34});
  lines.push({dash:1});
  if(s.split){[['ငွေသား',s.split.cash],['KPay',s.split.kpay],['WavePay',s.split.wave],['ကြွေး',s.split.credit]]
    .filter(x=>x[1]>0).forEach(x=>lines.push({l:x[0],r:fmt(x[1]),size:29}))}
  else lines.push({l:s.pay,r:fmt(s.total),size:29});
  lines.push({dash:1});
  lines.push({t:db.settings.footer,c:1,size:29});
  const H=pad*2+lines.length*lh+20;
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;
  const x=cv.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,W,H);x.fillStyle='#111';
  let y=pad+32;
  lines.forEach(ln=>{
    if(ln.dash){x.save();x.setLineDash([7,6]);x.strokeStyle='#888';x.beginPath();x.moveTo(pad,y-12);x.lineTo(W-pad,y-12);x.stroke();x.restore();y+=lh-14;return}
    x.font='bold '+(ln.size||29)+'px sans-serif';
    x.fillStyle=ln.grey?'#666':'#111';
    if(ln.c){x.textAlign='center';x.fillText(ln.t,W/2,y)}
    else{x.textAlign='left';x.fillText(ln.l,pad,y);
      if(ln.r){x.textAlign='right';x.fillText(ln.r,W-pad,y)}}
    y+=lh;
  });
  return cv;
}
function shareReceipt(){
  if(!lastReceipt){toast('ဘောင်ချာ မရှိသေးပါ');return}
  if(isNativeApp()){printCanvasNative(receiptCanvas(lastReceipt));return}
  receiptCanvas(lastReceipt).toBlob(async blob=>{
    const file=new File([blob],'receipt.png',{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){
      try{await navigator.share({files:[file],title:'ပြေစာ'})}catch(e){}
    }else{downloadReceipt();toast('Share မရလို့ ပုံ သိမ်းပေးထားတယ် — Easy Thermal Print ကနေ ဖွင့် print ပါ')}
  },'image/png');
}
function downloadReceipt(){
  if(!lastReceipt)return;
  const a=document.createElement('a');
  a.href=receiptCanvas(lastReceipt).toDataURL('image/png');
  a.download='receipt-'+lastReceipt.day+'.png';a.click();
}

function orderCanvas(o){
  const W=576,pad=28;const lines=[];
  const payLabel=o.paymentMethod?webPayLabel(o.paymentMethod):(o.source||'');
  lines.push({t:'Zuu Online Shop',c:1,sz:38});
  if(isWebsiteOrder(o))lines.push({t:'အော်ဒါနံပါတ်: '+String(o.id).replace(/^web_/,''),c:1,sz:26});
  if(payLabel)lines.push({t:payLabel,c:1,sz:24});
  lines.push({dash:1});
  lines.push({t:'အမည်: '+(o.name||'-'),sz:29});
  if(o.phone)lines.push({t:'ဖုန်း: '+o.phone,sz:29});
  if(o.township)lines.push({t:'မြို့နယ်: '+o.township,sz:29});
  if(o.busGate)lines.push({t:'ကားဂိတ်: '+o.busGate,sz:29});
  if(o.address)lines.push({t:'လိပ်စာ: '+o.address,sz:27,wrap:1})
  if(o.ts)lines.push({t:'ရက်စွဲ: '+new Date(o.ts).toLocaleString('en-GB',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Yangon'}),sz:25});
  lines.push({dash:1});
  lines.push({t:'မှာယူသည့်ပစ္စည်းများ',sz:23});
  (o.items||[]).forEach(i=>lines.push({t:i.name+' -'+i.qty,r:'= '+fmt(i.price*i.qty)+' ကျပ်',sz:27,wrap:1}));
  lines.push({solid:1});
  const prodTotal=(o.items||[]).reduce((a,i)=>a+i.price*i.qty,0);
  lines.push({t:'ပစ္စည်းဖိုး',r:fmt(prodTotal)+' ကျပ်',sz:27});
  if(o.deli)lines.push({t:o.busGate?'ဂိတ်ပို့ခ':'ပို့ခ',r:fmt(o.deli)+' ကျပ်',sz:27});
  lines.push({t:'စုစုပေါင်း',r:fmt(o.total)+' ကျပ်',sz:29});
  const paid=o.status==='ငွေမဝင်ပါ'?0:(o.deposit>0?o.deposit:(o.paidClaimed||0));const paidLabel=o.deposit>0?(o.paymentMethod==='full_product'?'ပစ္စည်းဖိုး ပေးပြီး':o.paymentMethod==='deposit'?'စရံ ပေးပြီး':'ပေးပြီး'):'ငွေလွှဲထားသည်ဟု ပြောထား';
  if(paid)lines.push({t:paidLabel,r:fmt(paid)+' ကျပ်',sz:27});
  const collect=Math.max(0,orderRemaining(o));
  const prodRemain=Math.max(0,collect-(o.deli||0));const deliRemain=Math.max(0,collect-prodRemain);
  lines.push({t:'ကျန်ငွေ',r:fmt(collect)+' ကျပ်',sz:27});
  lines.push({box:collect,prodRemain,deliRemain});
  lines.push({t:'ကျေးဇူးတင်ပါတယ်',c:1,sz:25});
  const H=lines.reduce((a,l)=>a+(l.box!=null?172:l.dash||l.solid?28:l.wrap?92:46),70);
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;
  const x=cv.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,W,H);x.fillStyle='#000';x.strokeStyle='#000';
  let y=52;lines.forEach(ln=>{
    if(ln.dash){if(x.setLineDash)x.setLineDash([8,7]);x.lineWidth=2;x.beginPath();x.moveTo(pad,y-14);x.lineTo(W-pad,y-14);x.stroke();if(x.setLineDash)x.setLineDash([]);y+=28;return}
    if(ln.solid){x.lineWidth=3;x.beginPath();x.moveTo(pad,y-14);x.lineTo(W-pad,y-14);x.stroke();y+=28;return}
    if(ln.box!=null){x.lineWidth=4;if(x.strokeRect)x.strokeRect(pad,y-32,W-pad*2,150);
      x.textAlign='center';x.font='bold 25px sans-serif';x.fillText('Deli ကောက်ခံရမည့်ငွေ',W/2,y+8);
      x.font='bold 52px sans-serif';x.fillText(fmt(ln.box)+' ကျပ်',W/2,y+62);
      x.font='bold 26px sans-serif';x.fillText('ပစ္စည်းကျန် '+fmt(ln.prodRemain||0)+' + Deli ခ '+fmt(ln.deliRemain||0),W/2,y+100);
      y+=172;return}
    x.font='bold '+(ln.sz||27)+'px sans-serif';
    if(ln.wrap&&x.measureText){const maxW=W-pad*2-(ln.r?x.measureText(ln.r).width+18:0);const words=String(ln.t).split(/\s+/);let cur='';const rows=[];
      words.forEach(w=>{const t=cur?cur+' '+w:w;if(x.measureText(t).width>maxW&&cur){rows.push(cur);cur=w}else cur=t});if(cur)rows.push(cur);
      x.textAlign='left';rows.forEach((r,i)=>x.fillText(r,pad,y+i*42));
      if(ln.r){x.textAlign='right';x.fillText(ln.r,W-pad,y+(rows.length-1)*42)}
      y+=Math.max(46,rows.length*42+8);return}
    if(ln.c){x.textAlign='center';x.fillText(ln.t,W/2,y)}else{x.textAlign='left';x.fillText(ln.t,pad,y);
      if(ln.r){x.textAlign='right';x.fillText(ln.r,W-pad,y)}}
    y+=46;});
  return cv;
}
function printOrder(id){
  const o=db.onlineOrders.find(v=>String(v.id)===String(id));if(!o)return;
  if(isNativeApp()){printCanvasNative(orderCanvas(o));return}
  orderCanvas(o).toBlob(async blob=>{
    const file=new File([blob],'voucher.png',{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){
      try{await navigator.share({files:[file],title:'ဘောင်ချာ'})}catch(e){}
    }else{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='voucher-'+id+'.png';a.click();toast('ပုံ သိမ်းပေးထားတယ် — Easy Thermal Print ကနေ ဖွင့် print ပါ')}
  },'image/png');
}


function dayStartMin(){const v=(db.settings&&db.settings.businessDayStart)||'06:00';const m=/^(\d{1,2}):(\d{2})$/.exec(v);return m?Math.min(1439,+m[1]*60+ +m[2]):360}
function orderTs(o){const t=+(o.ts||o.createdAt||0);return Number.isFinite(t)&&t>0?t:0}
function businessDayKey(ts){const d=new Date(ts+ (6*60+30-dayStartMin())*60000);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')}
function orderSeqList(){const asc=db.onlineOrders.slice().sort((a,b)=>orderTs(a)-orderTs(b));const counts={};const seq=new Map();asc.forEach(o=>{const k=businessDayKey(orderTs(o));counts[k]=(counts[k]||0)+1;seq.set(o,{seq:counts[k],day:k})});return asc.slice().reverse().map(o=>({o,seq:seq.get(o).seq,day:seq.get(o).day,count:counts[seq.get(o).day]}))}
function orderTimeLabel(o){const t=orderTs(o);return t?new Date(t).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Yangon'}):''}
function dayLabel(k){const d=new Date(k+'T12:00:00Z');return d.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}
function paidToday(){return db.sales.filter(s=>s.day===todayKey()&&s.pay!=='ကြွေး'&&inCurBranch(s))}
function applySettings(){
  const st=db.settings;
  document.getElementById('sideShopName').textContent=st.shopName||'BuildMM POS';
  document.getElementById('dashShopName').textContent=st.shopName||'BuildMM POS';
  const f={setShopName:st.shopName,setOwner:st.owner,setPhone:st.phone,setAddress:st.address,setFooter:st.footer,setDayStart:st.businessDayStart||'06:00'};
  Object.keys(f).forEach(id=>{const el=document.getElementById(id);if(el&&document.activeElement!==el)el.value=f[id]||''});
}
function saveSettings(){
  const prev=db.settings||{};
  db.settings={staff:prev.staff,ownerPin:prev.ownerPin,branches:prev.branches,shopName:document.getElementById('setShopName').value.trim()||'BuildMM POS',
    owner:document.getElementById('setOwner').value.trim(),phone:document.getElementById('setPhone').value.trim(),
    address:document.getElementById('setAddress').value.trim(),footer:document.getElementById('setFooter').value.trim()||'ကျေးဇူးတင်ပါတယ်',businessDayStart:(document.getElementById('setDayStart')||{}).value||prev.businessDayStart||'06:00'};
  save();applySettings();toast('ဆိုင်အချက်အလက် သိမ်းပြီးပြီ ✓');
}
let orderTab='wait';let prepOpen=false;function togglePrep(){prepOpen=!prepOpen;render()}
function orderGroup(o){return o.status==='အတည်ပြုပြီး'||o.status==='ပို့ပြီး'?'ok':o.status==='ငွေမဝင်ပါ'||o.status==='ငြင်း'?'fail':'wait'}
function setOrderTab(t){orderTab=t;render()}
function deleteOrder(id){const o=db.onlineOrders.find(x=>String(x.id)===String(id));if(!o)return;
 if(orderGroup(o)!=='fail'){toast('ငွေမဝင် အော်ဒါပဲ ပယ်ဖျက်နိုင်တယ်');return}
 if(!confirm('ဒီအော်ဒါကို ပယ်ဖျက်မှာ သေချာလား?\n'+(o.name||'')+'\nဖျက်ပြီးရင် စာရင်းထဲက ပျောက်သွားမယ်'))return;
 db.onlineOrders=db.onlineOrders.filter(x=>String(x.id)!==String(id));
 db.settings=db.settings||{};db.settings.deletedKeys=[...new Set([...(db.settings.deletedKeys||[]),'onlineOrders/'+id])].slice(-500);
 save();render();toast('ပယ်ဖျက်ပြီးပြီ ✓')}
function confirmManualOrder(id){const o=db.onlineOrders.find(x=>String(x.id)===String(id));if(!o)return{ok:false,error:'အော်ဒါ မတွေ့ပါ'};
 if(o.status!=='ငွေစစ်ရန်')return{ok:false,error:'ငွေစစ်ရန် အခြေအနေမှာ မရှိတော့ပါ'};
 if(o.saleRecorded||o.stockDeducted)return{ok:false,error:'အတည်ပြုပြီးသား — နှစ်ခါ မလုပ်ပါ'};
 const lines=[];for(const i of (o.items||[])){const p=i.productId?db.products.find(x=>x.id===i.productId):db.products.find(x=>x.name===i.name);
  if(!p)return{ok:false,error:i.name+' — POS ပစ္စည်း မတွေ့ပါ'};
  if(!(Number(p.cost)>0))return{ok:false,error:p.name+' — အရင်းဈေး မသတ်မှတ်ရသေးပါ'};
  lines.push({i,p})}
 const need={};lines.forEach(({i,p})=>need[p.id]=(need[p.id]||0)+i.qty);
 for(const {p} of lines)if(stockOf(p,saleBranch(o))<need[p.id])return{ok:false,error:p.name+' — stock မလုံလောက်'};
 const now=Date.now(),verified=Math.min(o.total,Math.max(0,o.paidClaimed||0)),collect=Math.max(0,o.total-verified);
 lines.forEach(({i,p})=>{addStockOf(p,-i.qty,saleBranch(o));logStock(p,-i.qty,'အော်ဒါ',(o.source||'')+' '+(o.name||''),saleBranch(o))});
 o.status='အတည်ပြုပြီး';o.deposit=verified;o.depMethod=verified>0?(o.depMethod||'ငွေသား'):'';o.depositTs=now;o.collectAmount=collect;o.stockDeducted=true;o.saleRecorded=true;o.confirmedAt=now;
 const cost=lines.reduce((a,{i,p})=>a+p.cost*i.qty,0);
 db.sales.push({id:'manual_sale_'+o.id,ts:now,day:todayKey(),time:new Date(now).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),items:lines.map(({i,p})=>({name:p.name,qty:i.qty,price:i.price,cost:p.cost,productId:p.id})),subtotal:o.total,discount:0,total:o.total,profit:(o.total-(o.deli||0))-cost,pay:'ရော',split:{cash:collect,kpay:0,wave:0,credit:0},cust:null,staff:currentStaff,source:o.source,onlineOrder:o.id,deposit:verified,depMethod:o.depMethod,collectAmount:collect,branch:branchName(saleBranch(o)),branchId:saleBranch(o)});
 save();render();return{ok:true,order:o}}
function askManualConfirm(id){const o=db.onlineOrders.find(x=>String(x.id)===String(id));if(!o)return;
 if(!confirm('အတည်ပြုမလား?\nStock လျော့ပြီး အရောင်း/အမြတ် စာရင်းဝင်မယ်'))return;
 const r=confirmManualOrder(id);toast(r.ok?'အတည်ပြုပြီးပြီ ✓ ကောက်ခံရန် '+fmt(r.order.collectAmount)+' ကျပ်':r.error)}
function askManualFail(id){const o=db.onlineOrders.find(x=>String(x.id)===String(id));if(!o)return;
 if(!confirm('ငွေမဝင်ပါ လို့ မှတ်မလား?\nStock မလျှော့ပါ၊ အရောင်း မမှတ်ပါ။'))return;
 o.status='ငွေမဝင်ပါ';o.deposit=0;o.collectAmount=0;o.paymentFailedAt=Date.now();save();render();toast('ငွေမဝင်ပါ မှတ်ပြီးပြီ')}
function render(){normDb();
  applySettings();renderBranchBar();
  const d=new Date();
  document.getElementById('todayLabel').textContent='ဒီနေ့ · '+d.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  const ts=paidToday(),recv=s=>s.onlineOrder?(s.deposit||0):s.total-(s.split?s.split.credit:0),sum=ts.reduce((a,s)=>a+recv(s),0),prof=ts.reduce((a,s)=>a+(s.total>0?s.profit*recv(s)/s.total:s.profit),0);
  document.getElementById('kSales').textContent='MMK '+fmt(sum);
  document.getElementById('kSalesSub').textContent='အရောင်း '+ts.length+' ခု ပြီးစီး';
  document.getElementById('kProfit').textContent=isOwner()?fmt(prof):'•••';
  if(db.settings&&db.settings.staff)db.staff=db.settings.staff;if(!currentStaff&&!(db.staff||[]).length&&!(db.settings&&db.settings.ownerPin))currentStaff='ဆိုင်ရှင်';const sl=document.getElementById('staffList');if(sl)sl.innerHTML=(db.staff||[]).map((x,i)=>`<div class="item"><span><b>${esc(x.name)}</b><small>Staff · PIN ••••${x.branch?' · '+esc(branchName(x.branch)):''}</small></span>${isOwner()?`<button class="minibtn danger" onclick="delStaff(${i})">ဖျက်</button>`:''}</div>`).join('')||'<div class="empty">Staff မရှိသေးပါ — အခု သုံးနေသူ: '+currentStaff+'</div>';
  document.getElementById('kLow').textContent=db.products.filter(p=>stockOf(p)<=10).length;
  document.getElementById('kCredit').textContent=fmt(db.customers.reduce((a,c)=>a+(c.credit||0),0))+' ကျပ်';
  document.getElementById('orderBadge').textContent=db.orders.filter(o=>!o.deposit).length;
  const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const last7=[...Array(7)].map((_,i)=>{const d=new Date();d.setDate(d.getDate()-(6-i));return d});
  const vals=last7.map(d=>{const k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');return db.sales.filter(x=>x.day===k&&x.pay!=='ကြွေး'&&inCurBranch(x)).reduce((a,x)=>a+x.total,0)});
  const max=Math.max(...vals,1);
  document.getElementById('chart').innerHTML=vals.map((v,i)=>{const d=last7[i];
    const day=days[d.getDay()];
    const cls=i===6?'hot':(v===max?'navy':'');
    return `<div class="bar ${cls}"><i style="height:${Math.max(6,Math.round(v/max*92))}px"></i>${day}</div>`;
  }).join('');
  document.getElementById('dashOrders').innerHTML=orderSeqList().slice(0,3).map(x=>x.o).map(o=>
    `<div class="item"><span><b>${esc(o.name||'အမည်မသိ')}</b>${isWebsiteOrder(o)?' <span class="webbadge">🌐 Website</span>':''}<small>${(o.items||[]).map(i=>esc(i.name)+' ×'+esc(i.qty)).join(' · ')}</small></span><span class="${isWebAwaiting(o)?'tag2':o.status==='အတည်ပြုပြီး'?'tag':o.status==='ငွေမဝင်ပါ'?'tag3':o.deposit>0?'tag':'tag2'}">${isWebAwaiting(o)?'ငွေစစ်ရန်':o.status==='အတည်ပြုပြီး'||o.status==='ငွေမဝင်ပါ'?esc(o.status):o.deposit>0?'စရံရပြီး':'စရံစောင့်'}</span></div>`).join('')||'<div class="empty">အော်ဒါ မရှိသေးပါ</div>';
  const expSoon=db.products.filter(p=>p.expiry&&Math.ceil((new Date(p.expiry)-new Date(todayKey()))/86400000)<=7);
  document.getElementById('expiryWarn').innerHTML=expSoon.length?
   `<div style="background:#fef6e0;border:1.5px solid #f2d38a;border-radius:16px;padding:14px;font-size:14px;margin-bottom:14px;line-height:1.7">⚠️ <b>သက်တမ်းကုန်ခါနီး ${expSoon.length} မျိုး</b><br>${expSoon.map(p=>p.name+' — '+p.expiry).join(' · ')}</div>`:'';
  const ob=document.getElementById('orderBadge');if(ob)ob.textContent=db.onlineOrders.filter(o=>o.status==='စောင့်'||o.status==='ငွေစစ်ရန်').length;
  const sold={};db.sales.filter(inCurBranch).forEach(s=>s.items.forEach(i=>sold[i.name]=(sold[i.name]||0)+i.qty));
  const top=Object.entries(sold).sort((a,b)=>b[1]-a[1]).slice(0,3);
  document.getElementById('dashTop').innerHTML=top.length?top.map(([n,q])=>`<div class="item"><span>${esc(n)}</span><b>${q} ခု</b></div>`).join(''):'<div class="empty">ဒီနေ့ အရောင်း မရှိသေးပါ</div>';
  const q=(document.getElementById('searchProd').value||'').trim();
  document.getElementById('sellGrid').innerHTML=db.products.filter(p=>p.name.includes(q)).map(p=>
    `<div class="prod ${stockOf(p)<=0?'out':''} ${cart[p.id]?'sel':''}" onclick="addCart(${p.id})">${cart[p.id]?`<span class="check">✓</span><span class="badge">${cart[p.id]}</span>`:''}${esc(p.name)}<b>${fmt(prodPrice(p))}</b><small>${priceMode==='wholesale'&&p.wsPrice?'လက်လီ '+fmt(p.price):'လက်ကျန် '+stockOf(p)+' ခု'}</small></div>`).join('')||'<div class="empty">ပစ္စည်း မတွေ့ပါ</div>';
  const sel=document.getElementById('selCustomer'),cur=sel.value;
  sel.innerHTML='<option value="">Customer မရွေး</option>'+db.customers.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('');
  sel.value=cur;
  renderCart();
  const _tabs=[['wait','🆕 ငွေစစ်ရန်'],['ok','✅ အတည်ပြု'],['fail','❌ ငွေမဝင်'],['all','📋 အားလုံး']];
  document.getElementById('orderTabs').innerHTML=_tabs.map(([k,l])=>`<button class="ordertab ${orderTab===k?'on':''}" onclick="setOrderTab('${k}')">${l}<b>${k==='all'?db.onlineOrders.length:db.onlineOrders.filter(o=>orderGroup(o)===k).length}</b></button>`).join('');
  let _prep='';if(orderTab==='ok'){const _byDay={};orderSeqList().filter(x=>orderGroup(x.o)==='ok').forEach(({o,day})=>{const d=_byDay[day]=_byDay[day]||{orders:0,items:{}};d.orders++;(o.items||[]).forEach(i=>d.items[i.name]=(d.items[i.name]||0)+(i.qty||0))});
    _prep=`<button class="prepbtn" onclick="togglePrep()">📦 ပို့ရမယ့် ပစ္စည်းစာရင်း ကြည့်မယ် <span>${prepOpen?'⌃':'⌄'}</span></button>`+(prepOpen?Object.keys(_byDay).sort().reverse().map(day=>{const d=_byDay[day];const rows=Object.entries(d.items).sort((a,b)=>b[1]-a[1]);return `<div class="prepbox"><b>📦 ${dayLabel(day)} ပို့ရမယ့် ပစ္စည်းစာရင်း</b><small>အတည်ပြုပြီး အော်ဒါ ${d.orders} ခုက စုစုပေါင်း</small>${rows.map(([n,q])=>`<div class="preprow"><span>${esc(n)}</span><b>× ${q}</b></div>`).join('')}<div class="preptotal"><span>စုစုပေါင်း</span><span>${rows.reduce((a,r)=>a+r[1],0)} ခု</span></div></div>`}).join(''):'')}
  let _lastDay='';document.getElementById('orderList').innerHTML=_prep+orderSeqList().filter(x=>orderTab==='all'||orderGroup(x.o)===orderTab).map(({o,seq,day,count})=>{const dayHead=day!==_lastDay?(_lastDay=day,`<div class="dayhead"><b>📅 ${dayLabel(day)}</b><span class="daycount">အော်ဒါ ${count} ခု</span><i></i></div>`):'';
    const refused=db.onlineOrders.filter(x=>x.phone&&x.phone===o.phone&&x.status==='ငြင်း').length;
    const web=isWebsiteOrder(o),webWait=isWebAwaiting(o),mapWarn=web?webMapWarnings(o):[];
    const idArg=esc(JSON.stringify(o.id)); /* string-ID safe: 'web_ZUU-…' stays quoted, manual numeric id stays numeric */
    const webDetail=web?`<div class="webdetail">
       <span>အော်ဒါနံပါတ်: ${esc(String(o.id||'').replace(/^web_/,''))}</span>
       ${o.paidClaimed!=null?`<span>ငွေလွှဲထားသည်ဟု ပြောထား: <b>${fmt(o.paidClaimed)} ကျပ်</b></span>`:''}
       ${o.status==='အတည်ပြုပြီး'?`<span>အတည်ပြုပြီး စရံ: <b>${fmt(o.deposit||0)} ကျပ်${o.depMethod?' ('+esc(o.depMethod)+')':''}</b></span>`:''}
       <span>ကောက်ခံရန်: <b>${fmt(orderRemaining(o))} ကျပ်</b></span>
       ${o.paymentMethod?`<span>ငွေပေးချေမှု: ${esc(webPayLabel(o.paymentMethod))}</span>`:''}
       ${o.township?`<span>မြို့နယ်: ${esc(o.township)}</span>`:''}
       ${o.busGate?`<span>ကားဂိတ်: ${esc(o.busGate)}</span>`:''}
       ${!o.busGate&&webDeliveryLabel(o.deliveryType)?`<span>ပို့ရန်: ${esc(webDeliveryLabel(o.deliveryType))}</span>`:''}
      </div>`:'' ;
    return dayHead+`<div class="prodcard ordercard"><div class="ordertop"><div class="seqbox"><small>နံပါတ်</small><b>${seq}</b></div><div class="ordermain"><div class="orderhead"><b>${esc(o.name||'အမည်မသိ')}${web?'':' · '+esc(o.source||'')}</b>${web?'<span class="webbadge">🌐 Website</span>':o.source==='Viber'?'<span class="viberbadge">💜 Viber</span>':''}${branches().length>1?'<span class="tag2">'+esc(branchName(saleBranch(o)))+'</span>':''}${orderTimeLabel(o)?'<span class="ordertime">'+orderTimeLabel(o)+'</span>':''}</div>
     <small>${(o.items||[]).map(i=>esc(i.name)+' ×'+esc(i.qty)).join(' · ')}${o.address?' · '+esc(o.address):''}${o.phone?' · '+esc(o.phone):''}</small>
     ${webDetail}
     ${mapWarn.length?`<div class="webwarn">⚠️ POS ပစ္စည်း ချိတ်ဆက်မှု စစ်ရန်: ${mapWarn.map(w=>esc(w)).join(' · ')}</div>`:''}
     <div class="prodrow"><b>${web?'ကောက်ခံရန် ကျန်ငွေ':'ကျန်ငွေ'} ${fmt(orderRemaining(o))} ကျပ်</b>
     <span class="${o.status==='ပို့ပြီး'||o.status==='အတည်ပြုပြီး'?'tag':o.status==='ငြင်း'||o.status==='ငွေမဝင်ပါ'?'tag3':webWait?'tag2':o.deposit>0?'tag':'tag2'}">${webWait?'ငွေစစ်ရန်':o.status!=='စောင့်'?esc(o.status):o.deposit>0?'စရံရပြီး '+fmt(o.deposit)+(o.depMethod?' ('+esc(o.depMethod)+')':''):'စရံစောင့်'}</span></div>
     ${refused&&o.status==='စောင့်'?`<div style="margin-top:8px"><span class="tag3">COD ငြင်းဖူး ${refused} ကြိမ် — စရံကြိုတောင်းပါ</span></div>`:''}
     <div style="display:flex;gap:8px;margin-top:11px"><button class="minibtn" style="flex:1;padding:11px" onclick="printOrder(${idArg})">🖨 ဘောင်ချာ ထုတ်မည်</button>${web&&!webWait&&isOwner()?`<button class="minibtn" style="flex:1;padding:11px" onclick="viewWebReceipt(${idArg})">🧾 ငွေလွှဲပြေစာ ကြည့်မည်</button>`:''}</div>
     ${webWait?(isOwner()?`<div class="webacts">
       <button class="minibtn" onclick="viewWebReceipt(${idArg})">🧾 စရံပြေစာ ကြည့်မည်</button>
       <button class="minibtn webok" onclick="openWebConfirm(${idArg})">✅ အတည်ပြုမယ်</button>
       <button class="minibtn danger" onclick="askWebPaymentFailed(${idArg})">❌ ငွေမဝင်ပါ</button></div>`
       :`<div class="webnote">ဆိုင်ရှင်ပဲ စရံစစ်ပြီး အတည်ပြုနိုင်တယ်</div>`)
       :o.status==='ငွေစစ်ရန်'?`<div class="webacts">
       <button class="minibtn webok" onclick="askManualConfirm(${idArg})">✅ အတည်ပြုမယ်</button>
       <button class="minibtn danger" onclick="askManualFail(${idArg})">❌ ငွေမဝင်ပါ</button></div>`
       :o.status==='ငွေမဝင်ပါ'||o.status==='ငြင်း'?`<div style="display:flex;gap:8px;margin-top:8px"><button class="minibtn danger" style="flex:1;padding:11px" onclick="deleteOrder(${idArg})">🗑️ ပယ်ဖျက်မည်</button></div>`
       :o.status==='စောင့်'?`<div style="display:flex;gap:8px;margin-top:8px">
       <button class="minibtn" style="flex:1;padding:11px" onclick="orderStatus(${idArg},'ပို့ပြီး')">ပို့ပြီး ✓</button>
       <button class="minibtn danger" style="flex:1;padding:11px" onclick="orderStatus(${idArg},'ငြင်း')">COD ငြင်း</button></div>`:''}
     ${web&&o.websiteSync?`<div class="websync">Website sync: ${esc({pending:'စောင့်နေဆဲ',synced:'ပြီးပြီ ✓',failed:'မရသေး'}[o.websiteSync.status]||o.websiteSync.status||'')}</div>`:''}
    </div></div></div>`}).join('')||'<div class="empty">'+(typeof cloudReady!=='undefined'&&!cloudReady?'အော်ဒါတွေ ဆွဲယူနေပါတယ်…':'အော်ဒါ မရှိသေးပါ — အောက်က ခလုတ်နဲ့ ထည့်ပါ')+'</div>';
  renderOrderGrid();
  const fd=document.getElementById('filterDate').value;
  const list=(fd?db.sales.filter(s=>s.day===fd):db.sales.slice().reverse());
  document.getElementById('salesList').innerHTML=list.map(s=>
    `<div class="item"><span><b>${fmt(s.total)} ကျပ်</b><small>${s.day} ${s.time} · ${s.pay}${branches().length>1?' · '+esc(branchName(saleBranch(s))):''} · ${s.items.map(i=>i.name+' ×'+i.qty).join(', ')}</small></span>
     <span>${s.isReturn?'<span class="tag3">ပြန်အမ်း</span>':`<button class="minibtn danger" onclick="openReturn('${s.id}')">↩ ပြန်အမ်း</button>`} <button class="minibtn" onclick='showReceipt(${JSON.stringify(s).replace(/'/g,"&#39;")})'>ပြေစာ</button></span></div>`).join('')||'<div class="empty">မှတ်တမ်း မရှိပါ</div>';
  document.getElementById('custList').innerHTML=db.customers.map(c=>{
    const pct=c.limit?Math.min(100,Math.round((c.credit||0)/c.limit*100)):0;
    return `<div class="prodcard"><b>${esc(c.name)}</b>
     <small>${c.phone||''} · ကြွေး ${fmt(c.credit||0)}${c.limit?' / limit '+fmt(c.limit):' · limit မသတ်မှတ်'}</small>
     ${c.limit?`<div style="height:9px;background:#eef2f7;border-radius:999px;margin-top:10px;overflow:hidden"><i style="display:block;height:100%;width:${pct}%;background:${pct>=100?'var(--red)':pct>=80?'#f59e0b':'var(--teal)'};border-radius:999px"></i></div>`:''}
     <div class="prodrow"><small style="color:var(--mut)">${c.limit?(c.credit>=c.limit?'limit ကျော်နေပြီ':'ထပ်ယူလို့ရတာ '+fmt(c.limit-c.credit)):'အကန့်အသတ်မရှိ'}</small>
     <span>${c.credit>0?`<button class="minibtn" onclick="payCredit(${c.id})">ဆပ်မည်</button>`:''}
     <button class="minibtn" onclick="setLimit(${c.id})">Limit</button></span></div></div>`}).join('')||'<div class="empty">Customer မရှိသေးပါ</div>';
  const pq=(document.getElementById('prodSearch').value||'').trim();
  document.getElementById('prodList').innerHTML=db.products.filter(p=>p.name.includes(pq)).map(p=>
    `<div class="prodcard"><b>${esc(p.name)}</b><small>လက်လီ ${fmt(p.price)}${p.wsPrice?' · လက်ကား '+fmt(p.wsPrice):''} ${isOwner()?' · အရင်း '+fmt(p.cost):''}</small>
     <div class="prodrow"><span><span class="${stockOf(p)<=0?'tag3':stockOf(p)<=10?'tag2':'tag'}">လက်ကျန် ${stockOf(p)}${stockOf(p)>0&&stockOf(p)<=10?' · နည်း':''}</span>${branches().length>1?'<small style="color:var(--mut)"> '+branches().map(b=>esc(b.name)+' '+stockOf(p,b.id)).join(' · ')+'</small>':''} ${expiryTag(p)}</span>
     <span class="dots" onclick="toggleMenu(${p.id})">•••</span></div></div>
     ${menuId===p.id?`<div class="pmenu">
       <div onclick="showBarcode(${p.id})">Barcode label ထုတ်မည်</div>
       <div onclick="editProduct(${p.id})">ပစ္စည်း ပြင်မည်</div>
       <div onclick="goStockAdjust(${p.id})">Stock စစ်ဆေးပြင်မည်</div>
       <div onclick="deleteProduct(${p.id})">ပစ္စည်း ဖျက်မည်</div>
     </div>`:''}`).join('')||'<div class="empty">ပစ္စည်း မတွေ့ပါ</div>';
  renderClosing();
  const opts=db.products.map(p=>`<option value="${p.id}">${esc(p.name)} (လက်ကျန် ${stockOf(p)})</option>`).join('');
  const si=document.getElementById('siProduct'),adj=document.getElementById('adjProduct');
  const siCur=si.value,adjCur=adj.value;
  si.innerHTML=opts;adj.innerHTML=opts;
  if(siCur)si.value=siCur;if(adjCur)adj.value=adjCur;
  adjShow();
  const typeTag={'ဝင်':'tag','ရောင်း':'tag3','ကြွေးရောင်း':'tag2','ပြင်':'tag2','အော်ဒါ':'tag3'};
  document.getElementById('stockLogList').innerHTML=db.stockLog.slice().reverse().slice(0,60).map(l=>
    `<div class="item"><span><b>${esc(l.product)}</b><small>${l.day} ${l.time}${branches().length>1&&l.branch?' · '+esc(l.branch):''}${l.note?' · '+l.note:''}</small></span>
     <span class="${typeTag[l.type]||'tag'}">${l.type}</span>
     <b style="color:${l.change>=0?'var(--teald)':'var(--red)'};white-space:nowrap">${l.change>=0?'+':''}${l.change} → ${l.after}</b></div>`).join('')||'<div class="empty">မှတ်တမ်း မရှိသေးပါ</div>';
}
function cartTotals(){
  let sub=0;Object.keys(cart).forEach(id=>{const p=db.products.find(x=>x.id==id);sub+=prodPrice(p)*cart[id]});
  const disc=Math.min(100,Math.max(0,+document.getElementById('discount').value||0));
  return{sub,disc,total:Math.round(sub*(1-disc/100))};
}
function renderCart(){
  const ids=Object.keys(cart),box=document.getElementById('cartItems');
  if(!ids.length){box.innerHTML='<div class="empty">ပစ္စည်း နှိပ်ပြီး ထည့်ပါ</div>';document.getElementById('cartTotal').textContent='0 ကျပ်';const cb0=document.getElementById('cartBarText');if(cb0)cb0.textContent='၀ မျိုး · 0 ကျပ်';document.querySelector('.cart')?.classList.remove('open');return}
  box.innerHTML=ids.map(id=>{const p=db.products.find(x=>x.id==id),q=cart[id];
    return `<div class="item"><span><b>${esc(p.name)}</b><small>${fmt(prodPrice(p))} × ${q}</small></span>
    <span class="qty"><button onclick="chg(${id},-1)">−</button><b>${q}</b><button onclick="chg(${id},1)">＋</button></span></div>`}).join('');
  document.getElementById('cartTotal').textContent=fmt(cartTotals().total)+' ကျပ်';
  const cb=document.getElementById('cartBarText');
  if(cb)cb.textContent=Object.keys(cart).length+' မျိုး · '+fmt(cartTotals().total)+' ကျပ်';
}
function addCart(id){const p=db.products.find(x=>x.id===id);if(stockOf(p)<=(cart[id]||0)){toast('Stock မလုံလောက်ပါ');return}cart[id]=(cart[id]||0)+1;render()}
function chg(id,d){cart[id]=(cart[id]||0)+d;if(cart[id]<=0)delete cart[id];const p=db.products.find(x=>x.id==id);if(cart[id]>stockOf(p))cart[id]=stockOf(p);render()}
function toggleSplit(){
  const b=document.getElementById('splitBox');
  b.style.display=b.style.display==='none'?'block':'none';
  if(b.style.display==='block')renderSplit();
}
function splitFillCash(){const{total}=cartTotals(),v=splitVals();document.getElementById('spCash').value=Math.max(0,total-v.kpay-v.wave-v.credit);renderSplit()}
function splitVals(){
  return {cash:+document.getElementById('spCash').value||0,kpay:+document.getElementById('spKpay').value||0,
          wave:+document.getElementById('spWave').value||0,credit:+document.getElementById('spCredit').value||0};
}
function renderSplit(){
  const{total}=cartTotals(),v=splitVals();
  const remain=total-(v.cash+v.kpay+v.wave+v.credit);
  document.getElementById('splitRemain').innerHTML=
   `<div style="background:${remain===0?'#e9f9f6':'#fef6e0'};border:1.5px solid ${remain===0?'var(--teal)':'#f2d38a'};border-radius:14px;padding:12px;font-size:14.5px;margin-bottom:11px;display:flex;justify-content:space-between"><span>ကျန်သေးတာ</span><b>${fmt(remain)} ကျပ်${remain===0?' ✓':''}</b></div>`;
}
function checkoutSplit(){
  const{total}=cartTotals(),v=splitVals();
  if(v.cash+v.kpay+v.wave+v.credit!==total){toast('စုစုပေါင်း မကိုက်သေးဘူး');return}
  if(v.credit>0&&!document.getElementById('selCustomer').value){toast('ကြွေးပါလို့ Customer ရွေးပါ');return}
  checkout(false,v);
  ['spCash','spKpay','spWave','spCredit'].forEach(i=>document.getElementById(i).value=0);
}
function checkout(credit,split){
  if(split&&Object.values(split).some(v=>v<0)){toast('ငွေပမာဏ အနှုတ် မရပါ');return}
  const ids=Object.keys(cart);if(!ids.length){toast('ပစ္စည်း အရင် ရွေးပါ');return}
  const cid=document.getElementById('selCustomer').value;
  if(credit&&!cid){toast('အကြွေးအတွက် Customer ရွေးပါ');return}
  const creditCheck=split?split.credit:credit?cartTotals().total:0;
  if(creditCheck>0&&cid){
    const c=db.customers.find(x=>x.id==cid);
    if(c&&c.limit&&(c.credit||0)+creditCheck>c.limit){
      if(!confirm('⚠️ '+c.name+' ကြွေး '+fmt(c.credit||0)+' ရှိပြီးသား\nLimit '+fmt(c.limit)+' · ဒီအရောင်း '+fmt(creditCheck)+' ထပ်ရင် '+fmt((c.credit||0)+creditCheck)+' ဖြစ်ပြီး limit ကျော်မယ်\n\nဒါပေမဲ့ ကြွေးတင်မလား?'))return;
    }
  }
  const over=ids.map(id=>db.products.find(x=>x.id==id)).filter(p=>p&&cart[p.id]>stockOf(p));
  if(over.length&&!confirm('⚠️ Stock မလုံလောက်ဘူး: '+over.map(p=>p.name+' (ကျန် '+stockOf(p)+')').join(', ')+'\nဒါပေမဲ့ ရောင်းမလား?'))return;
  const{sub,disc,total}=cartTotals();
  let costTotal=0;const items=[];
  ids.forEach(id=>{const p=db.products.find(x=>x.id==id),q=cart[id];addStockOf(p,-q);logStock(p,-q,credit?'ကြွေးရောင်း':'ရောင်း','');costTotal+=p.cost*q;items.push({name:p.name,qty:q,price:prodPrice(p),productId:p.id,cost:p.cost})});
  const now=new Date();
  const sale={id:Date.now()+Math.random(),ts:Date.now(),day:todayKey(),time:now.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),items,subtotal:sub,discount:disc,total,profit:total-costTotal,pay:split?'ရော':credit?'ကြွေး':payMethod,split:split||null,cust:cid||null,staff:currentStaff,branch:branchName(curBranchId()),branchId:curBranchId()};
  db.sales.push(sale);
  const creditAmt=split?split.credit:credit?total:0;
  if(creditAmt>0){const c=db.customers.find(x=>x.id==cid);if(c)c.credit=(c.credit||0)+creditAmt}
  cart={};document.getElementById('discount').value=0;document.getElementById('splitBox').style.display='none';save();render();
  toast(credit?'ကြွေးတင်ပြီးပြီ · '+fmt(total)+' ကျပ်':'ရောင်းပြီးပြီ · '+fmt(total)+' ကျပ် ✓');
  showReceipt(sale);
}
function toggleDeposit(i){db.orders[i].deposit=!db.orders[i].deposit;save();render();toast(db.orders[i].deposit?'စရံ ရပြီးအဖြစ် မှတ်ထားပြီ ✓':'စရံစောင့် ပြန်ထားပြီ')}
function setLimit(id){
  const c=db.customers.find(x=>x.id===id);
  const v=prompt(c.name+' ကြွေး limit (ဖျက်ချင်ရင် 0)',c.limit||'');
  if(v===null)return;
  c.limit=+v>0?+v:null;save();render();toast('Limit သိမ်းပြီးပြီ ✓');
}
function addCustomer(){
  const n=document.getElementById('cName').value.trim();if(!n){toast('နာမည် ထည့်ပါ');return}
  db.customers.push({id:Date.now(),name:n,phone:document.getElementById('cPhone').value.trim(),credit:0,limit:+document.getElementById('cLimit').value||null});
  document.getElementById('cName').value='';document.getElementById('cPhone').value='';document.getElementById('cLimit').value='';
  save();render();toast('Customer ထည့်ပြီးပြီ ✓');
}
function payCredit(id){
  const c=db.customers.find(x=>x.id===id);
  const a=+prompt(c.name+' ဆပ်မည့်ပမာဏ (ကျန် '+fmt(c.credit)+' ကျပ်)');
  if(!a||a<=0)return;
  const t=prompt('ဘယ်လိုဆပ်တာလဲ? 1=ငွေသား 2=KPay 3=WavePay','1');
  const pay=t==='2'?'KPay':t==='3'?'WavePay':'ငွေသား';
  const amt=Math.min(a,c.credit||0);c.credit=Math.max(0,c.credit-amt);
  db.repayments.push({id:Date.now()+Math.random(),ts:Date.now(),day:todayKey(),name:c.name,amount:amt,pay,branchId:curBranchId()});
  save();render();toast('ဆပ်ပြီးပြီ ('+pay+') · ကျန် '+fmt(c.credit)+' ကျပ်');
}
function expiryTag(p){
  if(!p.expiry)return '';
  const days=Math.ceil((new Date(p.expiry)-new Date(todayKey()))/86400000);
  if(days<0)return `<span class="tag3">သက်တမ်းကုန်ပြီ</span>`;
  if(days===0)return `<span class="tag3">ဒီနေ့ ကုန်မယ်</span>`;
  if(days===1)return `<span class="tag3">မနက်ဖြန် ကုန်မယ်</span>`;
  if(days<=7)return `<span class="tag2">${days} ရက်ကျန်</span>`;
  return `<span class="tag">${days} ရက်ကျန်</span>`;
}
function toggleMenu(id){menuId=menuId===id?null:id;render()}
function goStockAdjust(id){menuId=null;go('stock');document.getElementById('adjProduct').value=id;adjShow()}
function openProdForm(){
  cancelEdit();
  document.getElementById('prodFormLbl').textContent='NEW PRODUCT';
  document.getElementById('prodFormTitle').textContent='ပစ္စည်းအသစ်';
  document.getElementById('prodSaveBtn').textContent='ထည့်မည်';
  go('prodform');
}
function saveProduct(){
  const name=document.getElementById('npName').value.trim();
  const price=+document.getElementById('npPrice').value;
  if(!name||!price||price<0){toast('နာမည်နဲ့ ရောင်းဈေး မှန်မှန် ထည့်ပါ');return}
  if(db.products.some(p=>p.name===name&&p.id!==editId)){toast('ဒီနာမည်နဲ့ ပစ္စည်း ရှိပြီးသား');return}
  const data={name,price,cost:+document.getElementById('npCost').value||0,barcode:document.getElementById('npBarcode').value.trim(),expiry:document.getElementById('npExpiry').value||null,wsPrice:+document.getElementById('npWsPrice').value||null};
  const qty=+document.getElementById('npStock').value||0;
  if(editId){const p=db.products.find(p=>p.id===editId);Object.assign(p,data);setStockOf(p,qty);toast('ပြင်ပြီးပြီ ✓')}
  else{const p={id:Date.now(),stock:0,...data};setStockOf(p,qty);db.products.push(p);toast('ပစ္စည်း ထည့်ပြီးပြီ ✓')}
  cancelEdit();save();go('products');
}
function editProduct(id){
  const p=db.products.find(x=>x.id===id);editId=id;
  document.getElementById('npName').value=p.name;
  document.getElementById('npPrice').value=p.price;
  document.getElementById('npCost').value=p.cost;
  document.getElementById('npStock').value=stockOf(p);
  document.getElementById('npBarcode').value=p.barcode||'';
  document.getElementById('npExpiry').value=p.expiry||'';
  document.getElementById('npWsPrice').value=p.wsPrice||'';
  menuId=null;
  document.getElementById('prodFormLbl').textContent='EDIT PRODUCT';
  document.getElementById('prodFormTitle').textContent=p.name;
  document.getElementById('prodSaveBtn').textContent='ပြင်ပြီး သိမ်းမည်';
  go('prodform');
}
function cancelEdit(){
  editId=null;
  ['npName','npPrice','npCost','npStock','npBarcode'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('prodFormTitle').textContent='ပစ္စည်းအသစ်';
  document.getElementById('prodSaveBtn').textContent='ထည့်မည်';
}
function deleteProduct(id){
  const p=db.products.find(x=>x.id===id);
  if(!confirm(p.name+' ကို ဖျက်မှာ သေချာလား?'))return;
  logStock(p,-stockOf(p),'ဖျက်','ပစ္စည်း ဖျက်လိုက်တယ်');db.products=db.products.filter(x=>x.id!==id);delete cart[id];
  save();render();toast('ဖျက်ပြီးပြီ');
}
let orderCart={},pasteItems=[],orderSource='TikTok',payAll=false,depositMode='none';
function setDepositMode(m){
  depositMode=m;payAll=(m==='full');
  document.querySelectorAll('#depToggle span').forEach(el=>el.classList.toggle('on',el.dataset.d===m));
  document.getElementById('depFields').style.display=m==='part'?'grid':'none';
  if(m==='none')document.getElementById('oDeposit').value=0;
  if(m==='part'&&!(+document.getElementById('oDeposit').value))document.getElementById('oDeposit').value=5000;
  renderOrderTotal();
}
function setSource(el){orderSource=el.dataset.s;document.querySelectorAll('#srcRow span').forEach(x=>x.classList.toggle('on',x===el))}
function openOrderForm(){
  orderCart={};pasteItems=[];payAll=false;
  ['oName','oPhone','oAddress'].forEach(i=>document.getElementById(i).value='');
  document.getElementById('oDeli').value=0;document.getElementById('oDeposit').value=0;setDepositMode('none');
  go('orderform');renderOrderGrid();renderPasteItems();renderOrderTotal();
}
function renderOrderGrid(){
  const g=document.getElementById('orderGrid');if(!g)return;
  g.innerHTML=db.products.map(p=>
    `<div class="prod ${stockOf(p)<=0?'out':''} ${orderCart[p.id]?'sel':''}" onclick="addOrderCart(${p.id})">${orderCart[p.id]?`<span class="check">✓</span><span class="badge">${orderCart[p.id]}</span>`:''}${esc(p.name)}<b>${fmt(prodPrice(p))}</b><small>လက်ကျန် ${stockOf(p)} ခု</small></div>`).join('');
}
function addOrderCart(id){
  const p=db.products.find(x=>x.id===id);
  if(stockOf(p)<=0){toast('Stock ကုန်နေပြီ');return}
  orderCart[id]=(orderCart[id]||0)+1;
  if(orderCart[id]>stockOf(p))orderCart[id]=stockOf(p);
  renderOrderGrid();renderOrderTotal();
}
function renderPasteItems(){
  document.getElementById('pasteItemsBox').innerHTML=pasteItems.length?
   '<label>စာထဲက ပစ္စည်းများ</label>'+pasteItems.map((i,idx)=>
    `<div class="item"><span><b>${i.name}</b> ×${i.qty}${i.productId?'':' <small>(POS ပစ္စည်းနဲ့ မချိတ်ထား)</small>'}</span><b>${fmt(i.price*i.qty)}</b><button class="minibtn danger" onclick="pasteItems.splice(${idx},1);renderPasteItems();renderOrderTotal()">ဖျက်</button></div>`).join(''):'';
}
function orderItemsTotal(){
  let t=0;
  Object.keys(orderCart).forEach(id=>{const p=db.products.find(x=>x.id==id);t+=prodPrice(p)*orderCart[id]});
  pasteItems.forEach(i=>t+=i.price*i.qty);
  return t;
}
function renderOrderTotal(){
  const total=orderItemsTotal()+(+document.getElementById('oDeli').value||0);
  if(payAll)document.getElementById('oDeposit').value=total;
  const dep=+document.getElementById('oDeposit').value||0;
  document.getElementById('oTotal').textContent=fmt(total)+' ကျပ်';
  document.getElementById('oBalance').textContent=fmt(total-dep)+' ကျပ်';
}
function parsePaste(){
  const text=document.getElementById('pasteText').value.trim();
  if(!text){toast('စာ အရင် ကပ်ထည့်ပါ');return}
  openOrderForm();
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean);
  let name='',phone='',address=[],deli=0,deposit=0;pasteItems=[];payAll=false;orderSource='Viber';document.querySelectorAll('#srcRow span').forEach(x=>x.classList.toggle('on',x.dataset.s==='Viber'));
  lines.forEach(line=>{
    const ph=line.match(/09\d{7,10}/);
    if(ph&&!phone&&line.replace(/[^\d]/g,'').length<=11){phone=ph[0];return}
    if(/deli|ပို့ခ/i.test(line)){const n=line.match(/[\d,]+/g);if(n)deli=+n[n.length-1].replace(/,/g,'');return}
    if(line.includes('စရံ')){const n=line.match(/[\d,]+/);if(n)deposit=+n[0].replace(/,/g,'');return}
    if(line.includes('အကုန်ရှင်း')||line.includes('ပို့ခအပါရှင်းပြီး')||line.includes('ပို့ခအပါရှင်း')){payAll=true;return}
    const m=line.match(/^(.+?)[\-–]\s*(\d+)\s*(kg|ထုပ်|ဗူး)?\s*=\s*([\d,]+)/i)||line.match(/^(.+?)\s*=\s*([\d,]+)$/)||line.match(/^(.+?)[\-–]\s*(\d+)\s*$/);
    if(m){
      const iname=m[1].trim(),qty=(m[4]!==undefined)?+m[2]:(m[3]===undefined&&/^\d+$/.test(m[2])?+m[2]:1);let price=m[4]!==undefined?+m[4].replace(/,/g,''):(m[3]===undefined&&/^\d+$/.test(m[2])?0:+m[2].replace(/,/g,''));
      const clean=iname.replace(/ဗူးသေး|ဗူးကြီး|ထုပ်/g,'');
      let prod=db.products.find(p=>iname.includes(p.name)||p.name.includes(clean));
      if(!prod){const low=iname.toLowerCase();const key=low.includes('စတော်')||low.includes('straw')?'စတော်ဘယ်ရီ':low.includes('ဘလူး')||low.includes('blue')?'ဘလူးဘယ်ရီ':low.includes('yogurt')||low.includes('yougart')?'Greek Yogurt':'';if(key)prod=db.products.find(p=>p.name.includes(key))}
      if(!price&&prod)price=prod.price;
      pasteItems.push({name:iname,qty,price:qty>0?Math.round(price/qty):price,cost:prod?(prod.cost||0):0,productId:prod?prod.id:null});
      return;
    }
    if(!name){name=line;return}
    address.push(line);
  });
  document.getElementById('oName').value=name;
  document.getElementById('oPhone').value=phone;
  document.getElementById('oAddress').value=address.join(', ');
  document.getElementById('oDeli').value=deli;
  document.getElementById('oDeposit').value=deposit;setDepositMode(payAll?'full':deposit>0?'part':'none');if(deposit>0)document.getElementById('oDeposit').value=deposit;
  renderOrderGrid();renderPasteItems();renderOrderTotal();
  toast('ခွဲပြီးပြီ — စစ်ပြီး သိမ်းပါ ✓');
}
function saveOrder(){
  const items=[];
  Object.keys(orderCart).forEach(id=>{const p=db.products.find(x=>x.id==id);items.push({name:p.name,qty:orderCart[id],price:prodPrice(p),cost:p.cost||0,productId:p.id})});
  pasteItems.forEach(i=>items.push(i));
  if(!items.length){toast('ပစ္စည်း အရင် ရွေးပါ');return}
  const deli=+document.getElementById('oDeli').value||0;
  const total=items.reduce((a,i)=>a+i.price*i.qty,0)+deli;
  const deposit=Math.min(total,Math.max(0,+document.getElementById('oDeposit').value||0));
  const oname=document.getElementById('oName').value.trim();
  const over=items.filter(i=>i.productId).map(i=>({i,p:db.products.find(x=>x.id===i.productId)})).filter(x=>x.p&&x.i.qty>stockOf(x.p));
  if(over.length&&!confirm('⚠️ Stock မလုံလောက်ဘူး: '+over.map(x=>x.p.name+' (ကျန် '+stockOf(x.p)+')').join(', ')+'\nဒါပေမဲ့ အော်ဒါ သိမ်းမလား?'))return;
  const awaiting=orderSource==='Viber';
  if(!awaiting)items.forEach(i=>{
    if(i.productId){const p=db.products.find(x=>x.id===i.productId);if(p){addStockOf(p,-i.qty);logStock(p,-i.qty,'အော်ဒါ',oname||orderSource)}}
  });
  db.onlineOrders.push({id:Date.now(),day:todayKey(),source:orderSource,
    name:oname,phone:document.getElementById('oPhone').value.trim(),
    address:document.getElementById('oAddress').value.trim(),items,deli,deposit:awaiting?0:deposit,paidClaimed:awaiting?deposit:undefined,depMethod:deposit>0?document.getElementById('oDepMethod').value:'',total,status:awaiting?'ငွေစစ်ရန်':'စောင့်',ts:Date.now(),branch:branchName(curBranchId()),branchId:curBranchId()});
  orderCart={};pasteItems=[];payAll=false;
  document.getElementById('pasteText').value='';orderTab='wait';save();go('orders');toast(awaiting?'Viber အော်ဒါ စာရင်းသွင်းပြီးပြီ ✓ ငွေစစ်ရန် tab ထဲမှာ':'အော်ဒါ သိမ်းပြီးပြီ · Stock လျှော့ပြီ ✓');
}
function orderStatus(id,status){
  const o=db.onlineOrders.find(x=>String(x.id)===String(id));if(!o)return;
  if(isWebsiteOrder(o)){toast('Website အော်ဒါ — ✅ အတည်ပြုမယ် / ❌ ငွေမဝင်ပါ ခလုတ်ပဲ သုံးပါ');return} /* Website orders never take the manual path */
  if(status==='ငြင်း'){
    if(!confirm('COD ငြင်းတာ သေချာလား? Stock ပြန်တိုးမယ်'+(o.deposit>0?'\n⚠️ စရံ '+fmt(o.deposit)+' ကျပ် ပြန်ပေးရန် မမေ့ပါနဲ့':'')))return;
    o.items.forEach(i=>{if(i.productId){const p=db.products.find(x=>x.id===i.productId);if(p){addStockOf(p,i.qty,saleBranch(o));logStock(p,i.qty,'ပြင်','COD ငြင်း — stock ပြန်ဝင်',saleBranch(o))}}});
  }
  o.status=status;if(status==='ငြင်း'&&o.deposit>0)o.depositToReturn=o.deposit;
  if(status==='ပို့ပြီး'&&!o.saleRecorded){o.saleRecorded=true;const bal=Math.max(0,o.total-(o.deposit||0));
   const cost=o.items.reduce((a,i)=>a+(i.cost||0)*i.qty,0);
   db.sales.push({id:Date.now()+Math.random(),ts:Date.now(),day:todayKey(),time:new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),items:o.items,subtotal:o.total,discount:0,total:o.total,profit:(o.total-(o.deli||0))-cost,pay:'ရော',split:{cash:bal,kpay:0,wave:0,credit:0},cust:null,staff:currentStaff,onlineOrder:o.id,branch:branchName(saleBranch(o)),branchId:saleBranch(o)});}
  save();render();toast(status==='ပို့ပြီး'?'ပို့ပြီး မှတ်ပြီ ✓':'ငြင်းတာ မှတ်ပြီ · Stock ပြန်တိုးပြီ');
}
/* ================= Phase 2 (TEST): Website order Confirm / payment-failed =================
   Accounting mirrors manual online orders so nothing double-counts:
   - verified paid lives on the order as deposit/depMethod (closeTotals buckets it by method),
   - the sale record carries the full total/profit once, its split.cash is ONLY the collect balance.
   Adapters (wired by the bridge later, both optional):
   - window.posBridgeReceipt(orderNo) -> short-lived URL string, or {url|signedUrl|receiptUrl|imageUrl, ocrSummary|ocr|summary}
   - window.posBridgeStatusSync(payload) -> may return a promise; local Confirm never waits on it. */
const webOrderNo=o=>String((o&&o.id)||'').replace(/^web_/,'');
const webSaleId=o=>'web_sale_'+webOrderNo(o);
function webDepMethod(o){const t=String((o&&o.transferType)||'').toLowerCase();
  if(t.includes('kpay')||t.includes('kbz'))return 'KPay';
  if(t.includes('wave'))return 'WavePay';
  return 'ငွေသား'}
function resolveWebItems(o){
  const errors=[],lines=[],need=new Map();
  const items=Array.isArray(o.items)?o.items:[];
  if(!items.length)errors.push('ပစ္စည်း မပါပါ');
  items.forEach(it=>{
    const label=(it&&(it.posName||it.posProductName||it.name))||'ပစ္စည်း';
    const qty=Number(it&&it.qty);
    if(!Number.isInteger(qty)||qty<=0){errors.push(label+' — အရေအတွက် မမှန်ပါ');return}
    const codes=[it.sku,it.barcode,it.posSku,it.posBarcode]
      .filter(v=>v!=null&&String(v).trim()!=='').map(v=>String(v).trim());
    let matches=codes.length?db.products.filter(p=>codes.some(c=>
      (p.sku!=null&&String(p.sku).trim()===c)||(p.barcode!=null&&String(p.barcode).trim()===c))):[];
    if(!matches.length){const nm=String(it.posName||it.posProductName||it.name||'').trim();
      if(nm)matches=db.products.filter(p=>p.name===nm)} /* exact POS name only, never fuzzy */
    if(matches.length!==1){errors.push(label+(matches.length
      ?' — POS ပစ္စည်း အများကြီး တူနေတယ်'
      :' — POS ပစ္စည်း မတွေ့ပါ (sku/barcode/နာမည် စစ်ပါ)'));return}
    const p=matches[0];
    if(!(Number(p.cost)>0)){errors.push(p.name+' — အရင်းဈေး မသတ်မှတ်ရသေးပါ');return}
    const price=it.price!=null?Number(it.price):Number(p.price);
    if(!Number.isFinite(price)||price<0){errors.push(p.name+' — ရောင်းဈေး မမှန်ပါ');return}
    lines.push({item:it,product:p,qty,price,cost:Number(p.cost)});
    need.set(p,(need.get(p)||0)+qty);
  });
  need.forEach((q,p)=>{if(stockOf(p,'main')<q)
    errors.push(p.name+' — ဆိုင်မကြီး stock မလုံလောက် (လက်ကျန် '+stockOf(p,'main')+'၊ လိုတာ '+q+')')});
  return {ok:!errors.length,errors,lines,itemsCost:lines.reduce((a,l)=>a+l.cost*l.qty,0)};
}
function queueWebsiteSync(o,action,extra){
  const now=Date.now();
  o.websiteSync={action,orderNo:webOrderNo(o),status:'pending',queuedAt:now,...(extra||{})};
  save();render(); /* intent is persisted on the order first; network can never block or undo local state */
  const fn=(typeof window!=='undefined')?window.posBridgeStatusSync:null;
  if(typeof fn!=='function')return; /* stays 'pending' in the order doc for the bridge to pick up */
  const payload={action,orderNo:webOrderNo(o),orderId:o.id,status:o.status,
    deposit:o.deposit||0,collectAmount:o.collectAmount!=null?o.collectAmount:orderRemaining(o),queuedAt:now};
  const mark=(ok,err)=>{if(!o.websiteSync||o.websiteSync.queuedAt!==now)return;
    o.websiteSync.status=ok?'synced':'failed';
    o.websiteSync[ok?'syncedAt':'failedAt']=Date.now();
    if(!ok)o.websiteSync.error=String((err&&err.message)||err||'sync failed').slice(0,200);
    save();render()};
  try{const r=fn(payload);
    if(r&&typeof r.then==='function')r.then(()=>mark(true),e=>mark(false,e));
    else if(r===false)mark(false,'adapter returned false');
    else mark(true);
  }catch(e){mark(false,e)}
}
function confirmWebsiteOrder(id,verifiedInput){
  const o=db.onlineOrders.find(x=>String(x.id)===String(id));
  if(!o)return {ok:false,error:'အော်ဒါ မတွေ့ပါ'};
  if(!ownerOnly())return {ok:false,error:'ဆိုင်ရှင်ပဲ အတည်ပြုနိုင်တယ်'};
  if(curBranchId()!=='main')return {ok:false,error:'ဆိုင်မကြီးမှာပဲ အတည်ပြုနိုင်တယ် — အပေါ်မှာ ဆိုင်မကြီး ရွေးပါ'};
  if(!isWebAwaiting(o))return {ok:false,error:'ငွေစစ်ရန် အခြေအနေမှာ မရှိတော့ပါ'};
  const _exist=db.sales.find(s=>String(s.id)===webSaleId(o));
  if(o.confirmedAt||o.saleRecorded||o.stockDeducted||_exist){
    /* sale already recorded but status stuck in awaiting (sync overwrite): move status only, never double-count */
    o.status='အတည်ပြုပြီး';o.stockDeducted=true;o.saleRecorded=true;
    if(_exist){o.deposit=_exist.deposit||0;o.collectAmount=_exist.collectAmount||0;o.confirmedAt=o.confirmedAt||_exist.ts}
    save();render();return {ok:true,recovered:true,order:o}}
  const total=Number(o.total);
  if(!Number.isFinite(total)||total<0)return {ok:false,error:'စုစုပေါင်း ပမာဏ မမှန်ပါ'};
  const totalR=Math.round(total);
  const verified=verifiedInput==null||verifiedInput===''?Number(o.paidClaimed||0):Number(verifiedInput);
  if(!Number.isFinite(verified)||verified<0||verified>totalR)
    return {ok:false,error:'အတည်ပြုငွေက 0 နဲ့ '+fmt(totalR)+' ကြားပဲ ဖြစ်ရမယ်'};
  const res=resolveWebItems(o);
  if(!res.ok)return {ok:false,error:res.errors.join('\n'),errors:res.errors}; /* blocked: zero partial changes */
  /* every check passed — mutate exactly once */
  const now=Date.now(),verifiedPaid=Math.round(verified);
  const collect=Math.max(0,totalR-verifiedPaid);
  const depMethod=verifiedPaid>0?webDepMethod(o):'';
  res.lines.forEach(l=>{addStockOf(l.product,-l.qty,'main');
    logStock(l.product,-l.qty,'အော်ဒါ','Website '+webOrderNo(o),'main')});
  o.total=totalR;o.status='အတည်ပြုပြီး';
  o.deposit=verifiedPaid;o.depMethod=depMethod;o.depositTs=now;o.collectAmount=collect;
  o.stockState='deducted';o.stockDeducted=true;o.saleRecorded=true;
  o.confirmedAt=now;o.confirmedBy=currentStaff;
  o.branchId='main';o.branch=branchName('main');
  const sale={id:webSaleId(o),ts:now,day:todayKey(),
    time:new Date(now).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),
    items:res.lines.map(l=>({name:l.product.name,qty:l.qty,price:l.price,cost:l.cost,productId:l.product.id})),
    subtotal:totalR,discount:0,total:totalR,profit:(totalR-(o.deli||0))-res.itemsCost,
    pay:'ရော',split:{cash:collect,kpay:0,wave:0,credit:0}, /* split = collect only; deposit counted via order */
    cust:null,staff:currentStaff,source:'Website',onlineOrder:o.id,orderNo:webOrderNo(o),
    deposit:verifiedPaid,depMethod,collectAmount:collect,branch:branchName('main'),branchId:'main'};
  db.sales.push(sale);
  queueWebsiteSync(o,'confirmed',{verifiedPaid,collectAmount:collect});
  return {ok:true,sale,order:o};
}
function failWebsiteOrder(id){
  const o=db.onlineOrders.find(x=>String(x.id)===String(id));
  if(!o)return {ok:false,error:'အော်ဒါ မတွေ့ပါ'};
  if(!ownerOnly())return {ok:false,error:'ဆိုင်ရှင်ပဲ လုပ်နိုင်တယ်'};
  if(!isWebAwaiting(o))return {ok:false,error:'ငွေစစ်ရန် အခြေအနေမှာ မရှိတော့ပါ'};
  if(o.confirmedAt||o.saleRecorded||o.stockDeducted)
    return {ok:false,error:'အတည်ပြုပြီးသား အော်ဒါကို ငွေမဝင်ပါ လုပ်လို့မရပါ'};
  o.status='ငွေမဝင်ပါ';o.deposit=0;o.depMethod='';o.collectAmount=0;
  o.paymentFailedAt=Date.now();o.paymentFailedBy=currentStaff;
  /* no stock, no sale, no auto-blacklist */
  queueWebsiteSync(o,'payment_failed',{verifiedPaid:0,collectAmount:0});
  return {ok:true,order:o};
}
function openWebSheet(html){openSheet(html);
  const pa=document.getElementById('printArea');if(pa)pa.innerHTML='';
  const pb=document.querySelector('#sheetModal .btn.teal');if(pb)pb.style.display='none'}
function openWebConfirm(id){
  if(!ownerOnly())return;
  const o=db.onlineOrders.find(x=>String(x.id)===String(id));if(!o)return;
  if(curBranchId()!=='main'){toast('ဆိုင်မကြီးမှာပဲ အတည်ပြုနိုင်တယ် — အပေါ်မှာ ဆိုင်မကြီး ရွေးပါ');return}
  if(!isWebAwaiting(o)){toast('ငွေစစ်ရန် အခြေအနေမှာ မရှိတော့ပါ');return}
  const totalR=Math.round(Number(o.total)||0);
  const claim=Number(o.paidClaimed||0);
  const def=Math.min(totalR,Math.max(0,Number.isFinite(claim)?claim:0));
  const res=resolveWebItems(o);
  const idArg=esc(JSON.stringify(o.id));
  const rows=res.lines.map(l=>`<div class="webrow"><span>${esc(l.product.name)} ×${l.qty}<br><small>ဆိုင်မကြီး လက်ကျန် ${stockOf(l.product,'main')}</small></span><b>${fmt(l.price*l.qty)}</b></div>`).join('');
  openWebSheet(`<div class="webconfirm"><h3>✅ Website အော်ဒါ အတည်ပြုမယ်</h3>
   <div class="webrow"><span>အော်ဒါနံပါတ်</span><b>${esc(webOrderNo(o))}</b></div>
   <div class="webrow"><span>Customer</span><b>${esc(o.name||'အမည်မသိ')}${o.phone?' · '+esc(o.phone):''}</b></div>
   ${rows}
   ${o.deli?`<div class="webrow"><span>Deli ခ</span><b>${fmt(o.deli)}</b></div>`:''}
   <div class="webrow"><span>စုစုပေါင်း</span><b>${fmt(totalR)} ကျပ်</b></div>
   <div class="webrow"><span>ငွေလွှဲထားသည်ဟု ပြောထား</span><b>${fmt(claim)} ကျပ် (${esc(webDepMethod(o))})</b></div>
   ${res.ok?`<label style="margin-top:14px">စစ်ပြီး အတည်ပြုငွေ (ကျပ်)</label>
   <input id="webVerifiedPaid" type="number" min="0" max="${totalR}" step="1" value="${def}" oninput="webCollectPreview(${totalR})">
   <div class="webrow"><span>ကောက်ခံရန် ကျန်ငွေ</span><b id="webCollectPreview">${fmt(totalR-def)} ကျပ်</b></div>
   <button class="btn" onclick="submitWebConfirm(${idArg})">✅ အတည်ပြုမယ် — stock လျှော့၊ အရောင်း မှတ်မယ်</button>`
   :`<div class="webwarn">⚠️ အတည်ပြုလို့မရသေးပါ:<br>${res.errors.map(e=>esc(e)).join('<br>')}</div>`}
   </div>`);
}
function webCollectPreview(totalR){
  const inp=document.getElementById('webVerifiedPaid'),el=document.getElementById('webCollectPreview');
  if(!inp||!el)return;
  const v=Number(inp.value);
  el.textContent=fmt(Math.max(0,totalR-(Number.isFinite(v)?v:0)))+' ကျပ်';
}
function submitWebConfirm(id){
  const inp=document.getElementById('webVerifiedPaid');
  const r=confirmWebsiteOrder(id,inp?inp.value:null);
  if(!r.ok){toast(r.error);return} /* modal stays open so the amount/mapping can be fixed */
  closeSheet();
  toast('အတည်ပြုပြီးပြီ ✓ ကောက်ခံရန် '+fmt(r.order.collectAmount)+' ကျပ်');
}
function askWebPaymentFailed(id){
  if(!ownerOnly())return;
  const o=db.onlineOrders.find(x=>String(x.id)===String(id));if(!o)return;
  if(!isWebAwaiting(o)){toast('ငွေစစ်ရန် အခြေအနေမှာ မရှိတော့ပါ');return}
  if(!confirm('ငွေမဝင်ပါ လို့ မှတ်မလား?\nWebsite အော်ဒါ '+webOrderNo(o)+'\nStock မလျှော့ပါ၊ အရောင်း မမှတ်ပါ။'))return;
  const r=failWebsiteOrder(id);
  toast(r.ok?'ငွေမဝင်ပါ မှတ်ပြီးပြီ':r.error);
}
function webOcrHtml(ocr){
  if(ocr==null||ocr==='')return '';
  if(typeof ocr!=='object')
    return `<div class="webocr"><b>OCR အကျဉ်း</b><div>${esc(ocr)}</div></div>`;
  const flat=Object.entries(ocr).filter(([,v])=>v!=null&&typeof v!=='object');
  const nested=Object.entries(ocr).filter(([,v])=>v!=null&&typeof v==='object');
  return `<div class="webocr"><b>OCR အကျဉ်း</b>
   ${flat.map(([k,v])=>`<div class="webrow"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}
   ${nested.length?`<pre>${esc(JSON.stringify(Object.fromEntries(nested),null,2))}</pre>`:''}</div>`;
}
async function viewWebReceipt(id){
  if(!ownerOnly())return;
  const o=db.onlineOrders.find(x=>String(x.id)===String(id));
  if(!o||!isWebsiteOrder(o)){toast('Website အော်ဒါ မတွေ့ပါ');return}
  const orderNo=webOrderNo(o);
  const fn=(typeof window!=='undefined')?window.posBridgeReceipt:null;
  if(typeof fn!=='function'){
    openWebSheet(`<h3>🧾 စရံပြေစာ</h3><p class="webmsg">Website ချိတ်ဆက်မှု မသတ်မှတ်ရသေးပါ — စရံပြေစာ ကြည့်လို့မရသေးပါ။<br><small>posBridgeReceipt adapter မရှိသေးပါ</small></p>`);
    return;
  }
  openWebSheet('<h3>🧾 စရံပြေစာ</h3><p class="webmsg">ပြေစာ ဆွဲနေပါတယ်…</p>');
  try{
    const r=await fn(orderNo);
    const url=typeof r==='string'?r:(r&&(r.url||r.signedUrl||r.receiptUrl||r.imageUrl))||'';
    const ocr=r&&typeof r==='object'?(r.ocrSummary!=null?r.ocrSummary:r.ocr!=null?r.ocr:r.summary):null;
    let safeUrl='';
    try{const u=new URL(url);if(u.protocol==='https:'||u.protocol==='http:')safeUrl=u.href}catch(e){}
    if(!safeUrl){openWebSheet('<h3>🧾 စရံပြေစာ</h3><p class="webmsg">ပြေစာ ပုံ မရပါ — Website ဘက်က link မပေးပါ။</p>');return}
    /* short-lived URL lives only in this sheet's DOM — never written to db/localStorage, cleared on close */
    openWebSheet(`<h3>🧾 စရံပြေစာ · ${esc(orderNo)}</h3>
     <img class="webreceipt" src="${esc(safeUrl)}" alt="စရံပြေစာ">
     <div><a href="${esc(safeUrl)}" target="_blank" rel="noopener">ပုံ အပြည့် ကြည့်မည်</a></div>
     ${webOcrHtml(ocr)}`);
  }catch(e){
    const _m=(e&&e.message)||'';openWebSheet(`<h3>🧾 စရံပြေစာ</h3><p class="webmsg">${_m.includes('receipt_not_uploaded')?'Customer က စရံပြေစာ မတင်ထားပါ — ငွေလွှဲထားတာ ကိုယ်တိုင် စစ်ပါ':'ပြေစာ ဆွဲမရပါ — လိုင်း စစ်ပြီး ထပ်နှိပ်ပါ'}</p>`);
  }
}
function lastCloseTs(){const cs=db.closings.filter(c=>branches().length<2||(c.branchId||'main')===curBranchId());return cs.length?cs[cs.length-1].ts:0}
function closeTotals(){
  const from=lastCloseTs();
  const t={cash:0,kpay:0,wave:0,credit:0,repayCash:0,repayOther:0,count:0};
  (db.onlineOrders||[]).forEach(o=>{
    /* deposit counted once here (by depMethod); the matching sale split carries only the collect balance.
       Website deposits are verified at Confirm time, so date them by depositTs, not order creation ts. */
    if(((o.depositTs||o.ts)||0)<=from||!(o.deposit>0)||o.status==='ငြင်း'||o.status==='ငွေမဝင်ပါ'||!inCurBranch(o))return;
    if(o.depMethod==='KPay')t.kpay+=o.deposit;
    else if(o.depMethod==='WavePay')t.wave+=o.deposit;
    else t.cash+=o.deposit;
  });
  db.sales.forEach(x=>{
    if((x.ts||0)<=from||!inCurBranch(x))return;
    t.count++;
    if(x.pay==='ရော'&&x.split){t.cash+=x.split.cash;t.kpay+=x.split.kpay;t.wave+=x.split.wave;t.credit+=x.split.credit}
    else if(x.pay==='ငွေသား')t.cash+=x.total;
    else if(x.pay==='KPay')t.kpay+=x.total;
    else if(x.pay==='WavePay')t.wave+=x.total;
    else if(x.pay==='ကြွေး')t.credit+=x.total;
  });
  db.repayments.forEach(r=>{
    if(r.ts<=from||(r.branchId&&branches().length>1&&r.branchId!==curBranchId()))return;
    if(r.pay==='ငွေသား')t.repayCash+=r.amount;else t.repayOther+=r.amount;
  });
  t.expected=t.cash+t.repayCash;
  return t;
}
function renderClosing(){
  const el=document.getElementById('closeSummary');if(!el)return;
  const from=lastCloseTs(),t=closeTotals();
  document.getElementById('closePeriod').textContent=from?
    'နောက်ဆုံးပိတ်ချိန် '+new Date(from).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})+' ကနေ အခုအထိ · အရောင်း '+t.count+' ခု':
    'အခုအထိ အရောင်း '+t.count+' ခု (ပထမဆုံး ပိတ်တာ)';
  el.innerHTML=
   `<div class="totalrow"><span>ငွေသား အရောင်း</span><b>${fmt(t.cash)}</b></div>
    <div class="totalrow"><span>KPay အရောင်း</span><b>${fmt(t.kpay)}</b></div>
    <div class="totalrow"><span>WavePay အရောင်း</span><b>${fmt(t.wave)}</b></div>
    <div class="totalrow"><span>ကြွေးရောင်း (ငွေမဝင်)</span><b>${fmt(t.credit)}</b></div>
    <div class="totalrow"><span>အကြွေး ပြန်ဆပ်ရတာ (ငွေသား)</span><b style="color:var(--teald)">+${fmt(t.repayCash)}</b></div>
    ${t.repayOther?`<div class="totalrow"><span>အကြွေး ပြန်ဆပ်ရတာ (KPay/Wave)</span><b>+${fmt(t.repayOther)}</b></div>`:''}
    <div class="totalrow" style="font-size:17px;border-top:2px solid var(--line);padding-top:12px"><span><b>ငွေသားအိတ်ထဲ ရှိရမယ့်ငွေ</b></span><b>${fmt(t.expected)} ကျပ်</b></div>`;
  renderCloseDiff();
  document.getElementById('closingList').innerHTML=db.closings.filter(c=>branches().length<2||(c.branchId||'main')===curBranchId()).slice().reverse().map(c=>
   `<div class="item"><span><b>${c.day} ${c.time}</b><small>အရောင်း ${c.count} ခု · ရှိရမှာ ${fmt(c.expected)} · ရေတွက် ${fmt(c.counted)}</small></span>
    <b style="color:${c.diff===0?'var(--teald)':'var(--red)'}">${c.diff===0?'ကိုက်တယ် ✓':(c.diff>0?'+':'')+fmt(c.diff)}</b></div>`).join('')||'<div class="empty">ပိတ်မှတ်တမ်း မရှိသေးပါ</div>';
}
function renderCloseDiff(){
  const v=document.getElementById('closeCounted').value;
  const box=document.getElementById('closeDiff');
  if(v===''){box.innerHTML='';return}
  const diff=+v-closeTotals().expected;
  box.innerHTML=`<div style="background:${diff===0?'#e9f9f6':'#fef6e0'};border:1.5px solid ${diff===0?'var(--teal)':'#f2d38a'};border-radius:14px;padding:13px;font-size:14.5px;margin-bottom:12px">ကွာဟချက် <b style="color:${diff===0?'var(--teald)':'var(--red)'}">${diff===0?'မရှိဘူး — ကိုက်တယ် ✓':(diff>0?'+':'')+fmt(diff)+' ကျပ်'}</b>${diff!==0?' — မှတ်တမ်းထဲ ကျန်မယ်':''}</div>`;
}
function closeDay(){
  const v=document.getElementById('closeCounted').value;
  if(v===''){toast('လက်တွေ့ ရေတွက်တာ ထည့်ပါ');return}
  const t=closeTotals(),now=new Date();
  if(!confirm('နေ့ပိတ်မှာ သေချာလား? ပိတ်ပြီးရင် ဒီစာရင်း ပြင်လို့မရဘူး'))return;
  db.closings.push({ts:Date.now(),day:todayKey(),time:now.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),
    count:t.count,cash:t.cash,kpay:t.kpay,wave:t.wave,credit:t.credit,repayCash:t.repayCash,
    expected:t.expected,counted:+v,diff:+v-t.expected,branch:branchName(curBranchId()),branchId:curBranchId()});
  document.getElementById('closeCounted').value='';
  save();render();toast('နေ့ပိတ်ပြီးပြီ ✓');
}
let importRows=[];
function readImportFile(input){
  const f=input.files[0];if(!f)return;
  const r=new FileReader();
  r.onload=()=>{document.getElementById('importText').value=r.result;parseImport()};
  r.readAsText(f);
}
function parseImport(){
  const text=document.getElementById('importText').value.trim();
  if(!text){toast('စာ အရင် ကပ်ထည့်ပါ');return}
  importRows=[];
  text.split('\n').forEach(line=>{
    const cols=line.split(line.includes('\t')?'\t':',').map(c=>c.trim().replace(/^"|"$/g,''));
    if(cols.length<2)return;
    const price=+cols[1].replace(/[^\d.]/g,'');
    if(!cols[0]||!price)return;
    importRows.push({name:cols[0],price,
      wsPrice:cols[2]?+cols[2].replace(/[^\d.]/g,'')||null:null,
      cost:cols[3]?+cols[3].replace(/[^\d.]/g,'')||0:0,
      stock:cols[4]?+cols[4].replace(/[^\d.]/g,'')||0:0});
  });
  if(!importRows.length){toast('ဖတ်လို့ရတဲ့ စာကြောင်း မတွေ့ပါ');return}
  const existing=importRows.filter(r=>db.products.some(p=>p.name===r.name)).length;
  document.getElementById('importPreview').innerHTML=
   `<div style="background:#e9f9f6;border:1.5px solid var(--teal);border-radius:14px;padding:12px;font-size:14px;margin-bottom:11px">ပစ္စည်း <b>${importRows.length} မျိုး</b> တွေ့တယ် — အသစ် ${importRows.length-existing}၊ ရှိပြီးသား ${existing} (ဈေး/stock ပြင်ပေးမယ်)</div>
    <div class="panel" style="padding:6px 15px">${importRows.slice(0,30).map(r=>
     `<div class="item"><span><b>${r.name}</b><small>လက်လီ ${fmt(r.price)}${r.wsPrice?' · လက်ကား '+fmt(r.wsPrice):''}</small></span><b>Stock ${r.stock}</b></div>`).join('')}
     ${importRows.length>30?`<div class="empty">နောက်ထပ် ${importRows.length-30} မျိုး...</div>`:''}</div>
    <button class="btn teal" onclick="applyImport()">${importRows.length} မျိုး ထည့်မည် ✓</button>`;
}
function applyImport(){
  let added=0,updated=0;
  importRows.forEach(r=>{
    const p=db.products.find(x=>x.name===r.name);
    if(p){p.price=r.price;if(r.wsPrice)p.wsPrice=r.wsPrice;if(r.cost)p.cost=r.cost;setStockOf(p,r.stock);updated++}
    else{const np={id:Date.now()+Math.random(),barcode:'',expiry:null,...r,stock:0};setStockOf(np,r.stock);db.products.push(np);added++}
  });
  importRows=[];document.getElementById('importText').value='';document.getElementById('importPreview').innerHTML='';
  save();go('products');toast('ထည့်ပြီးပြီ — အသစ် '+added+'၊ ပြင် '+updated+' ✓');
}
function stockIn(){
  const p=db.products.find(x=>x.id==document.getElementById('siProduct').value);
  const qty=+document.getElementById('siQty').value;
  if(!p||!qty||qty<=0){toast('ပစ္စည်းနဲ့ အရေအတွက် ထည့်ပါ');return}
  const cost=+document.getElementById('siCost').value;
  const supplier=document.getElementById('siSupplier').value.trim();
  addStockOf(p,qty);
  if(cost>0)p.cost=cost;
  const exp=document.getElementById('siExpiry').value;if(exp)p.expiry=exp;
  logStock(p,qty,'ဝင်',supplier);
  document.getElementById('siExpiry').value='';document.getElementById('siQty').value='';document.getElementById('siCost').value='';document.getElementById('siSupplier').value='';
  save();render();toast('Stock ထည့်ပြီးပြီ · '+branchName(curBranchId())+' လက်ကျန် '+stockOf(p)+' ခု ✓');
}
function adjShow(){
  const p=db.products.find(x=>x.id==document.getElementById('adjProduct').value);
  document.getElementById('adjCurrent').value=p?stockOf(p):'';
}
function adjustStock(){
  const p=db.products.find(x=>x.id==document.getElementById('adjProduct').value);
  const nw=document.getElementById('adjNew').value;
  const reason=document.getElementById('adjReason').value.trim();
  if(!p||nw===''||+nw<0){toast('တကယ့် လက်ကျန် ထည့်ပါ');return}
  if(!reason){toast('အကြောင်းရင်း ရေးပါ');return}
  const diff=+nw-stockOf(p);
  if(diff===0){toast('လက်ကျန် ကိုက်နေပြီးသားပါ');return}
  setStockOf(p,+nw);
  logStock(p,diff,'ပြင်',reason);
  document.getElementById('adjNew').value='';document.getElementById('adjReason').value='';
  save();render();toast('ပြင်ပြီးပြီ · မှတ်တမ်းကျန်ပြီ ✓');
}
function exportSalesCSV(){
  const csv='Date,Time,Branch,Items,Subtotal,Discount%,Total,Profit,Payment\n'+db.sales.map(s=>
    [s.day,s.time,s.branch||'ဆိုင်မကြီး','"'+s.items.map(i=>i.name+' x'+i.qty).join('; ')+'"',s.subtotal||s.total,s.discount||0,s.total,s.profit,s.pay].join(',')).join('\n');
  download(new Blob(['\ufeff'+csv],{type:'text/csv'}),'buildmm-sales.csv');
}
let reportRange='month',reportBranch='all';
function renderReport(range,br){
  if(range)reportRange=range;if(br)reportBranch=br;range=reportRange;
  const now=new Date(),mk=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
  const bf=document.getElementById('reportBranchBtns');
  if(bf){bf.style.display=branches().length>1?'flex':'none';
   bf.innerHTML=[['all','ဆိုင်ခွဲ အားလုံး'],['cur',branchName(curBranchId())+' ပဲ']].map(([v,l])=>`<button class="btn2" style="flex:1;${reportBranch===v?'background:var(--navy);color:#fff':''}" onclick="renderReport(null,'${v}')">${l}</button>`).join('')}
  const sales=db.sales.filter(x=>(range==='all'?true:range==='month'?x.day.startsWith(mk):x.day===todayKey())&&(reportBranch==='all'||saleBranch(x)===curBranchId()));
  const paid=sales.filter(x=>x.pay!=='ကြွေး');const creditTotal=sales.filter(x=>x.pay==='ကြွေး').reduce((a,x)=>a+x.total,0);
  const rev=paid.reduce((a,x)=>a+x.total,0),prof=paid.reduce((a,x)=>a+(x.profit||0),0);
  const by={};
  paid.forEach(x=>{const sign=x.isReturn?-1:1,disc=1-(x.discount||0)/100;(x.items||[]).forEach(i=>{const k=i.name;by[k]=by[k]||{qty:0,rev:0,prof:0};by[k].qty+=sign*i.qty;by[k].rev+=sign*i.price*i.qty*disc;by[k].prof+=sign*(i.price*disc-(i.cost||0))*i.qty})});
  const rows=Object.entries(by).sort((a,b)=>b[1].prof-a[1].prof).map(([n,v])=>`<div class="prodrow"><span>${esc(n)}<br><small>${v.qty} ခု · ရောင်းရ ${fmt(v.rev)}</small></span><b style="color:var(--teal)">${fmt(v.prof)} ကျပ်</b></div>`).join('');
  document.getElementById('reportBox').innerHTML=`<div class="panel"><div class="prodrow"><span>ရောင်းရငွေ စုစုပေါင်း</span><b>${fmt(rev)} ကျပ်</b></div><div class="prodrow"><span>အမြတ် စုစုပေါင်း</span><b style="color:var(--teal)">${fmt(prof)} ကျပ်</b></div>${creditTotal?`<div class="prodrow"><span>ကြွေးရောင်း (ငွေမဝင်သေး)</span><b>${fmt(creditTotal)} ကျပ်</b></div>`:''}<div class="prodrow"><span>အမြတ်နှုန်း</span><b>${rev?Math.round(prof/rev*100):0}%</b></div></div><div class="panel"><h3>ပစ္စည်းအလိုက် အမြတ်</h3>${rows||'<div class="empty">ရောင်းအား မရှိသေးပါ</div>'}</div>`;
}
function openReport(){if(!ownerOnly())return;go('report');renderReport('month')}
function toggleCartSheet(){document.querySelector('.cart').classList.toggle('open')}
function backup(){localStorage.setItem('posLastBackup',Date.now());download(new Blob([JSON.stringify(db)],{type:'application/json'}),'buildmm-pos-backup.json')}
function deleteSample(){if(!ownerOnly())return;const names=['သီးစုံအချဉ်ပေါင်း','ကြက်ခြေထောက်','အမဲခေါက်','ဝက်ခေါက်','ကြက်တောင်ပံ','၃မျိုးဆက် အိုးစိမ်ဗူး'];const found=db.products.filter(p=>names.includes(p.name));if(!found.length){toast('Sample ပစ္စည်း မရှိပါ');return}if(!confirm('Sample ပစ္စည်း '+found.length+' မျိုး ဖျက်မလား?'))return;db.products=db.products.filter(p=>!names.includes(p.name));save();render();toast('Sample ဖျက်ပြီးပြီ ✓')}
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click()}
function restore(e){if(!ownerOnly())return;
  const f=e.target.files[0];if(!f)return;
  const r=new FileReader();
  r.onload=()=>{try{db=JSON.parse(r.result);save();render();toast('Restore ပြီးပြီ ✓')}catch(_){toast('File မှားနေတယ်')}};
  r.readAsText(f);
}
render();

let returnSaleId=null;
function returnedQty(saleId,idx){return db.sales.filter(x=>x.isReturn&&x.returnOf==saleId).reduce((a,x)=>a+(x.items.filter(i=>i.srcIdx===idx).reduce((b,i)=>b+i.qty,0)),0)}
function openReturn(id){
 const s=db.sales.find(x=>x.id==id);if(!s)return;returnSaleId=id;
 const rows=s.items.map((i,idx)=>{const left=i.qty-returnedQty(id,idx);
  return `<div class="totalrow"><span>${i.name} ×${i.qty} (ပြန်အမ်းလို့ရတာ ${left})</span><input type="number" min="0" max="${left}" value="0" id="ret${idx}" style="width:70px;padding:8px;border:1px solid var(--line);border-radius:10px"></div>`}).join('');
 openSheet(`<h3 style="margin:4px 0 12px">↩ ပစ္စည်း ပြန်အမ်း</h3>${rows}
 <label style="display:flex;gap:8px;align-items:center;margin:14px 0;font-size:14px"><input type="checkbox" id="retRestock" checked style="width:20px;height:20px"> ပစ္စည်း ကောင်းသေးတယ် — stock ပြန်ထည့်</label>
 <p style="font-size:13px;color:var(--mut);line-height:1.7">ငွေပြန်ပေးပုံက ရောင်းခဲ့တဲ့နည်းအတိုင်း အလိုအလျောက် — ကြွေးရောင်းဆို ကြွေးလျော့မယ်၊ ငွေသားအိတ် မထိဘူး။</p>
 <button class="btn" onclick="confirmReturn()">ပြန်အမ်း အတည်ပြုမည်</button>`);
}
function confirmReturn(){
 const s=db.sales.find(x=>x.id==returnSaleId);if(!s)return;
 const restock=document.getElementById('retRestock').checked;
 const items=[];let gross=0,costBack=0;
 s.items.forEach((i,idx)=>{const q=Math.min(i.qty-returnedQty(s.id,idx),Math.max(0,+document.getElementById('ret'+idx).value||0));
  if(q>0){items.push({name:i.name,qty:q,price:i.price,productId:i.productId||null,cost:i.cost||0,srcIdx:idx});gross+=i.price*q;costBack+=(i.cost||0)*q}});
 if(!items.length){toast('ပြန်အမ်းမယ့် အရေအတွက် ထည့်ပါ');return}
 const refund=Math.round(gross*(s.subtotal?s.total/s.subtotal:1));
 let split=null;
 if(s.pay==='ရော'&&s.split&&s.total>0){const r=refund/s.total;split={cash:-Math.round(s.split.cash*r),kpay:-Math.round(s.split.kpay*r),wave:-Math.round(s.split.wave*r),credit:-Math.round(s.split.credit*r)}}
 const creditBack=split?-split.credit:s.pay==='ကြွေး'?refund:0;
 if(creditBack>0&&s.cust){const c=db.customers.find(x=>x.id==s.cust);if(c)c.credit=Math.max(0,(c.credit||0)-creditBack)}
 if(restock)items.forEach(i=>{const p=i.productId?db.products.find(x=>x.id==i.productId):db.products.find(x=>x.name===i.name);
  if(p){addStockOf(p,i.qty,saleBranch(s));logStock(p,i.qty,'ပြန်အမ်း','',saleBranch(s))}});
 const now=new Date();
 db.sales.push({id:Date.now()+Math.random(),ts:Date.now(),day:todayKey(),time:now.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),items,subtotal:-gross,discount:s.discount||0,total:-refund,profit:-(refund-costBack),pay:s.pay,split,cust:s.cust||null,isReturn:true,returnOf:s.id,staff:currentStaff,branch:branchName(saleBranch(s)),branchId:saleBranch(s)});
 closeSheet();save();render();
 toast('ပြန်အမ်းပြီးပြီ · '+fmt(refund)+' ကျပ်'+(creditBack>0?' (ကြွေး လျော့ပြီး)':' ပြန်ပေးပါ'));
}

function addStaff(){
 if(!isOwner()){toast('ဆိုင်ရှင်ပဲ ထည့်လို့ရတယ်');return}
 const n=document.getElementById('stName').value.trim(),pin=document.getElementById('stPin').value.trim();
 if(!n||pin.length!==4){toast('နာမည်နဲ့ PIN ၄ လုံး ထည့်ပါ');return}
 if(!db.staff)db.staff=[];
 if(db.staff.some(x=>x.pin===pinHash(pin)||x.pin===pin)){toast('ဒီ PIN သုံးပြီးသား — တခြား PIN ထားပါ');return}
 const br=document.getElementById('stBranch').value||null;db.staff.push({name:n,pin:pinHash(pin),branch:br});db.settings.staff=db.staff;document.getElementById('stName').value='';document.getElementById('stPin').value='';
 save();render();toast(n+' ထည့်ပြီးပြီ ✓');
}
function delStaff(i){if(!ownerOnly())return;if(!confirm(db.staff[i].name+' ကို ဖျက်မလား?'))return;db.staff.splice(i,1);db.settings.staff=db.staff;save();render()}
function switchStaff(){
 const pin=prompt('PIN ၄ လုံး ထည့်ပါ\n(ဆိုင်ရှင် PIN မထားရင် အလွတ်ထားပြီး OK နှိပ်ပါ)');
 if(pin===null)return;
 if(!pin){if(db.settings&&db.settings.ownerPin){toast('ဆိုင်ရှင် PIN ထည့်ပါ');return}currentStaff='ဆိုင်ရှင်'}
 else if(db.settings&&db.settings.ownerPin&&pinHash(pin.trim())===db.settings.ownerPin||pin.trim()===db.settings.ownerPin){currentStaff='ဆိုင်ရှင်'}
 else{const x=(db.staff||[]).find(x=>x.pin===pinHash(pin.trim())||x.pin===pin.trim());if(!x){toast('PIN မှားနေတယ်');return}currentStaff=x.name}
 localStorage.setItem('posStaff',currentStaff);
 const sb=staffBranch();if(sb){curBranch=sb;localStorage.setItem('posBranch',sb);cart={};orderCart={}}
 render();toast('အခု သုံးနေသူ: '+currentStaff+(sb?' · '+branchName(sb):''));
}

function setOwnerPin(){if(!isOwner()){toast('ဆိုင်ရှင်ပဲ သတ်မှတ်လို့ရတယ်');return}
 const pin=prompt('ဆိုင်ရှင် PIN ၄ လုံး သတ်မှတ်ပါ (ဖျက်ချင်ရင် အလွတ်ထား)');
 if(pin===null)return;if(pin&&pin.trim().length!==4){toast('PIN ၄ လုံး ထားပါ');return}
 db.settings.ownerPin=pin.trim()?pinHash(pin.trim()):null;save();render();toast(pin?'ဆိုင်ရှင် PIN သတ်မှတ်ပြီးပြီ ✓':'ဆိုင်ရှင် PIN ဖျက်ပြီးပြီ')}
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
