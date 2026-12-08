(function () {
  'use strict';
  var form = document.getElementById('view-lpo-create');
  if (!form) return;
  var list = document.getElementById('lpoc-items-list');
  var explanation = 'This total is based on the previous cost price for each product, multiplied by the quantity ordered. Actual supplier prices may change. Tax, delivery and other expenses are not included.';
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function money(value) { return window.cropMarket.format(value); }
  function norm(value) { return String(value || '').trim().toLowerCase(); }
  function history() { return window.getProcurementCostHistory ? window.getProcurementCostHistory() : []; }
  function previous(name, unit) {
    var product = window.lpocProductCatalog.find(function(p){return p.name === name;});
    var today=new Date().toISOString().slice(0,10);
    var matches = history().filter(function(p){return p.po !== window.lpocPendingRef && typeof p.date==='string' && p.date<=today && Number.isFinite(p.cost) && p.cost >= 0 && norm(p.product) === norm(name) && (!unit || norm(p.unit) === norm(unit)) && (!product || !product.sku || !p.sku || p.sku === product.sku);});
    // Different pack sizes cannot safely share a unit cost.
    if (new Set(matches.map(function(p){return norm(p.unit);})).size > 1) return null;
    var rank = function(p){return String(p.id).startsWith('gra:') ? 3 : String(p.id).startsWith('invoice:') ? 2 : 1;};
    matches.sort(function(a,b){return b.date.localeCompare(a.date) || (b.recordedAt||'').localeCompare(a.recordedAt||'') || rank(b)-rank(a) || b.id.localeCompare(a.id);});
    return matches[0] || null;
  }
  function setSnapshot(row, item) {
    var name = row.querySelector('.lpoc-product-select').dataset.product;
    var saved = item && Object.prototype.hasOwnProperty.call(item,'previousUnitCost');
    var point = saved ? {cost:item.previousUnitCost,date:item.previousCostDate,document:item.previousCostSource,unit:item.unit,sku:item.sku} : previous(name, item && item.unit);
    row._previousCost = {name:name,cost:point && point.cost != null ? Number(point.cost) : null,date:point && point.date || '',source:point && point.document || '',unit:point && point.unit || item && item.unit || 'units',sku:point && point.sku || item && item.sku || ''};
  }
  window.getLpoItemCostSnapshot = function(row) {
    var name=row.querySelector('.lpoc-product-select').dataset.product;
    if(!row._previousCost || row._previousCost.name !== name) setSnapshot(row);
    var point=row._previousCost;
    return {previousUnitCost:point.cost,previousCostDate:point.date,previousCostSource:point.source,unit:point.unit,sku:point.sku};
  };
  function total(items) {
    var sum=0,missing=0;
    items.forEach(function(item){if(item.previousUnitCost == null)missing++;else sum+=item.previousUnitCost*item.qtyPurchased;});
    return {value:Math.round((sum+Number.EPSILON)*100)/100,missing:missing};
  }
  function summary(items) {
    var result=total(items);
    return '<div class="lpoc-estimate-row"><strong>'+(result.missing?'Known items estimate':'Estimated Total')+'</strong><strong>'+(items.length&&result.missing===items.length?'Not available':money(result.value))+'</strong></div><p>'+explanation+'</p>'+(result.missing?'<p class="lpoc-cost-warning">'+result.missing+' product'+(result.missing===1?' has':'s have')+' no previous cost price. '+(result.missing===items.length?'A complete estimate is not available.':'The total excludes those products and is incomplete.')+'</p>':'');
  }
  var estimate=document.createElement('section');estimate.className='lpoc-estimate';estimate.setAttribute('aria-label','LPO estimated total');estimate.setAttribute('aria-live','polite');list.after(estimate);
  var reviewEstimate=estimate.cloneNode();reviewEstimate.classList.add('lpoc-review-estimate');document.getElementById('lpoc-review-items-tbody').closest('table').parentElement.after(reviewEstimate);
  function selectedItems() {
    return Array.from(list.querySelectorAll('.lpoc-item-row')).filter(function(row){return !!row.querySelector('.lpoc-product-select').dataset.product;}).map(function(row){return Object.assign({name:row.querySelector('.lpoc-product-select').dataset.product,qtyPurchased:Math.max(0,Number(row.querySelector('.lpoc-qty-input').value)||0)},window.getLpoItemCostSnapshot(row));});
  }
  function refresh() {
    list.querySelectorAll('.lpoc-item-row').forEach(function(row){
      var name=row.querySelector('.lpoc-product-select').dataset.product,point=name?window.getLpoItemCostSnapshot(row):null;
      var field=row.querySelector('.lpoc-cost-field');
      if(!field){field=document.createElement('div');field.className='lpoc-item-field lpoc-cost-field';field.innerHTML='<label>Previous Cost Price</label><output class="lpoc-previous-cost"></output><small class="lpoc-cost-source"></small>';row.querySelector('.lpoc-item-remove').before(field);}
      field.querySelector('output').textContent=!name?'Select a product':point.previousUnitCost==null?'No previous purchase':money(point.previousUnitCost)+' / '+point.unit;
      field.querySelector('output').setAttribute('aria-label','Previous cost price for '+(name||'product'));
      field.querySelector('small').textContent=point && point.previousCostDate?'Recorded '+point.previousCostDate:'';
      row.querySelector('.lpoc-qty-input').setAttribute('aria-label','Quantity for '+(name||'product'));
      row.querySelector('.lpoc-item-remove').setAttribute('aria-label','Remove '+(name||'product'));
    });
    var items=selectedItems();estimate.innerHTML=items.length?summary(items):'<p>Select products to see an estimate based on their previous cost prices.</p>';
  }
  list.addEventListener('input',refresh);
  list.addEventListener('click',function(event){if(event.target.closest('.lpoc-item-remove'))refresh();});
  ['addLpocItemRow','setLpoRowProduct','openLpoCreate'].forEach(function(name){var original=window[name];window[name]=function(){var result=original.apply(this,arguments);refresh();return result;};});
  var originalCatalog=window.openLpoCatalogModal;
  window.openLpoCatalogModal=function(){
    history().forEach(function(point){if(!window.lpocProductCatalog.some(function(p){return p.name===point.product || p.variations && p.variations.some(function(v){return p.name+' — '+v===point.product;});}))window.lpocProductCatalog.push({name:point.product,sku:point.sku||'Recorded purchase'});});
    return originalCatalog.apply(this,arguments);
  };
  var originalReview=window.populateLpoReview;
  window.populateLpoReview=function(){
    refresh();originalReview.apply(this,arguments);var items=selectedItems();
    document.getElementById('lpoc-review-items-tbody').closest('table').querySelector('thead tr').innerHTML='<th>Product</th><th>Qty</th><th>Previous Cost Price</th><th>Estimated Amount</th>';
    document.getElementById('lpoc-review-items-tbody').innerHTML=items.map(function(item){return '<tr><td>'+esc(item.name)+'</td><td>'+item.qtyPurchased+'</td><td>'+(item.previousUnitCost==null?'No previous purchase':money(item.previousUnitCost)+' / '+esc(item.unit))+'</td><td>'+(item.previousUnitCost==null?'—':money(item.previousUnitCost*item.qtyPurchased))+'</td></tr>';}).join('');
    document.getElementById('lpoc-review-total-items').textContent=items.length;document.getElementById('lpoc-review-items-heading').textContent='Order Items ('+items.length+')';reviewEstimate.innerHTML=summary(items);
  };
  var originalEdit=window.editLpoFromDetails;
  window.editLpoFromDetails=function(){originalEdit.apply(this,arguments);var order=window.lpoData[window.lpocPendingRef];if(order)list.querySelectorAll('.lpoc-item-row').forEach(function(row,index){setSnapshot(row,order.items[index]);});refresh();};
  var originalDetails=window.openLpoDetails;
  window.openLpoDetails=function(po){
    var result=originalDetails.apply(this,arguments),order=window.lpoData[po];if(!order)return result;
    var host=document.getElementById('view-lpo-details'),body=host.querySelector('#lpo-fg-items-body');
    host.querySelector('.lpoc-detail-estimate')?.remove();
    var estimated=order.items.some(function(item){return Object.prototype.hasOwnProperty.call(item,'previousUnitCost');});
    var performance=['confirmed','completed'].includes((host.querySelector('#lpo-fg-status')?.textContent||'').trim().toLowerCase());
    host.querySelector('.lpo-sales-metrics')?.remove();
    body.closest('table').classList.toggle('lpo-sales-table',performance);
    if(performance){
      var values=order.items.map(function(item){
        var number=function(value){return value!=null&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;};
        var cost=number(item.actualUnitCost??item.unitCost),sold=number(item.qtySold)??0,price=number(item.unitPrice),qty=number(item.qtyPurchased)??0;
        // A new LPO's zero placeholder is not an actual purchase cost. Previous costs remain estimates.
        if(Object.prototype.hasOwnProperty.call(item,'previousUnitCost')&&cost===0&&item.actualUnitCost==null&&!item.costRecorded)cost=null;
        var revenue=number(item.totalSales)??(sold===0?0:price==null?null:sold*price);
        return {cost:cost,sold:sold,price:price,qty:qty,totalCost:cost==null?null:qty*cost,revenue:revenue,profit:sold===0?0:cost==null||revenue==null?null:revenue-sold*cost};
      });
      var sum=function(key){return values.some(function(v){return v[key]==null;})?null:values.reduce(function(total,v){return total+v[key];},0);};
      var amount=function(value){return value==null?'Not recorded':money(value);};
      var metrics=document.createElement('section');metrics.className='lpo-sales-metrics';metrics.setAttribute('aria-label','Purchase order sales summary');
      metrics.innerHTML=[['LPO Total',sum('totalCost')],['Sales Revenue',sum('revenue')],['Gross Profit',sum('profit')]].map(function(metric,index){return '<article class="lpo-fg-card '+(index===2?'lpo-sales-profit':'')+'"><span>'+metric[0]+'</span><strong>'+amount(metric[1])+'</strong></article>';}).join('');
      host.querySelector('.lpo-fg-columns').before(metrics);
      body.closest('table').querySelector('thead tr').innerHTML='<th>Product</th><th>Qty Purchased</th><th>Unit Cost</th><th>Total Cost</th><th>Qty Sold</th><th>Unit Price</th><th>Total Sales</th><th>Profit</th>';
      body.innerHTML=order.items.map(function(item,index){var v=values[index];return '<tr><td>'+esc(item.name)+'<small class="lpo-cost-sku">'+esc(item.sku||'—')+'</small></td><td class="lpo-cost-number">'+v.qty.toLocaleString()+' '+esc(item.unit||'units')+'</td><td class="lpo-cost-number">'+amount(v.cost)+'</td><td class="lpo-cost-number lpo-sales-amount">'+amount(v.totalCost)+'</td><td class="lpo-cost-number">'+v.sold.toLocaleString()+'</td><td class="lpo-cost-number">'+amount(v.price)+'</td><td class="lpo-cost-number lpo-sales-amount">'+amount(v.revenue)+'</td><td class="lpo-cost-number '+(v.profit==null?'':v.profit<0?'lpo-sales-loss':'lpo-sales-gain')+'">'+amount(v.profit)+'</td></tr>';}).join('');
      var profit=metrics.querySelector('.lpo-sales-profit strong');profit.classList.toggle('lpo-sales-loss',sum('profit')<0);
      var note=document.createElement('p');note.className='lpo-sales-note';note.textContent='Gross profit is sales revenue minus the actual cost of the quantity sold. Previous cost estimates are not used to calculate profit.';metrics.appendChild(note);
    }else{
      body.closest('table').querySelector('thead tr').innerHTML='<th>Product / SKU</th><th>Qty</th><th>'+(estimated?'Previous Cost Price':'Unit Cost')+'</th><th>'+(estimated?'Estimated Amount':'Amount')+'</th>';
      body.innerHTML=order.items.map(function(item){var cost=estimated?item.previousUnitCost:item.unitCost;return '<tr><td>'+esc(item.name)+'<small class="lpo-cost-sku">'+esc(item.sku||'—')+'</small></td><td class="lpo-cost-number">'+item.qtyPurchased+' '+esc(item.unit)+'</td><td class="lpo-cost-number">'+(cost==null?'No previous purchase':money(cost))+'</td><td class="lpo-cost-number">'+(cost==null?'—':money(cost*item.qtyPurchased))+'</td></tr>';}).join('');
    }
    if(estimated){var card=document.createElement('section');card.className='lpoc-estimate lpoc-detail-estimate';card.innerHTML=summary(order.items);body.closest('.lpo-fg-items').appendChild(card);}
    var currency=Array.from(host.querySelectorAll('.lpo-fg-detail-row')).find(function(row){return row.querySelector('span').textContent==='Currency';});if(currency)currency.querySelector('strong').textContent=window.cropMarket.currency;
    return result;
  };
  var originalNext=window.lpocNextStep;
  window.lpocNextStep=function(){if(window.lpocCurrentStep===2){var invalid=Array.from(list.querySelectorAll('.lpoc-qty-input')).find(function(input){return !Number.isInteger(Number(input.value))||Number(input.value)<1;});if(invalid){invalid.setCustomValidity('Enter a whole quantity of at least 1.');invalid.reportValidity();invalid.addEventListener('input',function(){this.setCustomValidity('');},{once:true});return;}}return originalNext.apply(this,arguments);};
  var originalSubmit=window.submitLpoCreate;
  window.submitLpoCreate=function(){var rows=Array.from(list.querySelectorAll('.lpoc-item-row'));if(!rows.length||rows.some(function(row){var qty=Number(row.querySelector('.lpoc-qty-input').value);return !row.querySelector('.lpoc-product-select').dataset.product||!Number.isSafeInteger(qty)||qty<1;})){window.lpocGoToStep(2);alert('Select a product and enter a whole quantity of at least 1 for each item.');return false;}return originalSubmit.apply(this,arguments);};
  // Keep LPO currency aligned with the rest of the portal.
  var currency=document.getElementById('lpoc-currency');if(currency){currency.replaceChildren(new Option(window.cropMarket.currency,window.cropMarket.currency));currency.disabled=true;}
  refresh();
}());
