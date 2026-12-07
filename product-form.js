(function () {
  'use strict';
  var forms = {}, serial = 0, market = window.cropMarket;
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function money(v) { return market.format(v); }
  function title(card) { return card.querySelector('h3')?.textContent.trim(); }
  function heading(text) { return '<div class="np-card-head"><div class="np-card-icon"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2 5 8 2l6 3v6l-6 3-6-3Z M2 5l6 3 6-3M8 8v6"/></svg></div><h3>'+text+'</h3></div>'; }
  function input(label, id, value, type, attrs) { return '<label class="np-field" for="'+id+'"><span class="np-lbl">'+esc(label)+'</span><input class="np-input" id="'+id+'" type="'+(type||'text')+'" value="'+esc(value??'')+'" '+(attrs||'')+'></label>'; }
  function setup(scope) {
    var view = document.getElementById('view-'+(scope==='add'?'add-product':'edit-product'));
    if (!view) return;
    var left=view.querySelector('.np-left'), right=view.querySelector('.np-right'), cards={};
    view.classList.add('np-product-form');
    var nav=view.querySelector('.dash-sidebar'),menu=view.querySelector('.dash-topbar .dash-icon-btn');
    nav.id='npv-navigation-'+scope;menu.setAttribute('aria-label','Toggle navigation');menu.setAttribute('aria-controls',nav.id);menu.setAttribute('aria-expanded','false');
    function closeNav(){view.classList.remove('npv-nav-open');menu.setAttribute('aria-expanded','false');}
    menu.onclick=function(){menu.setAttribute('aria-expanded',String(view.classList.toggle('npv-nav-open')));};
    var close=document.createElement('button');close.type='button';close.className='npv-nav-close';close.textContent='Close navigation ×';close.onclick=function(){closeNav();menu.focus();};nav.prepend(close);
    nav.addEventListener('click',function(e){if(e.target.closest('.item,.subitem'))closeNav();});view.addEventListener('keydown',function(e){if(e.key==='Escape')closeNav();});

    view.querySelectorAll('.np-card').forEach(function(c){ cards[title(c)]=c; c.dataset.productSection=title(c); });
    if (!cards.Inventory) { cards.Inventory=forms.add.cards.Inventory.cloneNode(true); cards.Inventory.querySelectorAll('input').forEach(function(el){el.value='';el.removeAttribute('id');}); }
    if (!cards['Branch Assignment']) { cards['Branch Assignment']=forms.add.cards['Branch Assignment'].cloneNode(true); cards['Branch Assignment'].querySelectorAll('[id]').forEach(function(el){el.id=el.id.replace(/-add$/, '-edit');}); cards['Branch Assignment'].querySelectorAll('[onclick]').forEach(function(el){el.setAttribute('onclick',el.getAttribute('onclick').replace(/'add'/g,"'edit'"));}); }
    var existing=Array.from(view.querySelectorAll('.np-var-row')).map(function(row){return {id:row.id.replace('var-row-',''),type:row.querySelector('.np-var-name').textContent.trim(),value:row.querySelector('.np-var-val').textContent.trim(),selling:market.read(row.querySelector('.np-var-price')),cost:null,stock:null,expiry:''};});
    var f=forms[scope]={scope:scope,view:view,left:left,right:right,cards:cards,variants:existing,enabled:existing.length>0,editing:null,rules:(window.npBundleRules[scope]||[]).map(function(r){return r?{size:r.size,discount:r.discount}:null;}),overrides:{}};
    var general=cards['General Information'], toggle=document.createElement('label');toggle.className='npv-toggle-row';
    toggle.innerHTML='<span><strong>This product has variants</strong><small>Manage a separate price, stock quantity and expiry date for each option.</small></span><span class="npv-switch"><input type="checkbox" role="switch" id="np-has-variants-'+scope+'" '+(f.enabled?'checked':'')+' aria-label="This product has variants"><span></span></span>';
    general.appendChild(toggle);
    [cards.Inventory,cards.Valuation,cards.Variations,cards['Bundle Pricing']].forEach(function(c){left.appendChild(c);});
    ['Classification','Content','Visual Assets','Supplier','Branch Assignment','Status'].forEach(function(name){if(cards[name])right.appendChild(cards[name]);});
    cards.Inventory.classList.add('npv-inventory');cards.Valuation.classList.add('npv-valuation');
    var inventoryInputs=cards.Inventory.querySelectorAll('input');['stock','cost','expiry'].forEach(function(key,i){var el=inventoryInputs[i];if(!el)return;el.id='np-inventory-'+key+'-'+scope;el.setAttribute('aria-label',key==='stock'?'Current Stock':key==='cost'?'Cost Price':'Expiry Date');if(key!=='expiry'){el.type='number';el.min='0';el.step=key==='stock'?'1':'0.01';}});
    var valuationInputs=cards.Valuation.querySelectorAll('input');valuationInputs[0].id='np-margin-'+scope;valuationInputs[1].id='np-vat-'+scope;valuationInputs[0].setAttribute('aria-label','Profit Margin (%)');valuationInputs[1].setAttribute('aria-label','VAT Rate (%)');
    f.defaultPrice=view.querySelector('#np-unit-price-'+scope).closest('.np-field');
    renderVariantCard(f);renderBundleCard(f);applyMode(f);
    toggle.querySelector('input').onchange=function(e){f.enabled=e.target.checked;applyMode(f);};
    cards.Inventory.addEventListener('input',function(e){if(e.target.id==='np-inventory-cost-'+scope)calculateUnit(f);});
    cards.Valuation.addEventListener('input',function(e){if(e.target.id!=='np-unit-price-'+scope&&!f.enabled)calculateUnit(f);else refreshBundles(f);});
  }
  function applyMode(f) {
    f.cards.Valuation.classList.toggle('npv-variant-valuation',f.enabled);f.cards.Inventory.hidden=f.enabled;f.cards.Variations.hidden=!f.enabled;f.defaultPrice.hidden=f.enabled;
    [f.cards['General Information']].concat(f.enabled?[f.cards.Valuation,f.cards.Variations,f.cards['Bundle Pricing']]:[f.cards.Inventory,f.cards.Valuation,f.cards['Bundle Pricing']]).forEach(function(c){f.left.appendChild(c);});
    f.cards['Bundle Pricing'].querySelector('.npv-bundle-help').textContent=f.enabled?'Pack prices are calculated separately for every variant from its selling price. Stock is deducted in individual units.':'Set a pack size and discount to calculate the pack price from the default selling price per unit.';
    refreshBundles(f);
  }
  function calculateUnit(f) {
    var cost=f.view.querySelector('#np-inventory-cost-'+f.scope), margin=f.view.querySelector('#np-margin-'+f.scope),vat=f.view.querySelector('#np-vat-'+f.scope);
    if(cost.value!==''&&Number(cost.value)>=0&&Number(margin.value)>=0&&Number(vat.value)>=0)f.view.querySelector('#np-unit-price-'+f.scope).value=market.input(market.parse(cost.value)*(1+Number(margin.value)/100)*(1+Number(vat.value)/100));
    refreshBundles(f);
  }
  function variantFields(f) {
    var s=f.scope;
    return '<label class="np-field"><span class="np-lbl">Variation Type</span><select class="np-select" id="np-var-uom-'+s+'"><option value="">Select type</option>'+Object.keys(window.npVariationValueOptions).map(function(t){return '<option>'+t+'</option>';}).join('')+'</select></label><label class="np-field"><span class="np-lbl">Value</span><select class="np-select" id="np-var-value-'+s+'"><option value="">Select type first</option></select></label>'+input('Cost Price ('+market.currency+')','np-var-cost-'+s,'','number','min="0" step="0.01" placeholder="0.00"')+input('Selling Price ('+market.currency+')','np-var-price-'+s,'','number','min="0.01" step="0.01" placeholder="0.00"')+input('Current Stock','np-var-stock-'+s,'0','number','min="0" step="1"')+input('Expiry Date','np-var-expiry-'+s,'','date');
  }
  function renderVariantCard(f) {
    f.cards.Variations.innerHTML=heading('Variations')+'<p class="npv-help">Give each sellable option its own cost price, selling price, stock quantity and expiry date.</p><div class="npv-entry">'+variantFields(f)+'</div><p class="npv-error" id="npv-error-'+f.scope+'" role="alert"></p><div class="npv-entry-actions"><button type="button" class="np-btn-outline" data-cancel-variant hidden>Cancel Edit</button><button type="button" class="np-btn-primary" data-save-variant>Add Variation</button></div><div class="npv-variants" id="np-var-tbody-'+f.scope+'"></div>';
    f.cards.Variations.querySelector('[id^=np-var-uom]').onchange=function(){window.populateVariationValueOptions(f.scope);};
    f.cards.Variations.querySelector('[data-save-variant]').onclick=function(){saveVariant(f);};
    f.cards.Variations.querySelector('[data-cancel-variant]').onclick=function(){clearVariant(f);};
    f.cards.Variations.addEventListener('click',function(e){var edit=e.target.closest('[data-edit-variant]'),remove=e.target.closest('[data-remove-variant]');if(edit)editVariant(f,edit.dataset.editVariant);if(remove){f.variants=f.variants.filter(function(v){return v.id!==remove.dataset.removeVariant;});if(f.editing===remove.dataset.removeVariant)clearVariant(f);renderVariants(f);refreshBundles(f);}});
    renderVariants(f);
  }
  function renderVariants(f) {
    f.cards.Variations.querySelector('.npv-variants').innerHTML=f.variants.map(function(v){return '<article class="npv-variant" data-variant-id="'+esc(v.id)+'"><header><strong>'+esc(v.type)+' · '+esc(v.value)+'</strong><div><button type="button" data-edit-variant="'+esc(v.id)+'">Edit</button><button type="button" data-remove-variant="'+esc(v.id)+'" aria-label="Remove '+esc(v.type+' '+v.value)+'">Remove</button></div></header><dl>'+[['Cost Price',v.cost==null?'Not recorded':money(v.cost)],['Selling Price',money(v.selling)],['Current Stock',v.stock==null?'Not recorded':v.stock+' units'],['Expiry Date',v.expiry||'Not set']].map(function(item){return '<div><dt>'+item[0]+'</dt><dd>'+esc(item[1])+'</dd></div>';}).join('')+'</dl></article>';}).join('')||'<p class="npv-empty">No variations yet. Add each option using the fields above.</p>';
  }
  function get(f,key) { return f.view.querySelector('#np-var-'+key+'-'+f.scope); }
  function clearVariant(f) {f.editing=null;get(f,'uom').value='';get(f,'value').innerHTML='<option value="">Select type first</option>';['cost','price','expiry'].forEach(function(k){get(f,k).value='';});get(f,'stock').value='0';f.cards.Variations.querySelector('[data-save-variant]').textContent='Add Variation';f.cards.Variations.querySelector('[data-cancel-variant]').hidden=true;f.cards.Variations.querySelector('.npv-error').textContent='';}
  function editVariant(f,id) {var v=f.variants.find(function(v){return v.id===id;});f.editing=id;get(f,'uom').value=v.type;window.populateVariationValueOptions(f.scope);if(!Array.from(get(f,'value').options).some(function(o){return o.value===v.value;}))get(f,'value').add(new Option(v.value,v.value));get(f,'value').value=v.value;get(f,'cost').value=v.cost==null?'':market.input(v.cost);get(f,'price').value=market.input(v.selling);get(f,'stock').value=v.stock??'';get(f,'expiry').value=v.expiry;f.cards.Variations.querySelector('[data-save-variant]').textContent='Update Variation';f.cards.Variations.querySelector('[data-cancel-variant]').hidden=false;get(f,'uom').focus();}
  function saveVariant(f) {
    var type=get(f,'uom').value,value=get(f,'value').value,cost=get(f,'cost'),price=get(f,'price'),stock=get(f,'stock'),error='';
    if(!type||!value)error='Choose a variation type and value.';else if(cost.value===''||!cost.checkValidity()||price.value===''||!price.checkValidity()||Number(price.value)<=0)error='Enter a cost price of zero or more and a selling price above zero.';else if(stock.value===''||!stock.checkValidity()||!Number.isSafeInteger(Number(stock.value))||Number(stock.value)<0)error='Enter a whole stock quantity of zero or more.';else if(f.variants.some(function(v){return v.id!==f.editing&&v.type===type&&v.value===value;}))error='This variation already exists. Edit it to change its details.';
    f.cards.Variations.querySelector('.npv-error').textContent=error;if(error)return;
    var record={id:f.editing||'npv-'+f.scope+'-'+(++serial),type:type,value:value,cost:market.parse(cost.value),selling:market.parse(price.value),stock:Number(stock.value),expiry:get(f,'expiry').value},index=f.variants.findIndex(function(v){return v.id===f.editing;});
    if(index<0)f.variants.push(record);else f.variants[index]=record;clearVariant(f);renderVariants(f);refreshBundles(f);
  }
  function renderBundleCard(f) {
    var s=f.scope;f.cards['Bundle Pricing'].innerHTML=heading('Bundle Pricing')+'<p class="npv-help npv-bundle-help"></p><div class="npv-pack-entry">'+input('Pack Size (Units)','np-pack-size-'+s,'','number','min="2" step="1" placeholder="e.g. 12"')+input('Discount (%)','np-pack-discount-'+s,'','number','min="0" max="100" step="0.01" placeholder="e.g. 5"')+'<button type="button" class="np-btn-primary" data-add-pack>Add Pack Price</button></div><p class="npv-error" role="alert"></p><div class="npv-pack-preview" aria-live="polite"></div><div class="npv-pack-rules"></div>';
    f.cards['Bundle Pricing'].addEventListener('input',function(){previewBundle(f);});f.cards['Bundle Pricing'].querySelector('[data-add-pack]').onclick=function(){addPack(f);};
    f.cards['Bundle Pricing'].addEventListener('click',function(e){var override=e.target.closest('[data-override-variant]');if(override)overridePack(f,override.dataset.overrideVariant,Number(override.dataset.overrideRule));var remove=e.target.closest('[data-remove-pack]');if(remove){f.rules[Number(remove.dataset.removePack)]=null;window.npBundleRules[s]=f.rules;refreshBundles(f);}});
  }
  function packPrices(f,rule) {return f.enabled?f.variants.map(function(v){return {id:v.id,name:v.type+' · '+v.value,unit:v.selling,price:rule.size*v.selling*(1-rule.discount/100)};}):[{id:'default',name:'Default product',unit:market.read(f.view.querySelector('#np-unit-price-'+f.scope)),price:rule.size*market.read(f.view.querySelector('#np-unit-price-'+f.scope))*(1-rule.discount/100)}];}
  function priceRows(f,rule,index) {return '<div class="npv-price-rows">'+packPrices(f,rule).map(function(p){var custom=f.overrides[p.id]&&f.overrides[p.id][index],price=custom??p.price;return '<div><span>'+esc(p.name)+'<small>'+money(p.unit)+' per unit'+(custom!=null?' · Custom pack price':'')+'</small></span><span class="npv-pack-price"><strong>'+money(price)+'</strong>'+(f.enabled&&index!=null?'<button type="button" data-override-variant="'+esc(p.id)+'" data-override-rule="'+index+'" aria-label="Edit pack price for '+esc(p.name)+'" title="Override pack price">✎</button>':'')+'</span></div>';}).join('')+'</div>';}
  function overridePack(f,id,index) {var rule=f.rules[index],variant=f.variants.find(function(v){return v.id===id;});if(!rule||!variant)return;var calculated=rule.size*variant.selling*(1-rule.discount/100),current=f.overrides[id]?.[index]??calculated,value=window.prompt('Custom pack price for '+variant.type+' '+variant.value+' (pack of '+rule.size+'). Leave blank to restore the calculated price.',market.input(current));if(value===null)return;if(!f.overrides[id])f.overrides[id]={};if(value.trim()==='')delete f.overrides[id][index];else{var normalized=value.trim(),amount=market.parse(normalized);if(!market.validInput(normalized)||amount<=0){f.cards['Bundle Pricing'].querySelector('.npv-error').textContent='Enter a valid pack price above zero.';return;}f.overrides[id][index]=amount;}f.cards['Bundle Pricing'].querySelector('.npv-error').textContent='';refreshBundles(f);}

  function previewBundle(f) {var size=Number(f.view.querySelector('#np-pack-size-'+f.scope).value),discount=Number(f.view.querySelector('#np-pack-discount-'+f.scope).value);f.cards['Bundle Pricing'].querySelector('.npv-pack-preview').innerHTML=Number.isSafeInteger(size)&&size>=2&&discount>=0&&discount<=100?'<div class="npv-preview-title">Pack of '+size+' · '+discount+'% off</div>'+priceRows(f,{size:size,discount:discount}):'';}
  function refreshBundles(f) {previewBundle(f);f.cards['Bundle Pricing'].querySelector('.npv-pack-rules').innerHTML=f.rules.map(function(rule,index){return rule?'<article class="npv-pack-rule"><header><strong>Pack of '+rule.size+' <span>'+rule.discount+'% off</span></strong><button type="button" data-remove-pack="'+index+'" aria-label="Remove pack of '+rule.size+'">Remove</button></header>'+(f.enabled&&!f.variants.length?'<p class="npv-help">Add a variant to calculate its pack price.</p>':priceRows(f,rule,index))+'</article>':'';}).join('')||'<p class="npv-empty">No pack prices yet. Add a pack size and discount above.</p>';}
  function addPack(f) {var size=Number(f.view.querySelector('#np-pack-size-'+f.scope).value),discount=Number(f.view.querySelector('#np-pack-discount-'+f.scope).value),error='';if(!Number.isSafeInteger(size)||size<2)error='Enter a whole pack size of at least two units.';else if(!Number.isFinite(discount)||discount<0||discount>100)error='Enter a discount between 0 and 100.';else if(f.enabled&&!f.variants.length)error='Add at least one variant first.';else if(!f.enabled&&market.read(f.view.querySelector('#np-unit-price-'+f.scope))<=0)error='Enter a default selling price first.';else if(f.rules.some(function(r){return r&&r.size===size;}))error='A price for this pack size already exists. Remove it before adding a replacement.';f.cards['Bundle Pricing'].querySelector('.npv-error').textContent=error;if(error)return;f.rules.push({size:size,discount:discount});window.npBundleRules[f.scope]=f.rules;f.view.querySelector('#np-pack-size-'+f.scope).value='';f.view.querySelector('#np-pack-discount-'+f.scope).value='';refreshBundles(f);}
  function init() {setup('add');setup('edit');window.updateBundlePreview=function(scope){if(forms[scope])refreshBundles(forms[scope]);};window.addVariationRow=function(scope){if(forms[scope])saveVariant(forms[scope]);};window.addBundleRow=function(scope){if(forms[scope])addPack(forms[scope]);};window.cropProductForms={getState:function(scope){var f=forms[scope];return JSON.parse(JSON.stringify({hasVariants:f.enabled,variants:f.variants,bundles:f.rules,packOverrides:f.overrides}));}};}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
}());
