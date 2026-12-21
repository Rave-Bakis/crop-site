(function () {
  'use strict';
  // This static prototype has no authentication service or server database.
  // Persist each change before reporting success; invoice customer details are snapshots.
  var key = 'crop-credit-sales-v1';
  var state = { customers: [], invoices: [] };
  var storageError = '';
  try {
    var saved = localStorage.getItem(key);
    if (saved) {
      var parsed = JSON.parse(saved);
      if (!Array.isArray(parsed.customers) || !Array.isArray(parsed.invoices)) throw new Error('Invalid records');
      state = parsed;
    }
  } catch (e) { storageError = 'Saved credit records could not be read. Please restore browser storage before saving changes.'; }
  var invoiceView = document.getElementById('view-generate-invoice');
  if (!invoiceView) return;
  var selectedInvoice = null, customerSource = 'sales', returnFocus;
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
  function uid(prefix) { return prefix + '-' + crypto.randomUUID(); }
  function money(n) { return window.cropMarket.format(n,2); }
  function round(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function date(v) { return v ? new Date(v + 'T12:00:00').toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'}) : '—'; }
  function validDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v+'T12:00:00Z').toISOString().slice(0,10) === v; }
  function commit(next) {
    if (storageError) { alert(storageError); return false; }
    try {
      // Refuse stale writes from another open tab rather than overwrite its changes.
      var existing = localStorage.getItem(key);
      if (existing && JSON.stringify(JSON.parse(existing)) !== JSON.stringify(state)) { alert('Credit records changed in another tab. Reload this page before saving.'); return false; }
      localStorage.setItem(key, JSON.stringify(next)); state = next; syncCreditOrders(); return true;
    } catch (e) { alert('Unable to save. Browser storage may be full or unavailable. Your changes have not been recorded.'); return false; }
  }
  function canRecordPayment() { return /^(super admin|admin|business owner|owner)$/i.test(invoiceView.querySelector('.dash-user-role').textContent.trim()); }
  // Read older single-payment invoices without rewriting their saved audit record.
  function payments(i) { return Array.isArray(i.payments) ? i.payments : i.payment ? [i.payment] : []; }
  function paidAmount(i) { return round(payments(i).reduce(function(sum,p){return sum + Number(p.amount);},0)); }
  function balance(i) { return round(Math.max(0, i.total - paidAmount(i))); }
  function overdue(i) { return balance(i) > 0 && i.dueDate < today(); }
  function status(i) { return balance(i) === 0 ? 'Paid' : paidAmount(i) > 0 ? 'Partially Paid' : overdue(i) ? 'Overdue' : 'Unpaid'; }
  function badge(i) {
    var s = status(i);
    var style=s==='Paid'?'matched':s==='Partially Paid'?'partial':s==='Overdue'?'discrepancy':'pending';
    return '<span class="grl-status-pill '+style+'">'+s+'</span>' + (s === 'Partially Paid' && overdue(i) ? ' <span class="grl-status-pill discrepancy">Overdue</span>' : '');
  }
  function field(label,id,type,value,required) { return '<div class="gis-field"><label for="'+id+'">'+label+(required?' *':'')+'</label><input id="'+id+'" type="'+type+'" value="'+esc(value || '')+'" '+(required?'required':'')+'></div>'; }
  function val(id) { return document.getElementById(id).value.trim(); }
  function notify(message) { document.getElementById('gis-action-status-text').textContent=message; document.getElementById('gis-action-status').classList.add('show'); }

  // The existing selectable POS customers are also available to the invoice selector.
  var seeds = Array.from(document.querySelectorAll('#pos-swipe-chips .pos-swipe-chip')).map(function(chip,index) {
    var name=chip.querySelector('.pos-swipe-chip-name').textContent, contact=chip.querySelector('.pos-swipe-chip-sub').textContent;
    return {id:'existing-user-'+index,type:'user',name:name,phone:contact.includes('@')?'':contact,email:contact.includes('@')?contact:'',address:''};
  });
  function customers() { return seeds.concat(state.customers); }
  function customerOptions() { return '<option value="">Select a customer</option>' + customers().map(function(c) { return '<option value="'+esc(c.id)+'">'+esc(c.name)+' — '+(c.type==='store'?'Store':'User')+'</option>'; }).join(''); }
  var bill = document.getElementById('gis-cust-name').closest('.gis-card');
  bill.innerHTML = '<div class="ci-heading"><h3>Bill To</h3><button type="button" class="gis-add-item-btn" onclick="openAddCustomerModal(\'invoice\')">+ New Customer</button></div><div class="gis-field"><label for="ci-customer">Customer *</label><select id="ci-customer" onchange="ciSelectCustomer()">'+customerOptions()+'</select></div><div class="gis-field ci-billing-email"><label for="ci-billing-email">Customer Email</label><input type="email" id="ci-billing-email" readonly placeholder="Select a customer to see their email"></div><div id="ci-customer-summary" class="ci-muted" style="margin-top:12px">Select a saved customer or create a new profile here.</div>';
  var details = invoiceView.querySelector('.gis-main-col');
  details.insertAdjacentHTML('beforeend','<div class="gis-card"><h3>Credit Terms &amp; Notes</h3><p class="ci-muted">This invoice will be recorded as an unpaid credit order until payment is confirmed.</p><div class="gis-field"><label for="ci-notes">Payment terms / order notes</label><textarea id="ci-notes" rows="3" placeholder="Agreed payment terms, delivery details or purchase reference"></textarea></div></div>');
  var actions=invoiceView.querySelector('.gis-side-col .gis-card');
  actions.querySelector('h4').insertAdjacentHTML('afterend','<button type="button" class="gis-action-btn primary" id="ci-generate" onclick="ciGenerate()">Generate Credit Invoice</button><button type="button" class="gis-action-btn" onclick="ciOpenRegister()">View Credit Invoices</button><p class="ci-muted" id="ci-saved-message" role="status">Generate once to save this credit order.</p>');
  actions.querySelector('[onclick="gisAction(\'pdf\')"]').textContent='Print / Save PDF';
  actions.querySelector('[onclick="gisAction(\'email\')"]').textContent='Draft Email';
  actions.querySelector('[onclick="gisAction(\'email\')"]').insertAdjacentHTML('afterend','<button type="button" class="gis-action-btn" onclick="gisAction(\'whatsapp\')">Send via WhatsApp</button>');
  var heading=invoiceView.querySelector('h1');
  heading.insertAdjacentHTML('afterend','<p class="ci-muted">Sell on credit and track each customer’s payment.</p>');
  function nextNumber() { var n=248; state.invoices.forEach(function(i){var m=/^INV-(\d+)$/.exec(i.number);if(m)n=Math.max(n,Number(m[1])+1);});return 'INV-'+String(n).padStart(4,'0'); }
  document.getElementById('gis-inv-number').value=nextNumber();
  document.getElementById('gis-inv-date').value=today();
  document.getElementById('gis-due-date').value=today();
  window.ciSelectCustomer=function(){
    var c=customers().find(function(c){return c.id===val('ci-customer');});
    var email=document.getElementById('ci-billing-email');
    email.value=c ? c.email || '' : '';
    email.placeholder=c ? 'No email saved for this customer' : 'Select a customer to see their email';
    document.getElementById('ci-customer-summary').textContent=c?[c.type==='store'?'Store profile':'User profile',c.contactName,c.phone,c.email,c.address,c.type==='store'?'Default credit term: '+c.creditDays+' days':''].filter(Boolean).join(' · '):'Select a saved customer or create a new profile here.';
    if(c && c.type==='store') { var d=new Date((val('gis-inv-date')||today())+'T12:00:00');d.setDate(d.getDate()+Number(c.creditDays||0));document.getElementById('gis-due-date').value=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  };
  function refreshCustomers(id){ document.getElementById('ci-customer').innerHTML=customerOptions();document.getElementById('ci-customer').value=id||'';ciSelectCustomer();renderPosCustomers(); }

  // Keep preview amounts identical to the persisted invoice, including kobo.
  window.gisLineTotal=function(row){var total=round((Number(row.querySelector('.gis-qty').value)||0)*(cropMarket.parse(row.querySelector('.gis-price').value)||0));row.querySelector('.gis-line-total').textContent=money(total);return total;};
  window.gisRecalcTotals=function(){var subtotal=round(Array.from(document.querySelectorAll('#gis-items-body .gis-item-row')).reduce(function(sum,row){return sum+gisLineTotal(row);},0)),vat=round(subtotal*0.075);document.getElementById('gis-subtotal').textContent=money(subtotal);document.getElementById('gis-vat').textContent=money(vat);document.getElementById('gis-total').textContent=money(round(subtotal+vat));};
  gisRecalcTotals();

  var overlay=document.getElementById('addcust-modal-overlay');
  overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','ci-profile-title');
  var modal=overlay.querySelector('.addcust-modal');
  window.openAddCustomerModal=function(source){customerSource=source==='invoice'?'invoice':'sales';if(!overlay.classList.contains('open'))returnFocus=document.activeElement;modal.innerHTML='<h2 id="ci-profile-title">Create Customer Profile</h2><p class="sub">What kind of customer are you adding?</p><div class="ci-profile-options"><button type="button" onclick="ciCustomerForm(\'store\')"><strong>Store Profile</strong><span>Smaller stores buying goods on credit. Save business, contact and payment terms.</span></button><button type="button" onclick="ciCustomerForm(\'user\')"><strong>User Profile</strong><span>An individual customer. Save their personal and contact details.</span></button></div><button type="button" class="addcust-btn-cancel" onclick="closeAddCustomerModal()">Cancel</button>';overlay.classList.add('open');modal.querySelector('button').focus();};
  window.closeAddCustomerModal=function(){overlay.classList.remove('open');if(returnFocus)returnFocus.focus();};
  window.ciCustomerForm=function(type){
    var store=type==='store';
    modal.innerHTML='<h2 id="ci-profile-title">'+(store?'New Store Profile':'New User Profile')+'</h2><p class="sub">'+(store?'Business details for a store that buys on credit.':'Personal details for an individual customer.')+'</p><form class="addcust-form" id="ci-customer-form"><div class="gis-grid-2">'+field(store?'Store / business name':'Full name','ci-name','text','',true)+(store?field('Owner / contact person','ci-contact','text','',true):'')+field('Phone number','ci-phone','tel','',true)+field('Email address','ci-email','email','',false)+'</div>'+field(store?'Store address':'Address','ci-address','text','',store)+(store?'<div class="gis-grid-2">'+field('Business registration number (optional)','ci-registration','text','',false)+field('Default payment term (days)','ci-credit-days','number','30',true)+'</div>':'')+'<button type="submit" class="addcust-btn-primary">Create '+(store?'Store':'User')+' Profile</button><button type="button" class="addcust-btn-cancel" onclick="openAddCustomerModal(\''+customerSource+'\')">Back</button></form>';
    if(store){document.getElementById('ci-credit-days').min='0';document.getElementById('ci-credit-days').max='365';document.getElementById('ci-credit-days').step='1';}
    document.getElementById('ci-customer-form').onsubmit=function(event){event.preventDefault();
      if(!val('ci-name') || !val('ci-phone') || (store && (!val('ci-contact') || !val('ci-address')))){alert('Please complete all required customer details.');return;}
      var days=store?Number(val('ci-credit-days')):0;
      if(!Number.isInteger(days)||days<0||days>365){alert('Payment terms must be between 0 and 365 days.');return;}
      var c={id:uid('CUS'),type:type,name:val('ci-name'),phone:val('ci-phone'),email:val('ci-email'),address:val('ci-address'),contactName:store?val('ci-contact'):'',registration:store?val('ci-registration'):'',creditDays:days,createdAt:new Date().toISOString()};
      var duplicate=customers().find(function(x){return x.name.toLowerCase()===c.name.toLowerCase() && x.phone.replace(/\D/g,'')===c.phone.replace(/\D/g,'');});
      if(duplicate){alert('This customer profile already exists. Select the saved customer.');return;}
      if(!commit({customers:state.customers.concat([c]),invoices:state.invoices}))return;
      refreshCustomers(customerSource==='invoice'?c.id:val('ci-customer'));
      if(customerSource==='sales')pickPos(c);
      closeAddCustomerModal();
    };document.getElementById('ci-name').focus();
  };
  function pickPos(c){
    document.getElementById('pos-walkin-avatar').textContent=c.name.split(/\s+/).slice(0,2).map(function(n){return n[0];}).join('').toUpperCase();
    document.getElementById('pos-walkin-name').textContent=c.name;
    document.getElementById('pos-walkin-phone').textContent=[c.phone||c.email,c.type==='store'?'Store · '+c.creditDays+' day credit terms':'User'].join(' · ');
    document.getElementById('pos-loyalty-row').style.display=c.type==='store'?'none':'';
  }
  function renderPosCustomers(){var chips=document.getElementById('pos-swipe-chips'),search=document.querySelector('#pos-cust-walkin-panel .pos-cust-search input'),q=search.value.trim().toLowerCase();chips.replaceChildren();customers().filter(function(c){return [c.name,c.phone,c.email,c.contactName].join(' ').toLowerCase().includes(q);}).forEach(function(c){var b=document.createElement('button');b.type='button';b.className='pos-swipe-chip ci-customer-chip';b.innerHTML='<div><div class="pos-swipe-chip-name">'+esc(c.name)+'</div><div class="pos-swipe-chip-sub">'+esc(c.type==='store'?'Store · '+c.phone:c.phone||c.email)+'</div></div>';b.onclick=function(){pickPos(c);};chips.appendChild(b);});if(!chips.children.length)chips.innerHTML='<p class="ci-muted">No matching customers. Create a customer profile above.</p>';}
  document.querySelector('#pos-cust-walkin-panel .pos-cust-search input').addEventListener('input',renderPosCustomers);
  renderPosCustomers();

  window.ciGenerate=function(){
    if(selectedInvoice){notify('This invoice is already saved. Open it in Credit Invoices or start a new invoice.');return selectedInvoice;}
    var c=customers().find(function(c){return c.id===val('ci-customer');});
    if(!c){alert('Select a customer or create a customer profile first.');return null;}
    var issued=val('gis-inv-date'),due=val('gis-due-date');
    if(!validDate(issued)||!validDate(due)||due<issued){alert('Enter valid invoice and due dates. The due date cannot be before the invoice date.');return null;}
    var items=Array.from(document.querySelectorAll('#gis-items-body .gis-item-row')).map(function(row){var desc=row.querySelector('.gis-desc-input');return {description:desc?desc.value.trim():'',quantity:Number(row.querySelector('.gis-qty').value),unitPrice:cropMarket.parse(row.querySelector('.gis-price').value)};});
    if(!items.length||items.some(function(i){return !i.description||!Number.isFinite(i.quantity)||i.quantity<=0||!Number.isFinite(i.unitPrice)||i.unitPrice<=0||!Number.isFinite(i.quantity*i.unitPrice);})){alert('Add a description, a quantity above zero and a unit price above zero for every invoice item.');return null;}
    items.forEach(function(i){i.total=round(i.quantity*i.unitPrice);});
    var subtotal=round(items.reduce(function(sum,i){return sum+i.total;},0)),vat=round(subtotal*0.075);
    if(!Number.isSafeInteger(Math.round((subtotal+vat)*100))){alert('Invoice amount is too large. Please check the quantities and prices.');return null;}
    var i={id:uid('CR'),number:nextNumber(),issuer:{name:window.cropBusinessProfile.get().name||invoiceView.querySelector('.dash-sidebar-head .name').textContent.trim()},customerId:c.id,customer:JSON.parse(JSON.stringify(c)),date:issued,dueDate:due,items:items,subtotal:subtotal,vat:vat,total:round(subtotal+vat),notes:val('ci-notes'),bank:{name:val('gis-bank-name'),accountNumber:val('gis-account-number'),accountName:val('gis-account-name')},createdAt:new Date().toISOString(),payments:[]};
    if(!commit({customers:state.customers,invoices:state.invoices.concat([i])}))return null;
    selectedInvoice=i;
    document.getElementById('gis-inv-number').value=i.number;
    // A saved invoice is immutable; subsequent output actions reuse the same record.
    invoiceView.querySelectorAll('.gis-main-col input,.gis-main-col select,.gis-main-col textarea,.gis-main-col button').forEach(function(el){el.disabled=true;});
    document.getElementById('ci-generate').disabled=true;
    document.getElementById('ci-saved-message').innerHTML='<strong>'+esc(i.number)+'</strong> saved as an unpaid credit order. Due '+date(i.dueDate)+'. <button type="button" class="ci-link" onclick="ciNewInvoice()">Start New Invoice</button>';
    notify('Credit invoice saved. Outstanding: '+money(i.total));renderRegister();return i;
  };
  window.ciNewInvoice=function(){selectedInvoice=null;invoiceView.querySelectorAll('.gis-main-col input,.gis-main-col select,.gis-main-col textarea,.gis-main-col button').forEach(function(el){el.disabled=false;});document.getElementById('ci-generate').disabled=false;document.getElementById('gis-inv-number').value=nextNumber();document.getElementById('gis-inv-date').value=today();document.getElementById('gis-due-date').value=today();['gis-bank-name','gis-account-number','gis-account-name','ci-notes'].forEach(function(id){document.getElementById(id).value='';});document.getElementById('ci-customer').value='';ciSelectCustomer();var body=document.getElementById('gis-items-body');body.innerHTML='';gisAddItem();document.getElementById('ci-saved-message').textContent='Generate once to save this credit order.';document.getElementById('gis-action-status').classList.remove('show');showView('generate-invoice');};

  var register=document.createElement('div');register.id='view-credit-invoices';register.className='view';
  var shell=document.createElement('div');shell.className='dash-shell';shell.appendChild(invoiceView.querySelector('.dash-sidebar').cloneNode(true));
  var main=document.createElement('div');main.className='dash-main';main.appendChild(invoiceView.querySelector('.dash-topbar').cloneNode(true));
  var content=document.createElement('div');content.className='ci-content';main.appendChild(content);shell.appendChild(main);register.appendChild(shell);document.body.appendChild(register);
  document.querySelectorAll('.dash-sidebar').forEach(function(sidebar){var nav=Array.from(sidebar.querySelectorAll('.subitem')).find(function(b){return b.textContent.trim()==='Generate Invoice';});if(nav){var b=document.createElement('button');b.type='button';b.className='subitem ci-nav';b.textContent='Credit Invoices';b.onclick=function(){ciOpenRegister();};nav.insertAdjacentElement('afterend',b);}});
  window.ciOpenRegister=function(){showView('credit-invoices');register.querySelectorAll('.subitem').forEach(function(b){b.classList.toggle('active',b.classList.contains('ci-nav'));});renderRegister();};
  var paymentOverlay=document.createElement('div');
  paymentOverlay.id='ci-payment-overlay';paymentOverlay.className='modal-overlay';
  paymentOverlay.setAttribute('role','dialog');paymentOverlay.setAttribute('aria-modal','true');paymentOverlay.setAttribute('aria-labelledby','ci-payment-title');
  paymentOverlay.onclick=function(event){if(event.target===paymentOverlay)ciClosePaymentModal();};
  document.body.appendChild(paymentOverlay);
  var paymentReturnFocus;
  window.ciOpenPaymentModal=function(){if(!document.getElementById('ci-payment-form'))return;paymentReturnFocus=document.activeElement;paymentOverlay.classList.add('open');paymentOverlay.querySelector('button').focus();};
  window.ciClosePaymentModal=function(){paymentOverlay.classList.remove('open');if(paymentReturnFocus&&paymentReturnFocus.isConnected)paymentReturnFocus.focus();};
  function kpi(label,value,index,highlight){
    var icon=document.querySelectorAll('#view-supplier-invoices .grl-kpi-icon')[index];
    return '<div class="grl-kpi-card '+(highlight?'highlight':'')+'">'+(icon?icon.outerHTML:'')+'<div class="grl-kpi-lbl">'+label+'</div><div class="grl-kpi-val">'+value+'</div></div>';
  }
  function renderRegister(){
    content.innerHTML='<div class="gra-hero ci-list-hero"><div><h1>Credit Invoices</h1><p class="gra-subtitle">Track customer credit orders and payments.</p></div><button type="button" class="grl-download-btn" onclick="showView(\'generate-invoice\')">+ Generate Invoice</button></div><div class="grl-kpi-grid">'+kpi('Total Invoices',state.invoices.length,0)+kpi('Outstanding Balance',money(state.invoices.reduce(function(sum,i){return sum+balance(i);},0)),1)+kpi('Overdue Balance',money(state.invoices.filter(overdue).reduce(function(sum,i){return sum+balance(i);},0)),2)+kpi('Total Payment Received',money(state.invoices.reduce(function(sum,i){return sum+paidAmount(i);},0)),3,true)+'</div><div class="sh-filters"><div class="sh-search-wrap"><svg viewBox="0 0 18 18" fill="none" stroke-width="1.4"><circle cx="8" cy="8" r="6.5"/><path d="M13 13l4 4"/></svg><input class="sh-search-input" id="ci-search" aria-label="Search invoices" placeholder="Search by invoice or customer..." oninput="ciFilterInvoices()"></div><select class="sh-branch-select" id="ci-customer-filter" aria-label="Filter by customer" onchange="ciFilterInvoices()"><option value="">All Customers</option>'+Array.from(new Map(state.invoices.map(function(i){return [i.customerId,i.customer];})).entries()).map(function(entry){return '<option value="'+esc(entry[0])+'">'+esc(entry[1].name)+'</option>';}).join('')+'</select><select class="sh-branch-select" id="ci-status" aria-label="Filter by payment status" onchange="ciFilterInvoices()"><option value="">All Status</option><option>Unpaid</option><option>Partially Paid</option><option>Overdue</option><option>Paid</option></select><button type="button" class="grl-download-btn" onclick="ciDownloadReport()">Download Report</button></div><div class="sh-table-wrap"><div class="ci-table-wrap"><table class="grl-table"><thead><tr><th>Invoice Number</th><th>Date</th><th>Customer</th><th class="right">Amount</th><th class="right">Paid</th><th class="right">Balance Due</th><th>Due Date</th><th>Status</th><th>Actions</th></tr></thead><tbody id="ci-invoice-rows"></tbody></table></div><div class="ci-register-footer" id="ci-register-count" role="status"></div></div>';
    ciFilterInvoices();
  }
  function filteredInvoices(){var q=val('ci-search').toLowerCase(),s=val('ci-status'),customer=val('ci-customer-filter');return state.invoices.slice().reverse().filter(function(i){return (!customer||i.customerId===customer)&&(!s||(s==='Overdue'?overdue(i):status(i)===s))&&(!q||[i.number,i.customer.name,i.customer.phone].join(' ').toLowerCase().includes(q));});}
  window.ciFilterInvoices=function(){
    var rows=filteredInvoices();
    document.getElementById('ci-invoice-rows').innerHTML=rows.length?rows.map(function(i){return '<tr><td><button type="button" class="ci-link grl-lpo-link" data-id="'+esc(i.id)+'" onclick="ciOpenInvoice(this.dataset.id)">'+esc(i.number)+'</button></td><td>'+date(i.date)+'</td><td>'+esc(i.customer.name)+'<small class="ci-table-sub">'+esc(i.customer.type==='store'?'Store':'User')+'</small></td><td class="right">'+money(i.total)+'</td><td class="right">'+money(paidAmount(i))+'</td><td class="right">'+money(balance(i))+'</td><td class="'+(overdue(i)?'ci-overdue-date':'')+'">'+date(i.dueDate)+'</td><td>'+badge(i)+'</td><td><button type="button" class="grl-action-btn view" aria-label="View '+esc(i.number)+'" title="View Invoice" data-id="'+esc(i.id)+'" onclick="ciOpenInvoice(this.dataset.id)"><svg viewBox="0 0 16 16" fill="none" stroke-width="1.4"><path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5Z"/><circle cx="8" cy="8" r="2.2"/></svg></button></td></tr>';}).join(''):'<tr><td colspan="9" class="ci-empty">'+(state.invoices.length?'No invoices match these filters.':'No credit invoices yet. Generate an invoice to start tracking payment.')+'</td></tr>';
    document.getElementById('ci-register-count').textContent='Showing '+rows.length+' of '+state.invoices.length+' invoices';
  };
  window.ciDownloadReport=function(){
    var rows=[['Invoice','Date','Customer','Amount','Paid','Balance Due','Due Date','Status']].concat(filteredInvoices().map(function(i){return [i.number,i.date,i.customer.name,i.total,paidAmount(i),balance(i),i.dueDate,status(i)];}));
    var csv=rows.map(function(row){return row.map(function(value){var text=String(value);if(/^[=+@\-\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}).join(',');}).join('\r\n');
    var url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8;'})),link=document.createElement('a');link.href=url;link.download='credit-invoices-'+today()+'.csv';document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000);
  };
  function invoiceMarkup(i){return '<div class="ci-heading"><div><h2>'+esc(i.number)+'</h2><p class="ci-muted">Credit Order · Issued '+date(i.date)+' · Due '+date(i.dueDate)+'</p></div>'+badge(i)+'</div><div class="gis-grid-2"><div><h3>Bill To</h3><p>'+esc(i.customer.name)+'<br>'+[i.customer.contactName,i.customer.phone,i.customer.email,i.customer.address].filter(Boolean).map(esc).join('<br>')+'</p></div><div><h3>Payment Account</h3><p>'+[i.bank.name,i.bank.accountName,i.bank.accountNumber].filter(Boolean).map(esc).join('<br>')+'</p></div></div><div class="ci-table-wrap"><table class="ci-table"><thead><tr><th>Description</th><th>Quantity</th><th>Unit Price</th><th>Total</th></tr></thead><tbody>'+i.items.map(function(it){return '<tr><td>'+esc(it.description)+'</td><td>'+it.quantity+'</td><td>'+money(it.unitPrice)+'</td><td>'+money(it.total)+'</td></tr>';}).join('')+'</tbody></table></div><div class="ci-summary"><p>Subtotal <strong>'+money(i.subtotal)+'</strong></p><p>VAT (7.5%) <strong>'+money(i.vat)+'</strong></p><p>Total <strong>'+money(i.total)+'</strong></p><p>Amount Paid <strong>'+money(paidAmount(i))+'</strong></p><p>Balance Due <strong>'+money(balance(i))+'</strong></p></div>'+(i.notes?'<h3>Credit Terms &amp; Notes</h3><p class="ci-notes">'+esc(i.notes)+'</p>':'')+paymentHistory(i);}
  function invoiceAmountWords(amount){
    var small=['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
    var tens=['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
    function group(n){var parts=[];if(n>=100){parts.push(small[Math.floor(n/100)]+' Hundred');n%=100;}if(n>=20){parts.push(tens[Math.floor(n/10)]+(n%10?' '+small[n%10]:''));}else if(n)parts.push(small[n]);return parts.join(' ');}
    function words(n){if(!n)return small[0];var units=['',' Thousand',' Million',' Billion',' Trillion'],parts=[],index=0;while(n){var part=n%1000;if(part)parts.unshift(group(part)+units[index]);n=Math.floor(n/1000);index++;}return parts.join(' ');}
    var cents=Math.round(cropMarket.toLocal(amount)*100),whole=Math.floor(cents/100),fraction=cents%100,usd=cropMarket.currency==='USD';
    return words(whole)+' '+(usd?(whole===1?'Dollar':'Dollars'):'Naira')+(fraction?', '+words(fraction)+' '+(usd?(fraction===1?'Cent':'Cents'):'Kobo'):'')+' Only';
  }
  function printInvoiceMarkup(i){
    var profile = window.cropBusinessProfile.get();
    var issuer = i.issuer || {};
    var name = profile.name || issuer.name || invoiceView.querySelector('.dash-sidebar-head .name').textContent.trim();
    var logo = /^data:image\/(png|jpeg);base64,[a-z0-9+/=]+$/i.test(profile.logo) ? profile.logo : '';
    var contact = [profile.address || issuer.address, profile.phone || issuer.phone].filter(Boolean);
    var bank = i.bank || {};
    var terms = i.notes || 'Payment is due on ' + date(i.dueDate) + '. Please quote the invoice number with your payment.';
    var header = '<header class="cpi-business"><div class="cpi-seller">'
      + (logo ? '<img class="cpi-logo" src="' + esc(logo) + '" alt="' + esc(name) + ' logo">' : '')
      + '<div><h1>' + esc(name) + '</h1>'
      + (contact.length ? '<p>' + contact.map(esc).join('<br>') + '</p>' : '')
      + '</div></div><div class="cpi-title">Invoice</div></header>';
    var sum=[['Subtotal',i.subtotal],['VAT (7.5%)',i.vat],['Invoice Total',i.total],['Amount Paid',paidAmount(i)],['Balance Due',balance(i)]];
    return '<article class="cpi-sheet '+(i.items.length>14?'cpi-compact':'')+'">'+header+'<section class="cpi-parties"><div class="cpi-bill"><h2>Bill To</h2><strong>'+esc(i.customer.name)+'</strong><p>'+[i.customer.contactName,i.customer.address,i.customer.phone,i.customer.email].filter(Boolean).map(esc).join('<br>')+'</p></div><dl class="cpi-meta"><div><dt>Invoice No.</dt><dd>'+esc(i.number)+'</dd></div><div><dt>Invoice Date</dt><dd>'+date(i.date)+'</dd></div><div><dt>Payment Due</dt><dd>'+date(i.dueDate)+'</dd></div><div><dt>Currency</dt><dd>'+esc(cropMarket.currency)+'</dd></div><div><dt>Payment Status</dt><dd>'+esc(status(i))+'</dd></div></dl></section><table class="cpi-items"><colgroup><col style="width:5%"><col style="width:8%"><col style="width:43%"><col style="width:21%"><col style="width:23%"></colgroup><thead><tr><th scope="col">#</th><th scope="col">Qty</th><th scope="col">Description</th><th scope="col">Unit Price</th><th scope="col">Amount</th></tr></thead><tbody>'+i.items.map(function(item,index){return '<tr><td>'+(index+1)+'</td><td>'+esc(item.quantity)+'</td><td>'+esc(item.description)+'</td><td>'+money(item.unitPrice)+'</td><td>'+money(item.total)+'</td></tr>';}).join('')+'</tbody><tfoot>'+sum.map(function(row,index){return '<tr class="'+(index===2?'cpi-total':index===4?'cpi-balance':'')+'">'+(index===0?'<td colspan="3" rowspan="5" class="cpi-in-words"><span>Invoice amount in words</span><strong>'+esc(invoiceAmountWords(i.total))+'</strong></td>':'')+'<th scope="row">'+row[0]+'</th><td>'+money(row[1])+'</td></tr>';}).join('')+'</tfoot></table><section class="cpi-bottom"><div><h2>Payment Details</h2>'+(bank.name||bank.accountName||bank.accountNumber?'<p>'+[['Bank',bank.name],['Account Name',bank.accountName],['Account No.',bank.accountNumber]].filter(function(row){return row[1];}).map(function(row){return '<span>'+row[0]+':</span> <strong>'+esc(row[1])+'</strong>';}).join('<br>')+'</p>':'<p>Contact '+esc(name)+' for payment instructions.</p>')+'<p><span>Payment Reference:</span> <strong>'+esc(i.number)+'</strong></p></div><div><h2>Payment Terms &amp; Notes</h2><p class="cpi-notes">'+esc(terms)+'</p></div></section><footer class="cpi-footer"><div class="cpi-signatures"><div><span></span>Authorised By</div><div><span></span>Customer Acknowledgement</div></div><p>Thank you for your business.</p><small>'+esc(i.number)+' · Generated with C.R.O.P</small></footer></article>';
  }

  function receiptFileError(file){
    if(file.size===0)return 'The receipt file is empty. Choose a PDF, JPG or PNG file.';
    if(file.size>5*1024*1024)return 'Receipt exceeds 5MB. Choose a smaller file.';
    if(!/\.(pdf|jpe?g|png)$/i.test(file.name)|| (file.type && !['application/pdf','image/jpeg','image/png'].includes(file.type)))return 'Only PDF, JPG and PNG receipts are supported.';
    return '';
  }
  function readReceipt(file){
    return new Promise(function(resolve,reject){
      var error=receiptFileError(file);if(error){reject(new Error(error));return;}
      var reader=new FileReader();reader.onerror=function(){reject(new Error('The receipt could not be read. Please choose the file again.'));};
      reader.onload=function(){
        var data=String(reader.result),encoded=data.slice(data.indexOf(',')+1),head=atob(encoded.slice(0,16)),ext=file.name.split('.').pop().toLowerCase();
        var pdf=head.slice(0,5)==='%PDF-',png=head.slice(0,8)==='\x89PNG\r\n\x1a\n',jpg=head.charCodeAt(0)===255&&head.charCodeAt(1)===216&&head.charCodeAt(2)===255;
        if(!((ext==='pdf'&&pdf)||(ext==='png'&&png)||(['jpg','jpeg'].includes(ext)&&jpg))){reject(new Error('The receipt content does not match a PDF, JPG or PNG file.'));return;}
        var type=pdf?'application/pdf':png?'image/png':'image/jpeg';
        resolve({name:file.name,type:type,size:file.size,data:'data:'+type+';base64,'+encoded});
      };reader.readAsDataURL(file);
    });
  }
  window.ciDownloadReceipt=function(invoiceId,index){
    var invoice=state.invoices.find(function(i){return i.id===invoiceId;}),payment=invoice&&payments(invoice)[Number(index)],receipt=payment&&payment.receipt;
    if(!receipt||!/^data:(application\/pdf|image\/jpeg|image\/png);base64,[A-Za-z0-9+/=]+$/.test(receipt.data)){alert('This payment has no downloadable receipt.');return;}
    try {
      var raw=atob(receipt.data.split(',')[1]),bytes=Uint8Array.from(raw,function(c){return c.charCodeAt(0);});
      var type=receipt.data.slice(5,receipt.data.indexOf(';')),url=URL.createObjectURL(new Blob([bytes],{type:type})),link=document.createElement('a');
      link.href=url;link.download=receipt.name;document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000);
    } catch(error){alert('The saved receipt could not be downloaded.');}
  };
  function paymentHistory(i) {
    var entries=payments(i);
    if(!entries.length)return '';
    return '<h3>Payment History</h3><div class="ci-table-wrap"><table class="gra-table grav-table"><thead><tr><th>Payment Date</th><th>Amount</th><th>Method</th><th>Reference / Notes</th><th>Recorded By</th><th>Receipt</th></tr></thead><tbody>'+entries.map(function(p,index){return '<tr><td>'+date(p.date)+'</td><td>'+money(p.amount)+'</td><td>'+esc(p.method)+'</td><td>'+esc(p.reference||'—')+(p.notes?'<small class="ci-notes">'+esc(p.notes)+'</small>':'')+'</td><td>'+esc(p.recordedBy)+'<small>'+esc(new Date(p.recordedAt).toLocaleString('en-NG'))+'</small></td><td>'+(p.receipt?'<button type="button" class="ci-link ci-receipt-action" data-id="'+esc(i.id)+'" data-index="'+index+'" onclick="ciDownloadReceipt(this.dataset.id,this.dataset.index)">Download Receipt</button><small>'+esc(p.receipt.name)+'</small>':'—')+'</td></tr>';}).join('')+'</tbody></table></div>';
  }
  function detailRow(label,value){return '<div class="grav-row"><span>'+label+'</span><span class="v">'+value+'</span></div>';}
  function invoiceDetail(i){
    var initials=i.customer.name.split(/\s+/).slice(0,2).map(function(n){return n[0]||'';}).join('').toUpperCase();
    var progress=Math.min(100,Math.round(paidAmount(i)/i.total*100));
    var entries=payments(i);
    return '<div class="gra-hero"><div><div class="gra-title-row"><h1>'+esc(i.number)+'</h1>'+badge(i)+'</div><p class="gra-subtitle">'+esc(i.customer.name)+' · Issued '+date(i.date)+' · Due '+date(i.dueDate)+'</p></div><div class="ci-detail-actions"><button type="button" class="grav-btn-outline" onclick="ciOpenRegister()">Back</button><button type="button" class="grav-btn-outline" data-id="'+esc(i.id)+'" onclick="ciPrintInvoice(this.dataset.id)">Print / Save PDF</button>'+(balance(i)>0&&canRecordPayment()?'<button type="button" class="grav-btn-primary" onclick="ciOpenPaymentModal()">'+(paidAmount(i)>0?'Record Payment':'Mark as Paid')+'</button>':'')+'</div></div><div class="grav-grid ci-document"><div class="ci-detail-main"><div class="grav-card"><div class="ci-heading"><div><div class="ci-eyebrow">Invoice</div><h2>'+esc(i.number)+'</h2></div><div class="grav-supplier-avatar">'+esc(initials)+'</div></div><div class="grav-field-grid"><div>'+detailRow('Issue Date',date(i.date))+detailRow('Due Date',date(i.dueDate))+detailRow('Order Type','Credit Order')+'</div><div><strong>'+esc(i.customer.name)+'</strong><div class="ci-contact-details">'+[i.customer.contactName,i.customer.phone,i.customer.email,i.customer.address].filter(Boolean).map(esc).join('<br>')+'</div></div></div></div><div class="grav-card"><h3>Invoice Items</h3><div class="ci-table-wrap"><table class="gra-table grav-table"><thead><tr><th>#</th><th>Description</th><th class="right">Qty</th><th class="right">Unit Price</th><th class="right">Total</th></tr></thead><tbody>'+i.items.map(function(it,index){return '<tr><td>'+(index+1)+'</td><td>'+esc(it.description)+'</td><td class="right">'+it.quantity+'</td><td class="right">'+money(it.unitPrice)+'</td><td class="right">'+money(it.total)+'</td></tr>';}).join('')+'</tbody></table></div><div class="ri-totals" style="margin-top:20px">'+[['Subtotal',i.subtotal],['VAT (7.5%)',i.vat],['Invoice Total',i.total],['Amount Paid',paidAmount(i)],['Balance Due',balance(i)]].map(function(row,index){return '<div class="ri-totals-row '+(index===2?'total':'')+'"><span class="lbl">'+row[0]+'</span><span class="val">'+money(row[1])+'</span></div>';}).join('')+'</div></div><div class="grav-card">'+(entries.length?paymentHistory(i):'<h3>Payment History</h3><div class="inv-empty-txt">No payments recorded for this invoice yet.</div>')+'</div><div class="grav-card"><h3>Credit Terms &amp; Notes</h3>'+(i.notes?'<div class="grav-notes-box"><p class="ci-notes">'+esc(i.notes)+'</p></div>':'<div class="inv-empty-txt">No additional credit terms or notes.</div>')+'</div></div><div class="ci-detail-side"><div class="grav-card"><h3>Payment Summary</h3>'+detailRow('Invoice Total',money(i.total))+detailRow('Amount Paid',money(paidAmount(i)))+detailRow('Balance Due',money(balance(i)))+detailRow('Due Date',date(i.dueDate))+detailRow('Status',badge(i))+'<div class="inv-progress-track" role="progressbar" aria-label="Payment progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+progress+'"><div class="inv-progress-fill" style="width:'+progress+'%"></div></div><div class="inv-progress-caption">Payment Progress · '+money(paidAmount(i))+' of '+money(i.total)+' paid</div></div><div class="grav-card"><h3>Receiving Account</h3><div class="inv-sub">Account details included on this credit invoice</div>'+detailRow('Bank Name',esc(i.bank.name||'—'))+detailRow('Account Name',esc(i.bank.accountName||'—'))+detailRow('Account Number',esc(i.bank.accountNumber||'—'))+'<div class="inv-ref-lbl">Payment Reference</div><div class="inv-ref-box"><span>'+esc(i.number)+'</span></div></div><div class="grav-card"><h3>Activity</h3><div class="inv-activity"><div class="inv-activity-item"><div class="inv-activity-txt">Credit invoice generated</div><div class="inv-activity-meta">'+esc(new Date(i.createdAt).toLocaleString('en-NG'))+'</div></div>'+entries.map(function(p){return '<div class="inv-activity-item done"><div class="inv-activity-txt">Payment of '+money(p.amount)+' recorded</div><div class="inv-activity-meta">'+esc(p.recordedBy)+' · '+date(p.date)+'</div></div>';}).join('')+'</div></div></div></div>';
  }
  window.ciOpenInvoice=function(id){
    var i=state.invoices.find(function(i){return i.id===id;});
    if(!i)return;
    showView('credit-invoices');
    content.innerHTML=invoiceDetail(i);
    paymentOverlay.classList.remove('open');
    paymentOverlay.innerHTML=balance(i)===0?'':'<div class="recpay-modal"><div class="recpay-head"><div><h2 id="ci-payment-title">Record Payment</h2><p>'+esc(i.number)+' · '+esc(i.customer.name)+'</p></div><button type="button" class="recpay-close" aria-label="Close payment dialog" onclick="ciClosePaymentModal()">×</button></div><div class="recpay-body"><div class="recpay-sum-grid"><div class="recpay-sum-card total"><div class="recpay-sum-lbl">Invoice Total</div><div class="recpay-sum-val">'+money(i.total)+'</div></div><div class="recpay-sum-card balance"><div class="recpay-sum-lbl">Balance Due</div><div class="recpay-sum-val">'+money(balance(i))+'</div></div></div><form id="ci-payment-form"><div class="np-field"><label class="recpay-lbl" for="ci-payment-type">Payment Type *</label><select class="np-select" id="ci-payment-type" required><option value="full">Full payment (remaining balance)</option><option value="half" '+(balance(i)<0.02?'disabled':'')+'>Half payment (50% of remaining balance)</option><option value="partial">Partial payment (enter amount)</option></select></div>'+field('Amount received (₦)','ci-paid-amount','number',balance(i).toFixed(2),true)+'<p id="ci-payment-preview" class="ci-muted" role="status"></p><div class="recpay-row2">'+field('Payment date','ci-paid-date','date',today(),true)+'<div class="gis-field"><label for="ci-paid-method">Payment method *</label><select id="ci-paid-method" required><option value="">Select method</option><option>Bank Transfer</option><option>Cash</option><option>POS / Card</option><option>Other</option></select></div></div>'+field('Payment reference / receipt','ci-paid-reference','text','',false)+'<div class="np-field"><label class="recpay-lbl" for="ci-payment-proof">Upload Payment Proof</label><label class="bulkup-dropzone" for="ci-payment-proof"><svg viewBox="0 0 20 25" fill="none" stroke-width="1.3"><path d="M10 1v18M4 8l6-7 6 7"/><path d="M1 21h18v3H1z"/></svg><span class="txt">Attach transfer receipt, bank debit alert, or remittance advice</span><span class="hint">PDF, JPG, PNG · Max 5MB · Optional</span><input type="file" id="ci-payment-proof" accept=".pdf,.jpg,.jpeg,.png" class="bulkup-file-input" aria-describedby="ci-proof-status"></label><div id="ci-proof-status" class="ci-proof-status" role="status">No receipt attached.</div><button type="button" class="ci-link" id="ci-remove-proof" hidden>Remove attachment</button></div><div class="np-field"><label class="recpay-lbl" for="ci-payment-notes">Notes</label><textarea id="ci-payment-notes" class="np-textarea" placeholder="Any additional payment notes..."></textarea></div><p class="ci-check"><label><input id="ci-confirm-paid" type="checkbox" required> I confirm the amount entered has been received.</label></p><div class="acceptord-actions ci-payment-actions"><button type="button" class="acceptord-btn-cancel" onclick="ciClosePaymentModal()">Cancel</button><button type="submit" id="ci-record-payment" class="acceptord-btn-confirm">Record Full Payment</button></div></form></div></div>';
    if(balance(i)===0)return;
    if(!canRecordPayment()){document.getElementById('ci-payment-form').innerHTML='<p class="ci-muted">Only the business owner or an admin can record payment.</p>';return;}
    paymentOverlay.querySelectorAll('.gis-field').forEach(function(el){el.className='np-field';});
    paymentOverlay.querySelectorAll('label:not(.ci-check label):not(.bulkup-dropzone)').forEach(function(el){el.classList.add('recpay-lbl');});
    paymentOverlay.querySelectorAll('input:not([type="checkbox"]):not([type="file"])').forEach(function(el){el.classList.add('np-input');});
    paymentOverlay.querySelectorAll('select').forEach(function(el){el.classList.add('np-select');});
    var proofInput=document.getElementById('ci-payment-proof'),proofStatus=document.getElementById('ci-proof-status'),removeProof=document.getElementById('ci-remove-proof');
    proofInput.onchange=function(){
      var file=proofInput.files[0],error=file?receiptFileError(file):'';
      proofStatus.textContent=file?(error||file.name+' · '+(file.size/1024).toFixed(1)+' KB'):'No receipt attached.';
      proofStatus.classList.toggle('error',!!error);removeProof.hidden=!file;
    };
    removeProof.onclick=function(){proofInput.value='';proofInput.onchange();};
    var typeSelect=document.getElementById('ci-payment-type');
    typeSelect.hidden=true;
    var segments=document.createElement('div');segments.className='recpay-seg';
    ['full','half','partial'].forEach(function(kind,index){var button=document.createElement('button');button.type='button';button.className='recpay-seg-btn'+(kind==='full'?' active':'');button.textContent=['Full Payment','Half Payment','Partial Payment'][index];button.dataset.type=kind;button.disabled=kind==='half'&&balance(i)<0.02;button.setAttribute('aria-pressed',String(kind==='full'));button.onclick=function(){typeSelect.value=kind;typeSelect.onchange();};segments.appendChild(button);});
    typeSelect.insertAdjacentElement('afterend',segments);
    var amountInput=document.getElementById('ci-paid-amount'),typeInput=document.getElementById('ci-payment-type');
    amountInput.min='0.01';amountInput.max=cropMarket.input(balance(i));amountInput.step='0.01';
    function updatePaymentPreview(reset){
      var kind=typeInput.value;
      paymentOverlay.querySelectorAll('.recpay-seg-btn').forEach(function(button){button.classList.toggle('active',button.dataset.type===kind);button.setAttribute('aria-pressed',String(button.dataset.type===kind));});
      amountInput.readOnly=kind!=='partial';
      amountInput.classList.toggle('readonly',amountInput.readOnly);
      if(kind==='full')amountInput.value=cropMarket.input(balance(i));
      else if(kind==='half')amountInput.value=cropMarket.input(Math.floor(Math.round(balance(i)*100)/2)/100);
      else if(reset)amountInput.value='';
      var amount=kind==='full'?balance(i):kind==='half'?Math.floor(Math.round(balance(i)*100)/2)/100:cropMarket.parse(amountInput.value);
      document.getElementById('ci-payment-preview').textContent=Number.isFinite(amount)&&amount>0&&amount<=balance(i)?'Balance after this payment: '+money(round(balance(i)-amount)):'Enter an amount above zero, up to '+money(balance(i))+'.';
      document.getElementById('ci-record-payment').textContent=kind==='full'?'Record Full Payment':kind==='half'?'Record Half Payment':'Record Partial Payment';
      document.getElementById('ci-confirm-paid').checked=false;
    }
    typeInput.onchange=function(){updatePaymentPreview(true);};
    amountInput.oninput=function(){updatePaymentPreview(false);};
    updatePaymentPreview(false);
    document.getElementById('ci-paid-date').min=i.date;
    document.getElementById('ci-paid-date').max=today();
    var paymentSaving=false;
    document.getElementById('ci-payment-form').onsubmit=async function(event){
      event.preventDefault();
      if(paymentSaving)return;
      if(!canRecordPayment()){alert('Only the business owner or an admin can record payment.');return;}
      var current=state.invoices.find(function(x){return x.id===id;});
      if(!current||balance(current)===0)return;
      var paidDate=val('ci-paid-date'),method=val('ci-paid-method'),kind=typeInput.value,amount=kind==='full'?balance(current):kind==='half'?Math.floor(Math.round(balance(current)*100)/2)/100:cropMarket.parse(amountInput.value),remaining=balance(current);
      if(!validDate(paidDate)||paidDate<current.date||paidDate>today()||!method||!document.getElementById('ci-confirm-paid').checked){alert('Confirm receipt and enter a valid payment date and method.');return;}
      var amountInKobo=amount*100;
      if((kind==='partial'&&!cropMarket.validInput(amountInput.value))||!['full','half','partial'].includes(kind)||!Number.isFinite(amount)||amount<0.01||amount>remaining||Math.abs(amountInKobo-Math.round(amountInKobo))>0.000001){alert('Enter an amount above zero, no more than the outstanding balance, with at most two decimal places.');return;}
      amount=round(amount);
      if((kind==='full'&&amount!==remaining)||(kind==='half'&&amount!==Math.floor(Math.round(remaining*100)/2)/100)){alert('The amount does not match the selected payment type. Please select the payment type again.');return;}
      var file=proofInput.files[0],reference=val('ci-paid-reference'),notes=val('ci-payment-notes');
      var actor=invoiceView.querySelector('.dash-user-name');
      var recordedBy=actor?actor.textContent.trim():'Admin';
      var submit=document.getElementById('ci-record-payment'),originalLabel=submit.textContent;
      paymentSaving=true;submit.disabled=true;submit.textContent='Saving Payment…';
      try {
        var receipt=file?await readReceipt(file):null;
        if(!submit.isConnected||state.invoices.find(function(x){return x.id===id;})!==current)throw new Error('The invoice changed while reading the receipt. Reopen it before recording payment.');
        if(!canRecordPayment())throw new Error('Only the business owner or an admin can record payment.');
        var payment={id:uid('PAY'),type:kind,date:paidDate,method:method,reference:reference,amount:amount,notes:notes,receipt:receipt,recordedAt:new Date().toISOString(),recordedBy:recordedBy};
        var updated=Object.assign({},current,{payments:payments(current).concat([payment])});
        delete updated.payment;
        if(commit({customers:state.customers,invoices:state.invoices.map(function(x){return x.id===id?updated:x;})})){if(selectedInvoice&&selectedInvoice.id===id)selectedInvoice=updated;ciOpenInvoice(id);}
      } catch(error) {
        proofStatus.textContent=error.message||'The receipt could not be read. Please choose the file again.';
        proofStatus.classList.add('error');
      } finally {paymentSaving=false;submit.disabled=false;submit.textContent=originalLabel;}
    };
  };
  var printingInvoice = false;
  window.ciPrintInvoice=async function(id){
    var i=state.invoices.find(function(i){return i.id===id;});if(!i||printingInvoice)return;
    printingInvoice = true;
    var print=document.getElementById('ci-print');if(!print){print=document.createElement('div');print.id='ci-print';document.body.appendChild(print);}
    print.style.cssText='';print.innerHTML=printInvoiceMarkup(i);print.classList.add('ci-print-measuring');
    var sheet=print.querySelector('.cpi-sheet');
    var logo=sheet.querySelector('.cpi-logo');
    if (logo) {
      try { await logo.decode(); }
      catch (_) { logo.remove(); }
    }
    // Measure the dedicated print layout at its physical A4 width. Scale the entire
    // sheet together, preserving all invoice lines, rather than clipping content.
    var height=sheet.getBoundingClientRect().height||sheet.scrollHeight;
    var available=267*96/25.4,scale=height>available?Math.floor(available/height*1000)/1000:1;
    print.style.height=Math.ceil(height*scale)+'px';
    sheet.style.transform='scale('+scale+')';sheet.style.transformOrigin='top left';
    sheet.style.position='absolute';sheet.style.top='0';sheet.style.left=((186*96/25.4)*(1-scale)/2)+'px';
    print.classList.remove('ci-print-measuring');
    var title=document.title;document.title=i.number+' - '+i.customer.name;
    document.body.classList.add('ci-printing');
    try{window.print();}finally{document.body.classList.remove('ci-printing');document.title=title;printingInvoice=false;}
  };
  window.gisAction=function(type){var i=selectedInvoice||ciGenerate();if(!i)return;if(type==='pdf'||type==='print'){ciPrintInvoice(i.id);return;}if(type==='whatsapp'){var message='Invoice '+i.number+' — Hawkeye Foods\nBill to: '+i.customer.name+'\nIssued: '+date(i.date)+'\nPayment due: '+date(i.dueDate)+'\n\n'+i.items.map(function(x){return x.description+' × '+x.quantity+' — '+money(x.total);}).join('\n')+'\n\nSubtotal: '+money(i.subtotal)+'\nVAT (7.5%): '+money(i.vat)+'\nTotal: '+money(i.total)+'\nAmount paid: '+money(paidAmount(i))+'\nBalance due: '+money(balance(i))+'\n\n'+[i.bank.name,i.bank.accountName,i.bank.accountNumber,i.notes].filter(Boolean).join('\n');window.open('https://wa.me/?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');notify('Continue in WhatsApp to choose the recipient and send the invoice details.');return;}if(type==='email'){if(!i.customer.email){notify('No email address is saved for this customer. Print or save the invoice as PDF to share.');return;}var body='Dear '+i.customer.name+',\n\nInvoice '+i.number+'\nInvoice date: '+date(i.date)+'\nPayment due: '+date(i.dueDate)+'\n\n'+i.items.map(function(x){return x.description+' × '+x.quantity+' — '+money(x.total);}).join('\n')+'\n\nSubtotal: '+money(i.subtotal)+'\nVAT: '+money(i.vat)+'\nTotal: '+money(i.total)+'\n\n'+[i.bank.name,i.bank.accountName,i.bank.accountNumber,i.notes].filter(Boolean).join('\n');window.location.href='mailto:'+encodeURIComponent(i.customer.email)+'?subject='+encodeURIComponent('Invoice '+i.number)+'&body='+encodeURIComponent(body);notify('Email draft opened in your mail app. Attach a saved PDF if needed.');}};
  document.addEventListener('keydown',function(event){
    if(!paymentOverlay.classList.contains('open'))return;
    if(event.key==='Escape'){ciClosePaymentModal();return;}
    if(event.key!=='Tab')return;
    var controls=Array.from(paymentOverlay.querySelectorAll('button,input,select,textarea')).filter(function(el){return !el.disabled&&!el.hidden;});
    var first=controls[0],last=controls[controls.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  });
  document.addEventListener('keydown',function(event){if(!overlay.classList.contains('open'))return;if(event.key==='Escape')closeAddCustomerModal();if(event.key==='Tab'){var list=Array.from(modal.querySelectorAll('button,input,select,textarea')).filter(function(el){return !el.disabled;});var first=list[0],last=list[list.length-1];if(event.shiftKey&&document.activeElement===first){last.focus();event.preventDefault();}else if(!event.shiftKey&&document.activeElement===last){first.focus();event.preventDefault();}}});
  // Credit orders are projections of saved invoices, so payment changes cannot
  // leave an independent order copy out of date or create duplicate orders.
  var ordersView=document.getElementById('view-orders');
  var ordersBody=ordersView.querySelector('.ord-table tbody');
  var orderSearch=ordersView.querySelector('.ord-table-search input');
  var entityFilter=document.getElementById('ord-entity-filter');
  var marketplaceFilter=document.querySelector('#ord-marketplace-filter-wrap select');
  var orderTab='All Orders';
  var existingOrders=Array.from(ordersBody.rows);
  var orderBadgeBases=Array.from(document.querySelectorAll('[data-badge="orders"]')).map(function(el){return {el:el,count:Number(el.textContent)||0};});
  existingOrders.forEach(function(row){row.dataset.entity=row.querySelector('.ord-entity').textContent.trim();row.dataset.status=row.querySelector('.ord-status').textContent.trim();});
  ['Store','User'].forEach(function(entity){var option=document.createElement('option');option.textContent=entity;entityFilter.appendChild(option);});
  var creditTab=document.createElement('button');creditTab.type='button';creditTab.textContent='Credit Orders';ordersView.querySelector('.ord-tabs').appendChild(creditTab);
  ordersView.querySelectorAll('.ord-tabs button').forEach(function(button){button.type='button';button.onclick=function(){orderTab=button.textContent.trim();ordersView.querySelectorAll('.ord-tabs button').forEach(function(b){b.classList.toggle('active',b===button);});filterCreditOrders();};});
  orderSearch.addEventListener('input',filterCreditOrders);
  entityFilter.addEventListener('change',filterCreditOrders);
  marketplaceFilter.addEventListener('change',filterCreditOrders);
  function creditOrderNumber(i){return '#CR-'+i.number.replace(/^INV-/, '');}
  function syncCreditOrders(){
    if(!ordersBody)return;
    ordersBody.querySelectorAll('[data-credit-invoice]').forEach(function(row){row.remove();});
    var fragment=document.createDocumentFragment();
    state.invoices.slice().reverse().forEach(function(i){
      var row=document.createElement('tr'),entity=i.customer.type==='store'?'Store':'User';
      row.dataset.creditInvoice=i.id;row.dataset.entity=entity;row.dataset.status='Completed';
      var initials=i.customer.name.split(/\s+/).slice(0,2).map(function(n){return n[0]||'';}).join('').toUpperCase();
      row.innerHTML='<td class="ord-id"><button type="button" class="ci-link" data-id="'+esc(i.id)+'" onclick="ciOpenCreditOrder(this.dataset.id)">'+esc(creditOrderNumber(i))+'</button><small class="ci-order-meta">Invoice '+esc(i.number)+'</small></td><td><div class="ord-customer"><div class="ord-avatar">'+esc(initials)+'</div><div><span class="ord-customer-name">'+esc(i.customer.name)+'</span><small class="ci-order-meta">'+esc(i.customer.email||i.customer.phone||'')+'</small></div></div></td><td><span class="ord-entity virtual">'+entity+'</span><small class="ci-order-meta">Credit Order</small></td><td><div class="ord-date">'+date(i.date)+'</div><div class="ord-time">Due '+date(i.dueDate)+'</div></td><td class="ord-total">'+money(i.total)+'<small class="ci-order-meta">Balance: '+money(balance(i))+'</small></td><td><span class="ord-status completed">Completed</span><div class="ci-order-payment">'+badge(i)+'</div></td><td><div class="ord-delivery"><svg viewBox="0 0 16 16" fill="none" stroke-width="1.3"><path d="M1 4.5 8 1l7 3.5-7 3.5-7-3.5Z"/><path d="M1 4.5v7L8 15l7-3.5v-7"/></svg>Pickup</div></td><td><button type="button" class="ord-action-btn" aria-label="View order '+esc(creditOrderNumber(i))+'" data-id="'+esc(i.id)+'" onclick="ciOpenCreditOrder(this.dataset.id)"><svg viewBox="0 0 16 16" fill="none" stroke-width="1.3"><path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5Z"/><circle cx="8" cy="8" r="2"/></svg></button></td>';
      fragment.appendChild(row);
    });
    ordersBody.prepend(fragment);
    orderBadgeBases.forEach(function(item){item.el.textContent=item.count+state.invoices.length;});
    filterCreditOrders();
  }
  function filterCreditOrders(){
    var q=orderSearch.value.trim().toLowerCase(),entity=entityFilter.value,marketplace=marketplaceFilter.value,visible=0;
    ordersBody.querySelectorAll('.ci-orders-empty').forEach(function(row){row.remove();});
    Array.from(ordersBody.rows).forEach(function(row){
      var status=row.dataset.status,tab=orderTab==='All Orders'||(orderTab==='Credit Orders'?!!row.dataset.creditInvoice:orderTab==='Delivered / Completed'?['Delivered','Completed'].includes(status):status===orderTab);
      var match=tab&&(entity==='All Entities'||row.dataset.entity===entity)&&(entity!=='Marketplace'||marketplace==='All Marketplaces'||row.cells[1].textContent.includes(marketplace))&&(!q||row.textContent.toLowerCase().includes(q));
      row.hidden=!match;if(match)visible++;
    });
    if(!visible){var empty=document.createElement('tr');empty.className='ci-orders-empty';empty.innerHTML='<td colspan="8" class="ci-empty">No orders match these filters.</td>';ordersBody.appendChild(empty);}
    ordersView.querySelector('.ord-pagination-info').textContent='Showing '+visible+' of '+(existingOrders.length+state.invoices.length)+' loaded orders';
  }
  var creditOrderView=document.createElement('div');creditOrderView.id='view-credit-order-detail';creditOrderView.className='view';
  var orderShell=document.createElement('div');orderShell.className='dash-shell';orderShell.appendChild(ordersView.querySelector('.dash-sidebar').cloneNode(true));
  var orderMain=document.createElement('div');orderMain.className='dash-main';orderMain.appendChild(ordersView.querySelector('.dash-topbar').cloneNode(true));
  var orderContent=document.createElement('div');orderContent.className='ci-order-content';orderMain.appendChild(orderContent);orderShell.appendChild(orderMain);creditOrderView.appendChild(orderShell);document.body.appendChild(creditOrderView);
  creditOrderView.querySelectorAll('[data-badge="orders"]').forEach(function(el){orderBadgeBases.push({el:el,count:Number(el.textContent)||0});});
  window.ciOpenCreditOrder=function(id){
    var i=state.invoices.find(function(i){return i.id===id;});if(!i)return;
    var entity=i.customer.type==='store'?'Store':'User';
    orderContent.innerHTML='<div class="od-hero"><h1>Order Details <span>'+esc(creditOrderNumber(i))+'</span></h1><div class="od-hero-actions"><button type="button" class="od-btn-outline" onclick="showView(\'orders\')">Back</button><button type="button" class="od-btn-outline" data-id="'+esc(i.id)+'" onclick="ciPrintInvoice(this.dataset.id)">Print Invoice</button><button type="button" class="od-btn-primary" data-id="'+esc(i.id)+'" onclick="ciOpenInvoice(this.dataset.id)">View Credit Invoice / Record Payment</button></div></div><div class="od-grid"><div class="od-left"><div class="od-summary-card"><div class="od-summary-cols"><div><div class="od-summary-lbl">Order Status</div><span class="ord-status completed">Completed</span><p class="ci-muted">Credit Order · '+esc(i.number)+'</p></div><div><div class="od-summary-lbl">Order Date</div><p class="od-date-val">'+date(i.date)+'</p><p class="od-date-time">Payment due '+date(i.dueDate)+'</p></div><div><div class="od-summary-lbl">Total Amount</div><p class="od-total-val">'+money(i.total)+'</p></div></div></div><div class="od-items-card"><div class="od-items-head"><h3>Order Items</h3><span class="od-items-count">'+i.items.length+' line items</span></div><div class="ci-table-wrap"><table class="od-table"><thead><tr><th>Product</th><th>Price</th><th class="center">Qty</th><th class="right">Subtotal</th></tr></thead><tbody>'+i.items.map(function(item){return '<tr><td><div class="od-prod-name">'+esc(item.description)+'</div></td><td class="od-price">'+money(item.unitPrice)+'</td><td class="od-qty">'+item.quantity+'</td><td class="od-subtotal">'+money(item.total)+'</td></tr>';}).join('')+'</tbody></table></div>'+[['Subtotal',i.subtotal],['VAT (7.5%)',i.vat],['Grand Total',i.total],['Amount Paid',paidAmount(i)],['Balance Due',balance(i)]].map(function(row,index){return '<div class="od-foot-row '+(index===2?'total':'')+'"><span class="od-foot-lbl">'+row[0]+'</span><span class="od-foot-val">'+money(row[1])+'</span></div>';}).join('')+'</div><div class="od-side-card"><h3>Credit Terms &amp; Notes</h3><p class="ci-notes ci-muted">'+esc(i.notes||'No additional notes.')+'</p></div></div><div class="od-right"><div class="od-side-card"><div class="od-cust-head"><div><div class="od-cust-name">'+esc(i.customer.name)+'</div><span class="od-cust-badge">'+entity+' Profile</span></div></div><div class="od-cust-details">'+[['Contact Person',i.customer.contactName],['Email',i.customer.email],['Phone',i.customer.phone],['Customer Address',i.customer.address]].map(function(row){return '<div class="ci-order-contact"><span>'+row[0]+'</span><strong>'+esc(row[1]||'—')+'</strong></div>';}).join('')+'</div></div><div class="od-side-card"><h3>Payment Details</h3>'+detailRow('Method','Credit')+detailRow('Invoice',esc(i.number))+detailRow('Due Date',date(i.dueDate))+detailRow('Status',badge(i))+detailRow('Amount Paid',money(paidAmount(i)))+detailRow('Balance Due',money(balance(i)))+'</div><div class="od-side-card"><h3>Fulfilment Details</h3><div class="od-ship-title">Pickup</div><p class="ci-muted">Collect this credit order in store.</p></div></div></div>';
    showView('credit-order-detail');
    creditOrderView.querySelectorAll('.subitem').forEach(function(button){button.classList.toggle('active',button.getAttribute('onclick')==="showView('orders')");});
  };
  // Refresh on every visit as well as every successful invoice/payment save.
  var previousShowView=window.showView;
  window.showView=function(name){if(name==='orders')syncCreditOrders();return previousShowView.apply(this,arguments);};
  syncCreditOrders();

  if(storageError)notify(storageError);
})();
