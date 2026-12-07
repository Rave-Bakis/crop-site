(function () {
  'use strict';
  var base=document.getElementById('view-dashboard');if(!base)return;
  var key='crop-batch-promotions-v1',stockKey='crop-marketing-sample-stock-v1',raw=null,error='',rules=[],selected={},editing=null,previewRule=null,batchProduct=null;
  var esc=function(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
  var money=function(v){return window.cropMarket.format(v);},round=function(v){return Math.round((v+Number.EPSILON)*100)/100;};
  function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function offset(days){var d=new Date();d.setDate(d.getDate()+days);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function clone(v){return JSON.parse(JSON.stringify(v));}
  // Fictional stock for exercising batch-specific Pricing rules. Prices are stored in NGN.
  var products=[
    {id:'milk',name:'Fresh Milk 1L',sku:'MIL-001',variant:'1 litre',category:'Dairy',price:2400},
    {id:'yogurt',name:'Greek Yogurt',sku:'YOG-500',variant:'500g',category:'Dairy',price:3600},
    {id:'bread',name:'Sliced Bread',sku:'BRD-001',variant:'Standard loaf',category:'Bakery',price:1800},
    {id:'rice',name:'Jasmine Rice',sku:'RIC-5KG',variant:'5kg bag',category:'Groceries',price:15000},
    {id:'butter',name:'Salted Butter',sku:'BUT-250',variant:'250g',category:'Dairy',price:4200},
    {id:'cheese',name:'Cheddar Cheese',sku:'CHE-200',variant:'200g',category:'Dairy',price:5800},
    {id:'juice',name:'Orange Juice',sku:'JUI-1L',variant:'1 litre',category:'Groceries',price:3200},
    {id:'pasta',name:'Spaghetti Pasta',sku:'PAS-500',variant:'500g',category:'Groceries',price:1600},
    {id:'oil',name:'Vegetable Oil',sku:'OIL-2L',variant:'2 litres',category:'Groceries',price:7800},
    {id:'beans',name:'Honey Beans',sku:'BEA-1KG',variant:'1kg bag',category:'Groceries',price:3400},
    {id:'sugar',name:'Granulated Sugar',sku:'SUG-1KG',variant:'1kg bag',category:'Groceries',price:2100},
    {id:'flour',name:'All Purpose Flour',sku:'FLO-1KG',variant:'1kg bag',category:'Groceries',price:2300},
    {id:'cereal',name:'Corn Flakes',sku:'CER-500',variant:'500g box',category:'Groceries',price:4500},
    {id:'biscuits',name:'Oat Biscuits',sku:'BIS-300',variant:'300g pack',category:'Bakery',price:1900},
    {id:'eggs',name:'Farm Fresh Eggs',sku:'EGG-12',variant:'12 pack',category:'Groceries',price:3800},
    {id:'apples',name:'Red Apples',sku:'APP-6',variant:'6 pack',category:'Groceries',price:3000}
  ];
  function sampleBatches(){
    // Existing IDs stay stable so previously saved offers retain their batch selections.
    var seed=[
      ['MIL-241','milk',0,48,7],['MIL-262','milk',0,120,60],['MIL-270','milk',1,75,90],
      ['YOG-118','yogurt',0,32,12],['YOG-119','yogurt',0,84,75],['YOG-100','yogurt',1,0,10],['YOG-130','yogurt',2,96,120],
      ['BRD-051','bread',0,25,3],['BRD-042','bread',0,18,-2],['BRD-062','bread',1,60,21],['BRD-073','bread',2,90,45],
      ['RIC-101','rice',0,24,20],['RIC-102','rice',1,80,180],['RIC-103','rice',2,65,300]
    ],branches=['Head Office – Lagos','Abuja Store','Lekki Store'];
    products.slice(4).forEach(function(p,i){var prefix=p.sku.split('-')[0];seed.push([prefix+'-201',p.id,0,18+i*3,4+(i*2)%25],[prefix+'-202',p.id,1,60+i*4,60+i*5],[prefix+'-203',p.id,2,90+i*5,120+i*7]);});
    seed.push(['BUT-190','butter',0,12,-5],['JUI-190','juice',1,20,-3],['CHE-190','cheese',0,0,14],['BIS-190','biscuits',2,0,18]);
    return seed.map(function(row){return {id:row[0],productId:row[1],branch:branches[row[2]],available:row[3],expiresAt:offset(row[4]),sample:true};});
  }
  var stock;
  try {
    var savedStock=localStorage.getItem(stockKey),seed=sampleBatches();
    stock=savedStock?JSON.parse(savedStock):[];
    if(!Array.isArray(stock))throw Error('Invalid saved stock batches');
    var known=new Set(stock.map(function(b){return b.id;})),missing=seed.filter(function(b){return !known.has(b.id);});
    // Upgrade existing browsers by adding only missing sample batches. Never replace saved stock.
    if(missing.length){stock=stock.concat(missing);localStorage.setItem(stockKey,JSON.stringify(stock));}
    raw=localStorage.getItem(key);rules=JSON.parse(raw||'[]');if(!Array.isArray(rules)||rules.some(function(r){return !r.id||!Array.isArray(r.targets);}))throw Error('Invalid saved promotions');
  }catch(e){error='Saved prototype data could not be loaded. Reload after restoring browser storage before saving.';rules=[];stock=Array.isArray(stock)?stock:[];}
  function product(id){return products.find(function(p){return p.id===id;});}
  function batches(id){return stock.filter(function(b){return b.productId===id;}).sort(function(a,b){return (a.expiresAt||'9999').localeCompare(b.expiresAt||'9999')||a.id.localeCompare(b.id);});}
  function sellable(b,date){return b.available>0&&(!b.expiresAt||b.expiresAt>=date);}
  function status(r,date){if(!r.active)return 'Paused';if(r.endsAt&&r.endsAt<date)return 'Ended';if(r.startsAt>date)return 'Scheduled';return 'Active';}
  function scopeText(t){return t.mode==='all'?'All batches':t.batchIds.join(', ');}
  function validation(r){
    if(!r.name.trim())return 'Enter a promotion name.';
    if(!['discount','promo'].includes(r.kind))return 'Choose a discount or promo code.';
    if(r.kind==='promo'&&!/^[A-Z0-9_-]{3,32}$/.test(r.code))return 'Enter a promo code with 3–32 letters, numbers, underscores or hyphens.';
    if(r.kind==='promo'&&rules.some(function(other){return other.id!==r.id&&other.kind==='promo'&&other.code.toUpperCase()===r.code;}))return 'This promo code is already in use.';
    if(!Number.isFinite(r.value)||r.value<=0||(r.type==='percentage'&&r.value>100))return 'Enter a discount above zero, up to 100 for a percentage.';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(r.startsAt)||!/^\d{4}-\d{2}-\d{2}$/.test(r.endsAt)||r.endsAt<r.startsAt)return 'Choose valid start and end dates. The end date cannot be before the start date.';
    if(!r.targets.length)return 'Select at least one product.';
    for(var t of r.targets){if(!product(t.productId))return 'A selected product is no longer available.';if(!['all','specific'].includes(t.mode))return 'Choose the batch scope for each product.';if(t.mode==='specific'&&(!t.batchIds.length||t.batchIds.some(function(id){var b=stock.find(function(b){return b.id===id&&b.productId===t.productId;});return !b||!sellable(b,today())||(b.expiresAt&&b.expiresAt<r.startsAt);})))return 'Choose at least one available, unexpired batch for each product with specific batch targeting. Check that it will still be valid on the start date.';}
    return '';
  }
  // One promotion is evaluated per preview; stacking and order-wide discounts are not implied.
  function evaluate(rule,lines,options){options=options||{};var date=options.date||today(),active=status(rule,date)==='Active',codeOK=rule.kind!=='promo'||String(options.code||'').trim().toUpperCase()===rule.code;
    var requested={};lines.forEach(function(l){var k=l.productId+'|'+l.batchId;requested[k]=(requested[k]||0)+Number(l.quantity);});
    var result=lines.map(function(line){var p=product(line.productId),b=stock.find(function(b){return b.productId===line.productId&&b.id===line.batchId;}),qty=Number(line.quantity),target=rule.targets.find(function(t){return t.productId===line.productId;});
      var reason='',eligible=false;if(!p||!b)reason='Choose a stock batch';else if(!Number.isSafeInteger(qty)||qty<1)reason='Enter a whole quantity above zero';else if(!sellable(b,date))reason=b.available<=0?'Out of stock':'Expired batch';else if(requested[line.productId+'|'+line.batchId]>b.available)reason='Quantity exceeds available stock';else if(!active)reason='Promotion '+status(rule,date).toLowerCase();else if(!codeOK)reason='Enter the matching promo code';else if(!target)reason='Product is not targeted';else if(target.mode==='specific'&&!target.batchIds.includes(b.id))reason='Batch is not targeted';else{eligible=true;reason='Discount applies';}
      var subtotal=p&&Number.isSafeInteger(qty)&&qty>0?round(p.price*qty):0,discount=eligible?round(Math.min(subtotal,rule.type==='percentage'?subtotal*rule.value/100:rule.value*qty)):0;
      return {productId:line.productId,batchId:line.batchId,quantity:qty,subtotal:subtotal,discount:discount,total:round(subtotal-discount),eligible:eligible,reason:reason};});
    return {lines:result,subtotal:round(result.reduce(function(s,l){return s+l.subtotal;},0)),discount:round(result.reduce(function(s,l){return s+l.discount;},0)),total:round(result.reduce(function(s,l){return s+l.total;},0))};
  }
  window.cropBatchPromotions={evaluate:evaluate,getRules:function(){return clone(rules);},getProducts:function(){return clone(products);},getBatches:function(){return clone(stock);}};

  window.cropBatchPromotions.validateTargets=function(targets,start){
    if(!targets.length)return 'Select at least one product.';
    for(var t of targets){if(!product(t.productId))return 'A selected product is unavailable.';if(t.mode==='specific'&&(!t.batchIds.length||t.batchIds.some(function(id){var b=stock.find(function(b){return b.id===id&&b.productId===t.productId;});return !b||!sellable(b,today())||(b.expiresAt&&start&&b.expiresAt<start);})))return 'Choose available, unexpired batches for each product with specific batch targeting.';}
    return '';
  };
  window.cropBatchPromotions.mount=function(container,initial,onChange){
    var selections=clone(initial||[]),dialog=document.createElement('dialog'),current=null;
    dialog.className='mb-dialog';dialog.setAttribute('aria-label','Select stock batches');document.body.appendChild(dialog);
    container.innerHTML='<label class="bt-search-label">Specific SKU Search<input type="search" class="bt-search" placeholder="Search by SKU or Product Name..."></label><div class="bt-products"></div><div class="bt-targets"></div>';
    function notify(){if(onChange)onChange(clone(selections));}
    function drawProducts(){var q=container.querySelector('.bt-search').value.toLowerCase();container.querySelector('.bt-products').hidden=!q.trim();container.querySelector('.bt-products').innerHTML=products.filter(function(p){return [p.name,p.sku,p.variant].join(' ').toLowerCase().includes(q);}).map(function(p){return '<label class="mb-product-option"><input type="checkbox" data-product="'+p.id+'" '+(selections.some(function(t){return t.productId===p.id;})?'checked':'')+'><span><strong>'+esc(p.name)+'</strong><small>'+esc(p.sku)+' · '+esc(p.variant)+'</small></span><span>'+money(p.price)+'</span></label>';}).join('')||'<p class="mb-hint">No products match your search.</p>';}
    function drawTargets(){container.querySelector('.bt-targets').innerHTML=selections.map(function(t){var p=product(t.productId);return '<article class="mb-target"><div class="mb-section"><div><h3>'+esc(p.name)+'</h3><p>'+esc(p.variant)+' · '+batches(p.id).length+' stock batches</p></div><button type="button" class="mb-button mb-secondary" data-remove="'+p.id+'">Remove</button></div><label>Stock batch applicability<select data-scope="'+p.id+'"><option value="all" '+(t.mode==='all'?'selected':'')+'>All batches</option><option value="specific" '+(t.mode==='specific'?'selected':'')+'>Specific batches</option></select></label>'+(t.mode==='specific'?'<div class="mb-selected-batches">'+(t.batchIds.length?t.batchIds.map(function(id){var b=stock.find(function(b){return b.id===id;});return '<span class="mb-chip">'+esc(id)+' · '+esc(b?.branch||'Unavailable')+' · expires '+esc(b?.expiresAt||'Not recorded')+'</span>';}).join(''):'<p class="mb-error">Choose at least one stock batch.</p>')+'</div><button type="button" class="mb-button mb-secondary" data-batches="'+p.id+'">'+(t.batchIds.length?'Change Batches':'Select Batches')+'</button>':'<p class="mb-hint">Applies to all current and future sellable batches of this product.</p>')+'</article>';}).join('');}
    function open(id){current=id;var selected=selections.find(function(t){return t.productId===id;});dialog.innerHTML='<header class="mb-dialog-head"><div><h2>'+esc(product(id).name)+' — Stock Batches</h2><p>Select the stock that should receive this offer.</p></div><button type="button" class="mb-button mb-secondary" data-close>Close</button></header><div class="mb-dialog-body"><div class="mb-section"><label>Search batches<input type="search" class="bt-batch-search" placeholder="Batch ID or branch"></label><label class="mb-check"><input type="checkbox" class="bt-soon">Expiring within 30 days</label></div><div class="mb-table-wrap"><table><thead><tr><th>Select</th><th>Batch / Branch</th><th>Expiry</th><th>Available</th><th>Status</th></tr></thead><tbody>'+batches(id).map(function(b){var valid=sellable(b,today()),soon=valid&&b.expiresAt&&b.expiresAt<=offset(30);return '<tr data-row="'+esc(b.id)+'" data-q="'+esc((b.id+' '+b.branch).toLowerCase())+'" data-soon="'+!!soon+'"><td><input type="checkbox" data-batch="'+esc(b.id)+'" aria-label="Select '+esc(b.id)+'" '+(selected.batchIds.includes(b.id)?'checked':'')+' '+(!valid?'disabled':'')+'></td><td><strong>'+esc(b.id)+'</strong><small>'+esc(b.branch)+'</small></td><td>'+esc(b.expiresAt||'Not recorded')+'</td><td>'+b.available+' units</td><td><span class="mb-badge '+(soon?'mb-warning':'')+'">'+(!valid?(b.available<=0?'Out of stock':'Expired'):soon?'Expiring soon':'Available')+'</span></td></tr>';}).join('')+'</tbody></table></div><p class="bt-empty mb-hint" hidden>No matching batches.</p><p class="mb-hint">Expired and depleted batches cannot be selected. Sorted by nearest expiry.</p></div><footer class="mb-dialog-foot"><span class="bt-count" role="status"></span><div class="mb-actions"><button type="button" class="mb-button mb-secondary" data-close>Cancel</button><button type="button" class="mb-button" data-use>Use Selected Batches</button></div></footer>';filter();dialog.showModal();}
    function filter(){var q=dialog.querySelector('.bt-batch-search').value.toLowerCase(),soon=dialog.querySelector('.bt-soon').checked,count=0;dialog.querySelectorAll('[data-row]').forEach(function(row){row.hidden=!row.dataset.q.includes(q)||(soon&&row.dataset.soon!=='true');if(!row.hidden)count++;});dialog.querySelector('.bt-empty').hidden=count>0;dialog.querySelector('.bt-count').textContent=dialog.querySelectorAll('[data-batch]:checked:not(:disabled)').length+' batches selected';}
    container.addEventListener('input',function(e){if(e.target.classList.contains('bt-search'))drawProducts();});
    container.addEventListener('change',function(e){var el=e.target;if(el.dataset.product){if(el.checked)selections.push({productId:el.dataset.product,mode:'all',batchIds:[]});else selections=selections.filter(function(t){return t.productId!==el.dataset.product;});drawTargets();notify();}if(el.dataset.scope){selections.find(function(t){return t.productId===el.dataset.scope;}).mode=el.value;drawTargets();notify();if(el.value==='specific')open(el.dataset.scope);}});
    container.addEventListener('click',function(e){var el=e.target.closest('button');if(!el)return;if(el.dataset.remove){selections=selections.filter(function(t){return t.productId!==el.dataset.remove;});drawProducts();drawTargets();notify();}if(el.dataset.batches)open(el.dataset.batches);});
    dialog.addEventListener('input',filter);dialog.addEventListener('change',filter);dialog.addEventListener('click',function(e){if(e.target.closest('[data-close]'))dialog.close();if(e.target.closest('[data-use]')){selections.find(function(t){return t.productId===current;}).batchIds=Array.from(dialog.querySelectorAll('[data-batch]:checked:not(:disabled)')).map(function(el){return el.dataset.batch;});drawTargets();notify();dialog.close();}});
    drawProducts();drawTargets();return {get:function(){return clone(selections);},destroy:function(){dialog.close();dialog.remove();}};
  };
}());
