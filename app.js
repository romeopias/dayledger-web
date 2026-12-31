'use strict';
const $ = selector => document.querySelector(selector);
const KEY = 'dayledger.workspace.v1';
const LANGUAGE_KEY = 'dayledger.language';
let language = 'en';
try { language = localStorage.getItem(LANGUAGE_KEY)==='bn' ? 'bn' : 'en'; } catch {}
const tr = text => language==='bn' ? (messages[text] ?? text) : text;
const locale = () => language==='bn' ? 'bn-BD' : 'en-BD';
const statuses = ['To do','Waiting','Processing','Cancelled','Complete'];
const types = ['Professional fee','Income','Expense','Shop due','Loan'];
const pages = ['Home','Tasks','Money','Reports','Settings'];
const paths = {
  Home:'<path d="M3 10l9-7 9 7v11h-6v-7H9v7H5V10"/>',
  Tasks:'<rect x="5" y="4" width="15" height="17" rx="3"/><path d="m8 10 2 2 4-5M9 16h7"/>',
  Money:'<rect x="3" y="6" width="18" height="14" rx="3"/><path d="m5 6 13-3 2 3M15 13h3"/>',
  Reports:'<path d="M4 20h16M7 17V9m5 8V4m5 13v-6"/>',
  Settings:'<circle cx="12" cy="12" r="4"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M19 5l-3 3M8 16l-3 3"/>'
};
const icon = name => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
};
const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const initial = () => ({currency:'BDT',opening:0,tasks:[],entries:[]});
function normalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid DayLedger backup.');
  if(raw.tasks===undefined) raw.tasks=[];
  if(raw.entries===undefined) raw.entries=[];
  if(!Array.isArray(raw.tasks) || !Array.isArray(raw.entries)) throw Error('Invalid DayLedger backup.');
  if (raw.tasks.some(t => !t || typeof t.title !== 'string' || !statuses.includes(t.status)) ||
      raw.entries.some(e => !e || !types.includes(e.type) || typeof e.name !== 'string' || !Number.isSafeInteger(e.amount) || e.amount < 0)) throw Error('Invalid records in backup.');
  raw.currency = 'BDT';
  raw.opening = Number.isSafeInteger(raw.opening) ? raw.opening : 0;
  for (const t of raw.tasks) {
    if (!t.id) t.id = uid();
    if (t.daily && t.status === 'Complete' && t.doneDate !== today()) { t.status='To do'; t.due=today(); }
  }
  for (const e of raw.entries) if (!e.id) e.id = uid();
  return raw;
}
let data;
try { data = normalize(JSON.parse(localStorage.getItem(KEY)) || initial()); } catch { data = initial(); }
let page='Home', taskFilter='All', moneyFilter='All', period='All time', rangeStart='', rangeEnd='';
let editing=null, toastTimer;
function save() { localStorage.setItem(KEY, JSON.stringify(data)); }
function toast(text) {
  const el=$('#toast'); el.textContent=tr(text); el.style.display='block';
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.style.display='none',3000);
}
function money(cents) {
  const n=Number(cents || 0)/100;
  try { return '৳ ' + new Intl.NumberFormat(locale(),{minimumFractionDigits:2,maximumFractionDigits:2}).format(n); }
  catch { return '৳ ' + n.toFixed(2); }
}
const decimal = cents => (Number(cents || 0)/100).toFixed(2);
function cents(value, signed=false) {
  const s=String(value).trim();
  if (!(signed ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/).test(s)) throw Error('Enter a valid amount with up to two decimal places.');
  const n=Math.round(Number(s)*100);
  if (!Number.isSafeInteger(n) || Math.abs(n)>99999999900) throw Error('Amount is too large.');
  return n;
}
function prettyDate(d) {
  if (!d) return tr('No date');
  const date=new Date(d+'T12:00:00');
  return Number.isNaN(date.getTime()) ? d : date.toLocaleDateString(locale(),{month:'short',day:'numeric',year:'numeric'});
}
const payments = e => Array.isArray(e.payments) ? e.payments : [];
const paymentTotal = e => payments(e).reduce((a,p)=>a+Number(p.amount || 0),0);
const inRange = d => !rangeStart || (d >= rangeStart && d <= rangeEnd);
function feeCashDuring(e) {
  if (!rangeStart) return Number(e.settled || 0);
  let n=inRange(e.date) ? Number(e.settled || 0)-paymentTotal(e) : 0;
  return n + payments(e).filter(p=>inRange(p.date)).reduce((a,p)=>a+Number(p.amount),0);
}
function feeCashThrough(e) {
  if (!rangeEnd) return Number(e.settled || 0);
  if (e.date > rangeEnd) return 0;
  return Number(e.settled || 0)-paymentTotal(e)+payments(e).filter(p=>p.date<=rangeEnd).reduce((a,p)=>a+Number(p.amount),0);
}
function remaining(e) { return Number(e.amount || 0)-Number(e.settled || 0)-(e.type==='Professional fee' ? Number(e.withheld || 0) : 0); }
function totals() {
  let cash=data.opening, profit=0, expenses=0, receivable=0, payable=0;
  let billed=0, received=0, withheld=0, open=0, periodProfit=0, periodExpenses=0;
  for (const e of data.entries) {
    const a=Number(e.amount || 0), s=Number(e.settled || 0), w=Number(e.withheld || 0), cost=Number(e.cost || 0);
    if (e.type==='Income') { cash+=a-cost; profit+=a-cost; if(inRange(e.date)) periodProfit+=a-cost; }
    if (e.type==='Expense') { cash-=a; expenses+=a; if(inRange(e.date)) periodExpenses+=a; }
    if (e.type==='Professional fee') {
      cash+=s; profit+=s+w; receivable+=Math.max(0,remaining(e));
      periodProfit+=feeCashDuring(e)+(inRange(e.date)?w:0);
      if(inRange(e.date)) { billed+=a; withheld+=w; }
      received+=feeCashDuring(e);
      if(!rangeEnd || e.date<=rangeEnd) open+=Math.max(0,a-w-feeCashThrough(e));
    }
    if (e.type==='Shop due') { cash+=s; receivable+=Math.max(0,a-s); }
    if (e.type==='Loan') {
      if(e.direction==='Borrowed') { cash+=a-s; payable+=Math.max(0,a-s); }
      else { cash+=-a+s; receivable+=Math.max(0,a-s); }
    }
  }
  return {cash,profit,expenses,receivable,payable,billed,received,withheld,open,periodProfit,periodExpenses};
}
function nav() {
  $('#navigation').innerHTML=pages.map(p=>'<button data-page="'+p+'" class="'+(page===p?'active':'')+'" '+(page===p?'aria-current="page"':'')+'>'+icon(p)+esc(tr(p))+'</button>').join('');
}
function head(title,sub,button,action) {
  return '<div class="page-head"><div><h1>'+esc(tr(title))+'</h1><p class="sub">'+esc(tr(sub))+'</p></div>'+(button?'<button class="button primary" data-act="'+action+'">＋ '+esc(tr(button))+'</button>':'')+'</div>';
}
function metric(name,value,glyph,red=false) {
  return '<div class="card"><div class="badge-icon '+(red?'red':'')+'">'+icon(glyph)+'</div><div class="metric-label">'+esc(tr(name))+'</div><div class="metric-value">'+esc(value)+'</div></div>';
}
function hero(t) {
  return '<div class="hero"><div class="eyebrow">'+esc(tr('CURRENT BALANCE'))+'</div><div class="hero-value">'+esc(money(t.cash))+'</div><div class="hero-bottom"><div><span>'+esc(tr('Receivable'))+'</span><strong>'+esc(money(t.receivable))+'</strong></div><div><span>'+esc(tr('Payable'))+'</span><strong>'+esc(money(t.payable))+'</strong></div></div></div>';
}
function empty(title,sub) { return '<div class="empty"><strong>'+esc(tr(title))+'</strong>'+esc(tr(sub))+'</div>'; }
function section(title,action,label) {
  return '<div class="section-head"><h2>'+esc(tr(title))+'</h2>'+(action?'<button class="link-button" data-act="'+action+'">'+esc(tr(label))+'</button>':'')+'</div>';
}
function pill(s) {
  const cls={'Complete':'complete','Waiting':'waiting','Processing':'processing','Cancelled':'cancelled','Income':'income','Expense':'expense','Shop due':'due'}[s] || '';
  return '<span class="pill '+cls+'">'+esc(tr(s))+'</span>';
}
function taskItem(t) {
  const done=t.status==='Complete';
  return '<div class="item"><button class="check '+(done?'done':'')+'" data-act="toggle-task" data-id="'+esc(t.id)+'" aria-label="'+esc(tr(done?'Mark incomplete':'Mark complete'))+'">'+(done?'✓':'')+'</button><div class="item-main"><strong>'+esc(t.title)+'</strong><div class="sub">'+esc((t.daily?tr('Daily')+' · ':'')+prettyDate(t.due)+(t.place?' · '+t.place:''))+'</div></div>'+pill(t.status)+'<button class="link-button" data-act="edit-task" data-id="'+esc(t.id)+'">'+esc(tr('Edit'))+'</button></div>';
}
function entryDetail(e) {
  if(e.type==='Professional fee') return (e.service ? e.service+' · ' : '')+tr('Received')+' '+money(e.settled)+' · '+tr('Withheld')+' '+money(e.withheld)+' · '+tr('Outstanding')+' '+money(remaining(e));
  if(e.type==='Income') return tr('Cost')+' '+money(e.cost)+' · '+tr('Profit')+' '+money(e.amount-(e.cost||0));
  if(e.type==='Expense') return tr(e.category || 'Personal');
  return (e.type==='Loan' ? tr(e.direction || 'Lent')+' · ' : '')+tr('Outstanding')+' '+money(remaining(e));
}
function entryTable(entries) {
  if(!entries.length) return empty('No entries found','Add an entry or change the selected filters.');
  return '<div class="table-wrap"><table><thead><tr><th>'+esc(tr("Entry"))+'</th><th>'+esc(tr("Type"))+'</th><th>'+esc(tr("Date"))+'</th><th>'+esc(tr("Amount"))+'</th></tr></thead><tbody>'+entries.map(e=>
    '<tr><td><button data-act="edit-entry" data-id="'+esc(e.id)+'">'+esc(e.name)+'</button><div class="sub">'+esc(entryDetail(e))+'</div></td><td>'+pill(e.type)+'</td><td>'+esc(prettyDate(e.date))+'</td><td><strong>'+esc(money(e.amount))+'</strong></td></tr>'
  ).join('')+'</tbody></table></div>';
}
const sortedEntries = () => [...data.entries].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
function sortedTasks() {
  return [...data.tasks].sort((a,b)=>Number(['Complete','Cancelled'].includes(a.status))-Number(['Complete','Cancelled'].includes(b.status)) || (a.due||'9999').localeCompare(b.due||'9999'));
}
function practice(t,allTime=false) {
  return '<div class="card"><div class="between"><div><h2>'+esc(tr("Practice fees"))+'</h2><p class="sub">'+esc(tr("Client fee tracker"))+'</p></div><button class="link-button" data-act="practice">'+esc(tr("View fees \u2192"))+'</button></div><div class="grid stats">'+
    metric('Billed',money(t.billed),'Money')+metric('Cash received',money(t.received),'Money')+metric('Tax withheld',money(t.withheld),'Reports')+metric(!allTime && rangeEnd?'Open at period end':'Outstanding',money(t.open),'Money')+'</div></div>';
}
function home() {
  const t=totals(), due=sortedTasks().filter(x=>!['Complete','Cancelled'].includes(x.status) && (x.daily || (x.due && x.due<=today()))).slice(0,5);
  return head('Your workspace','A clear view of your practice and daily work.','New task','new-task')+hero(t)+
    '<div class="grid stats">'+metric('Income & profit',money(t.profit),'Money')+metric('Expenses',money(t.expenses),'Money',true)+'</div>'+
    section('Today’s tasks','tasks','View all')+'<div class="stack">'+(due.length?due.map(taskItem).join(''):empty('A clear day','Add a task to plan your work.'))+'</div>'+
    section('Professional practice')+practice({...t,billed:data.entries.filter(e=>e.type==='Professional fee').reduce((a,e)=>a+e.amount,0),received:data.entries.filter(e=>e.type==='Professional fee').reduce((a,e)=>a+(e.settled||0),0),withheld:data.entries.filter(e=>e.type==='Professional fee').reduce((a,e)=>a+(e.withheld||0),0),open:data.entries.filter(e=>e.type==='Professional fee').reduce((a,e)=>a+Math.max(0,remaining(e)),0)},true)+
    section('Recent entries','money','Open ledger')+entryTable(sortedEntries().slice(0,5));
}
function filterBar(options,current,action) {
  return '<div class="filters">'+options.map(x=>'<button class="filter '+(x===current?'active':'')+'" data-act="'+action+'" data-value="'+esc(x)+'">'+esc(tr(x))+'</button>').join('')+'</div>';
}
function tasksView() {
  const list=sortedTasks().filter(t=>taskFilter==='All' || (taskFilter==='Daily'?t.daily:t.status===taskFilter));
  return head('Tasks','Manage daily work and track each status.','New task','new-task')+filterBar(['All','Daily',...statuses],taskFilter,'task-filter')+
    '<div class="stack">'+(list.length?list.map(taskItem).join(''):empty('No tasks here','Add a task or select another list.'))+'</div>';
}
function periodControls() {
  const options=['All time','This month','This year','Custom range'];
  return '<div class="card report-controls"><div class="field"><label for="period-select">'+esc(tr("Activity period"))+'</label><select id="period-select">'+options.map(p=>'<option value="'+esc(p)+'" '+(p===period?'selected':'')+'>'+esc(tr(p))+'</option>').join('')+'</select></div>'+
    (period==='Custom range'?'<div class="field"><label for="range-start">'+esc(tr("From"))+'</label><input type="date" id="range-start" value="'+esc(rangeStart)+'"></div><div class="field"><label for="range-end">'+esc(tr("Through"))+'</label><input type="date" id="range-end" value="'+esc(rangeEnd)+'"></div><button class="button secondary" data-act="apply-range">'+esc(tr("Apply"))+'</button>':'')+'</div>';
}
function moneyView() {
  const t=totals();
  const list=sortedEntries().filter(e=>inRange(e.date) && (moneyFilter==='All' || e.type===moneyFilter ||
    (moneyFilter==='Personal' && e.type==='Expense' && e.category==='Personal') ||
    (moneyFilter==='Practice expenses' && e.type==='Expense' && e.category==='Professional practice')));
  return head('Money','Track fees, expenses, dues and loans.','New entry','new-entry')+hero(t)+section('Activity')+periodControls()+
    '<div class="grid stats">'+metric('Income & profit',money(t.periodProfit),'Money')+metric('Expenses',money(t.periodExpenses),'Money',true)+'</div>'+
    section('Practice fees')+practice(t)+section('Ledger')+
    filterBar(['All',...types,'Personal','Practice expenses'],moneyFilter,'money-filter')+
    '<p class="hint">'+esc(tr("Ledger entries are filtered by entry date. Later fee collections appear in period summaries."))+'</p>'+entryTable(list);
}
function reportTasks() { return data.tasks.filter(t=>inRange(t.due || '')); }
function reportSummary() {
  const t=totals(), tasks=reportTasks();
  return '<div class="grid stats">'+metric('Income & profit',money(t.periodProfit),'Money')+
    metric('Expenses',money(t.periodExpenses),'Money',true)+metric('Fees collected',money(t.received),'Money')+
    metric('Open fees',money(t.open),'Reports')+'</div><div class="card" style="margin-top:13px"><div class="between"><div><h3>'+esc(tr("Task results"))+'</h3><p class="sub">'+tasks.length+' tasks in this period</p></div>'+pill('Complete')+'</div>'+
    '<div class="bars">'+statuses.map(s=>{
      const n=tasks.filter(x=>x.status===s).length;
      return '<div class="bar-row"><span>'+esc(s)+'</span><div class="track"><div class="fill" style="width:'+(tasks.length?100*n/tasks.length:0)+'%"></div></div><strong>'+n+'</strong></div>';
    }).join('')+'</div></div>';
}
function reportsView() {
  return head('Summary reports','Review practice results and export a printable PDF.','Export PDF','pdf')+
    periodControls()+section('Period summary')+reportSummary()+
    section('Professional fees')+practice(totals())+
    section('Entry detail')+entryTable(sortedEntries().filter(e=>inRange(e.date)))+
    '<p class="hint">'+esc(tr("PDF export opens your browser\u2019s print dialog. Choose Save as PDF."))+'</p>';
}
function settingsView() {
  return head('Settings','Manage your workspace and transfer data.')+
    '<div class="grid settings-grid"><div class="card"><h2>'+esc(tr("Workspace"))+'</h2><p class="sub">'+esc(tr("Set the display currency and starting balance."))+'</p>'+
    '<form id="settings-form"><div class="field"><label for="settings-language">'+esc(tr('Language'))+'</label><select id="settings-language"><option value="en" '+(language==='en'?'selected':'')+'>English</option><option value="bn" '+(language==='bn'?'selected':'')+'>বাংলা</option></select></div><div class="field"><label>'+esc(tr('Currency'))+'</label><strong>BDT · ৳</strong></div>'+
    field('Opening balance','opening',decimal(data.opening),'number','step="0.01" required')+
    '<button class="button primary">'+esc(tr("Save preferences"))+'</button></form></div>'+
    '<div class="card"><h2>'+esc(tr("Backup & transfer"))+'</h2><p class="sub">'+esc(tr("Move data between this browser and the Android app using a DayLedger JSON backup."))+'</p>'+
    '<div class="filters"><button class="button secondary" data-act="export">'+esc(tr("Export backup"))+'</button><button class="button secondary" data-act="import">'+esc(tr("Import backup"))+'</button></div>'+
    '<p class="hint">'+esc(tr("Import replaces the current workspace. Browser data is stored on this device. Automatic cloud sync is not enabled."))+'</p></div>'+
    '<div class="card"><h2>'+esc(tr("Location reminders"))+'</h2><p class="sub">'+esc(tr("Add coordinates to a task here or in Android. Background nearby alerts run in the Android app when enabled in its Settings."))+'</p></div></div>';
}
function render() {
  const before=JSON.stringify(data);
  normalize(data);
  if(before!==JSON.stringify(data)) save();
  nav();
  document.documentElement.lang=language;
  document.querySelectorAll('[data-i18n]').forEach(el=>{el.textContent=tr(el.dataset.i18n);});
  $('#language-select').value=language;
  $('#language-select').setAttribute('aria-label',tr('Language'));
  $('#today').textContent=new Date().toLocaleDateString(locale(),{weekday:'long',month:'long',day:'numeric',year:'numeric'});
  $('#view').innerHTML=({Home:home,Tasks:tasksView,Money:moneyView,Reports:reportsView,Settings:settingsView}[page])();
  $('#quick-add').textContent='＋ '+tr(page==='Tasks'?'New task':'New entry');
}
function field(label,name,value='',type='text',attrs='') {
  return '<div class="field"><label for="f-'+esc(name)+'">'+esc(tr(label))+'</label><input id="f-'+esc(name)+'" name="'+esc(name)+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></div>';
}
function selectField(label,name,options,value) {
  return '<div class="field"><label for="f-'+esc(name)+'">'+esc(tr(label))+'</label><select id="f-'+esc(name)+'" name="'+esc(name)+'">'+options.map(o=>'<option value="'+esc(o)+'" '+(o===value?'selected':'')+'>'+esc(tr(o))+'</option>').join('')+'</select></div>';
}
function textArea(label,name,value='') {
  return '<div class="field"><label for="f-'+esc(name)+'">'+esc(tr(label))+'</label><textarea id="f-'+esc(name)+'" name="'+esc(name)+'" rows="3">'+esc(value)+'</textarea></div>';
}
function openEditor(kind,id) {
  const record=id ? (kind==='task'?data.tasks:data.entries).find(x=>x.id===id) : null;
  editing={kind,id:record?.id || '',record:record?JSON.parse(JSON.stringify(record)):{payments:[]}};
  $('#dialog-title').textContent=tr((record?'Edit ':'New ')+(kind==='task'?'task':'money entry'));
  $('#dialog-error').textContent='';
  $('#delete-item').style.display=record?'inline-flex':'none';
  if(kind==='task') taskFields(record || {});
  else entryFields(record || {});
  $('#editor').showModal();
}
function taskFields(t) {
  $('#fields').innerHTML=field('Task name','title',t.title || '','text','required maxlength="160"')+
    '<div class="form-grid">'+selectField('List','status',statuses,t.status || 'To do')+field('Due date','due',t.due || today(),'date','required')+'</div>'+
    '<label class="inline-check"><input type="checkbox" name="daily" '+(t.daily?'checked':'')+'> '+esc(tr('Repeat every day'))+'</label><br>'+
    textArea('Notes','notes',t.notes || '')+'<h3>'+esc(tr("Place reminder"))+'</h3><p class="hint">'+esc(tr("Coordinates are used for nearby alerts in the Android app."))+'</p>'+
    field('Place name','place',t.place || '')+'<button type="button" class="button secondary" data-act="locate">'+esc(tr("Use current location"))+'</button><br><br>'+
    '<div class="form-grid">'+field('Latitude','lat',t.lat ?? '','number','step="any" min="-90" max="90"')+
    field('Longitude','lon',t.lon ?? '','number','step="any" min="-180" max="180"')+'</div>'+
    field('Alert radius (meters)','radius',t.radius || 200,'number','min="50" max="5000" step="1"');
}
function entryFields(e) {
  const type=e.type || 'Professional fee', initialCash=Number(e.settled || 0)-paymentTotal(e);
  $('#fields').innerHTML=selectField('Entry type','type',types,type)+field('Client / source / person','name',e.name || '','text','required maxlength="160"')+
    field('Amount / fee billed','amount',e.amount?decimal(e.amount):'','number','step="0.01" min="0.01" required')+
    '<div data-for="Professional fee">'+field('Service or matter','service',e.service || '')+field('Invoice or matter reference','reference',e.reference || '')+
    field('Tax withheld (TDS or equivalent)','withheld',decimal(e.withheld),'number','step="0.01" min="0"')+
    '<p class="hint">'+esc(tr("Withholding is entered manually. Record practice expenses separately."))+'</p></div>'+
    '<div data-for="Income">'+field('Source cost','cost',decimal(e.cost),'number','step="0.01" min="0"')+'<p id="profit-preview" class="hint"></p></div>'+
    '<div data-for="Expense">'+selectField('Expense category','category',['Personal','Professional practice','Business','Other'],e.category || 'Personal')+'</div>'+
    '<div data-for="Loan">'+selectField('Loan direction','direction',['Lent','Borrowed'],e.direction || 'Lent')+'</div>'+
    '<div data-for="Professional fee|Shop due|Loan">'+field('Cash received / repaid','settled',decimal(initialCash),'number','step="0.01" min="0"')+
    '<p class="hint" id="settled-hint"></p></div>'+
    '<div class="form-grid">'+field('Entry date','date',e.date || today(),'date','required')+
    '<div data-for="Professional fee|Shop due|Loan">'+field('Due date','due',e.due || today(),'date')+'</div></div>'+
    '<div data-for="Professional fee" id="payment-panel"><h3>'+esc(tr("Later collections"))+'</h3><div id="payment-list" class="stack"></div>'+
    '<div class="form-grid" style="margin-top:12px">'+field('Collection amount','paymentAmount','','number','step="0.01" min="0.01"')+
    field('Collection date','paymentDate',today(),'date')+'</div><button type="button" class="button secondary" data-act="add-payment">'+esc(tr("Add collection"))+'</button></div>';
  updateEntryType(); drawPayments(); previewProfit();
}
function updateEntryType() {
  const type=$('#f-type').value;
  document.querySelectorAll('[data-for]').forEach(el=>{
    const show=el.dataset.for.split('|').includes(type);
    el.hidden=!show;
    el.querySelectorAll('input,select,textarea').forEach(input=>input.disabled=!show);
  });
  $('#settled-hint').textContent=tr(type==='Professional fee'?'Cash received on the entry date. Add later collections below.':'Amount collected or repaid to date.');
}
function drawPayments() {
  const list=payments(editing.record || {});
  $('#payment-list').innerHTML=list.length?list.map(p=>'<div class="item"><div class="item-main"><strong>'+esc(money(p.amount))+'</strong><div class="sub">'+esc(prettyDate(p.date))+'</div></div><button type="button" class="link-button" data-act="remove-payment" data-id="'+esc(p.id)+'">'+esc(tr("Remove"))+'</button></div>').join(''):'<p class="hint">'+esc(tr("No later collections recorded."))+'</p>';
}
function previewProfit() {
  if(!$('#profit-preview')) return;
  try { $('#profit-preview').textContent='Profit '+money(cents($('#f-amount').value || '0')-cents($('#f-cost').value || '0')); }
  catch { $('#profit-preview').textContent=''; }
}
function addPayment() {
  try {
    const amount=cents($('#f-paymentAmount').value);
    const date=$('#f-paymentDate').value, entryDate=$('#f-date').value;
    const billed=cents($('#f-amount').value), initialCash=cents($('#f-settled').value || '0');
    const tax=cents($('#f-withheld').value || '0');
    if(amount<=0 || amount+initialCash+tax+paymentTotal(editing.record)>billed) throw Error('Collection exceeds the outstanding fee.');
    if(!date || date<entryDate || date>today()) throw Error('Choose a collection date between the entry date and today.');
    editing.record.payments.push({id:uid(),amount,date});
    $('#f-paymentAmount').value=''; $('#dialog-error').textContent=''; drawPayments();
  } catch(e) { $('#dialog-error').textContent=tr(e.message); }
}
function saveEditor() {
  const form=new FormData($('#edit-form')), get=n=>String(form.get(n) || '').trim();
  try {
    if(editing.kind==='task') {
      if(!get('title') || !get('due')) throw Error('Enter a task name and due date.');
      const t={...editing.record,id:editing.id || uid(),title:get('title'),status:get('status'),due:get('due'),
        daily:form.has('daily'),notes:get('notes'),place:get('place')};
      if(t.status==='Complete') t.doneDate=t.doneDate || today(); else delete t.doneDate;
      if(get('lat') || get('lon')) {
        const lat=Number(get('lat')), lon=Number(get('lon')), radius=Number(get('radius'));
        if(!get('lat') || !get('lon') || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180 || radius<50 || radius>5000) throw Error('Enter valid coordinates and a radius from 50 to 5000 meters.');
        Object.assign(t,{lat,lon,radius});
      } else { delete t.lat; delete t.lon; delete t.radius; }
      const index=data.tasks.findIndex(x=>x.id===t.id);
      if(index<0) data.tasks.push(t); else data.tasks[index]=t;
    } else {
      const type=get('type'), amount=cents(get('amount')), date=get('date');
      if(!get('name') || amount<=0 || !date) throw Error('Enter a name, amount and date.');
      if(type!=='Professional fee' && paymentTotal(editing.record)>0) throw Error('Remove later collections before changing the entry type.');
      const e={id:editing.id || uid(),type,name:get('name'),amount,date,cost:0,settled:0,withheld:0};
      if(type==='Income') e.cost=cents(get('cost') || '0');
      if(type==='Expense') e.category=get('category');
      if(type==='Loan') e.direction=get('direction');
      if(['Professional fee','Shop due','Loan'].includes(type)) {
        e.settled=cents(get('settled') || '0'); e.due=get('due');
        if(type==='Professional fee') {
          e.withheld=cents(get('withheld') || '0'); e.service=get('service'); e.reference=get('reference');
          e.payments=payments(editing.record); e.settled+=paymentTotal(editing.record);
          if(e.payments.some(p=>p.date<date)) throw Error('Entry date must precede later collections.');
        }
        if(e.settled+e.withheld>amount) throw Error('Cash and withholding cannot exceed the amount.');
      }
      const index=data.entries.findIndex(x=>x.id===e.id);
      if(index<0) data.entries.push(e); else data.entries[index]=e;
    }
    save(); $('#editor').close(); render(); toast('Saved.');
  } catch(e) { $('#dialog-error').textContent=tr(e.message); }
}
function deleteEditor() {
  if(!editing.id || !confirm('Delete this record from the workspace?')) return;
  const key=editing.kind==='task'?'tasks':'entries';
  data[key]=data[key].filter(x=>x.id!==editing.id); save(); $('#editor').close(); render(); toast('Deleted.');
}
function setPeriod(value) {
  period=value; const now=today(), y=now.slice(0,4), ym=now.slice(0,7);
  if(value==='All time') {rangeStart='';rangeEnd='';}
  else if(value==='This month') {rangeStart=ym+'-01'; const [year,month]=ym.split('-').map(Number); rangeEnd=ym+'-'+new Date(year,month,0).getDate();}
  else if(value==='This year') {rangeStart=y+'-01-01';rangeEnd=y+'-12-31';}
  else if(!rangeStart) {rangeStart=y+'-01-01';rangeEnd=now;}
  render();
}
function exportBackup() {
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url; a.download='DayLedger-'+today()+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function importBackup(file) {
  try {
    const imported=normalize(JSON.parse(await file.text()));
    if(!confirm(tr('Replace this browser’s workspace with the imported backup?'))) return;
    data=imported; save(); render(); toast('Backup restored.');
  } catch(e) { toast(e.message || 'Unable to read backup.'); }
  finally { $('#import-file').value=''; }
}
function pdfReport() {
  const t=totals(), tasks=reportTasks(), entries=sortedEntries().filter(e=>inRange(e.date));
  const rows=entries.map(e=>'<tr><td>'+esc(e.name)+'</td><td>'+esc(tr(e.type))+'</td><td>'+esc(prettyDate(e.date))+'</td><td>'+esc(money(e.amount))+'</td><td>'+esc(entryDetail(e))+'</td></tr>').join('');
  const collections=[];
  for(const e of data.entries.filter(x=>x.type==='Professional fee')) {
    const initialCash=Number(e.settled || 0)-paymentTotal(e);
    if(initialCash && inRange(e.date)) collections.push({name:e.name,date:e.date,amount:initialCash});
    for(const p of payments(e)) if(inRange(p.date)) collections.push({name:e.name,date:p.date,amount:p.amount});
  }
  collections.sort((a,b)=>a.date.localeCompare(b.date));
  $('#print-report').innerHTML='<h1>'+esc(tr('DayLedger · Practice summary'))+'</h1><p>'+esc(tr('Period'))+': '+esc(rangeStart?rangeStart+' – '+rangeEnd:tr('All time'))+'</p><p>'+esc(tr('Generated'))+' '+esc(prettyDate(today()))+'</p>'+
    '<h2>'+esc(tr('FINANCIAL SUMMARY'))+'</h2><table><tbody>'+[
      ['Income & profit',t.periodProfit],['Expenses',t.periodExpenses],['Professional fees billed',t.billed],
      ['Professional cash received',t.received],['Tax withheld',t.withheld],['Open fees at period end',t.open],['Current cash balance (all time)',t.cash]
    ].map(([name,n])=>'<tr><td>'+esc(tr(name))+'</td><td><strong>'+esc(money(n))+'</strong></td></tr>').join('')+'</tbody></table>'+
    '<h2>'+esc(tr("Task results"))+'</h2><table><tbody>'+statuses.map(s=>'<tr><td>'+esc(tr(s))+'</td><td>'+tasks.filter(x=>x.status===s).length+'</td></tr>').join('')+'</tbody></table>'+
    '<h2>'+esc(tr('Professional collections'))+'</h2>'+(collections.length?'<table><thead><tr><th>'+esc(tr('Client'))+'</th><th>'+esc(tr("Date"))+'</th><th>'+esc(tr('Cash'))+'</th></tr></thead><tbody>'+collections.map(p=>'<tr><td>'+esc(p.name)+'</td><td>'+esc(prettyDate(p.date))+'</td><td>'+esc(money(p.amount))+'</td></tr>').join('')+'</tbody></table>':'<p>'+esc(tr('No collections in this period.'))+'</p>')+
    '<h2>'+esc(tr('Ledger entries'))+'</h2>'+(rows?'<table><thead><tr><th>'+esc(tr("Entry"))+'</th><th>'+esc(tr("Type"))+'</th><th>'+esc(tr("Date"))+'</th><th>'+esc(tr("Amount"))+'</th><th>'+esc(tr('Details'))+'</th></tr></thead><tbody>'+rows+'</tbody></table>':'<p>'+esc(tr('No entries in this period.'))+'</p>')+
    '<p>'+esc(tr('Withholding uses the entry date. Later collections use their collection dates.'))+'</p>';
  window.print();
}
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-page],[data-act]');
  if(!target) return;
  if(target.dataset.page) {page=target.dataset.page;render();return;}
  const act=target.dataset.act, id=target.dataset.id, value=target.dataset.value;
  switch(act) {
    case 'new-task': openEditor('task');break;
    case 'new-entry': openEditor('entry');break;
    case 'edit-task': openEditor('task',id);break;
    case 'edit-entry': openEditor('entry',id);break;
    case 'toggle-task': {
      const t=data.tasks.find(x=>x.id===id); if(!t) break;
      t.status=t.status==='Complete'?'To do':'Complete'; t.doneDate=t.status==='Complete'?today():'';
      save();render();break;
    }
    case 'tasks': page='Tasks';render();break;
    case 'money': page='Money';moneyFilter='All';render();break;
    case 'practice': page='Money';moneyFilter='Professional fee';render();break;
    case 'task-filter': taskFilter=value;render();break;
    case 'money-filter': moneyFilter=value;render();break;
    case 'apply-range': {
      const a=$('#range-start').value,b=$('#range-end').value;
      if(!a || !b || a>b) {toast('Choose a valid date range.');break;}
      rangeStart=a;rangeEnd=b;render();break;
    }
    case 'locate':
      if(!navigator.geolocation) {$('#dialog-error').textContent='Location is unavailable in this browser.';break;}
      navigator.geolocation.getCurrentPosition(p=>{
        if(!$('#f-lat')) return;
        $('#f-lat').value=p.coords.latitude.toFixed(6);$('#f-lon').value=p.coords.longitude.toFixed(6);
        $('#dialog-error').textContent='';
      },()=>{$('#dialog-error').textContent='Location could not be captured. Enter coordinates manually.';},{timeout:15000});
      break;
    case 'add-payment': addPayment();break;
    case 'remove-payment': editing.record.payments=payments(editing.record).filter(p=>p.id!==id);drawPayments();break;
    case 'export': exportBackup();break;
    case 'import': $('#import-file').click();break;
    case 'pdf': pdfReport();break;
  }
});
document.addEventListener('change',event=>{
  if(['language-select','settings-language'].includes(event.target.id)) {
    language=event.target.value==='bn'?'bn':'en';
    try { localStorage.setItem(LANGUAGE_KEY,language); } catch {}
    render();
  }
  if(event.target.id==='period-select') setPeriod(event.target.value);
  if(event.target.id==='f-type') updateEntryType();
  if(event.target.id==='import-file' && event.target.files[0]) importBackup(event.target.files[0]);
});
document.addEventListener('input',event=>{if(['f-amount','f-cost'].includes(event.target.id)) previewProfit();});
document.addEventListener('submit',event=>{
  if(event.target.id==='edit-form') {event.preventDefault();saveEditor();}
  if(event.target.id==='settings-form') {
    event.preventDefault();
    try {
      const f=new FormData(event.target);
      const opening=cents(f.get('opening'),true);
      data.currency='BDT';data.opening=opening;save();render();toast('Preferences saved.');
    } catch(e) {toast(e.message);}
  }
});
$('#quick-add').addEventListener('click',()=>openEditor(page==='Tasks'?'task':'entry'));
$('#close-dialog').addEventListener('click',()=>$('#editor').close());
$('#cancel-dialog').addEventListener('click',()=>$('#editor').close());
$('#delete-item').addEventListener('click',deleteEditor);
render();
if('serviceWorker' in navigator && location.protocol!=='file:') window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
