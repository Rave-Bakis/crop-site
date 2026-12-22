(function () {
  'use strict';

  var store = window.graStockStore;
  if (!store) return;
  var round = function (value) { return Math.round((value + Number.EPSILON) * 100) / 100; };
  var money = function (value) { return cropMarket.format(value); };
  var normalize = function (value) { return String(value || '').trim().toLowerCase(); };
  function today() {
    var date = new Date();
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }
  var sameProduct = function (a, b) {
    return normalize(a.unit || 'units') === normalize(b.unit || 'units')
      && (a.sku && b.sku ? normalize(a.sku) === normalize(b.sku) : normalize(a.name) === normalize(b.name));
  };
  var sellable = function (batch) {
    return batch.available > 0 && (!batch.expiresAt || batch.expiresAt >= today());
  };

  // Opening stock for the prototype's Unilever GRA.
  var openingStock = [
    { id:'OPEN-SUN-001', sku:'SUN-001', name:'Sunlight Detergent 1kg', cost:2500, price:3500, available:24 },
    { id:'OPEN-DET-042', sku:'DET-042', name:'Dettol Antiseptic 500ml', cost:3150, price:4200, available:16 },
    { id:'OPEN-OMO-882', sku:'OMO-882', name:'Omo Multi-Active 2kg', cost:4600, price:6000, available:12 }
  ].map(function (batch) {
    return Object.assign(batch, { unit:'units', branch:'Main Store', receivedAt:'2023-01-01' });
  });

  function withOpeningStock(saved) {
    var seed = openingStock.concat(window.cropGraDemo?.openingStock || []);
    var known = new Set(saved.map(function (batch) { return batch.id; }));
    return seed.filter(function (batch) { return !known.has(batch.id); })
      .map(function (batch) { return { ...batch }; }).concat(saved);
  }

  function previousPurchase(item, receipt) {
    var history = window.getProcurementCostHistory?.() || [];
    return history.filter(function (entry) {
      return entry.po !== receipt.po && entry.date <= receipt.date
        && sameProduct(item, { name:entry.product, sku:entry.sku, unit:entry.unit });
    }).sort(function (a, b) {
      return b.date.localeCompare(a.date) || (b.recordedAt || '').localeCompare(a.recordedAt || '');
    })[0];
  }

  function existingSellingPrice(item, purchase) {
    var order = purchase && window.lpoData[purchase.po];
    var historyLine = order?.items.find(function (line) { return sameProduct(line, item); });
    if (historyLine?.unitPrice > 0) return historyLine.unitPrice;
    var product = window.cropBatchPromotions?.getProducts().find(function (product) {
      return sameProduct(product, item);
    });
    return product?.price ?? null;
  }

  function receive(next, receipt) {
    next.stockBatches = withOpeningStock(next.stockBatches || []);
    receipt.pricing = [];
    receipt.items.forEach(function (item, index) {
      if (item.qtyPurchased <= 0) return;
      var branch = receipt.branch || 'Main Store';
      var productBatches = next.stockBatches.filter(function (batch) { return sameProduct(batch, item); });
      var previous = productBatches.filter(function (batch) { return batch.branch === branch; }).at(-1) || productBatches.at(-1);
      var purchase = previous ? null : previousPurchase(item, receipt);
      var previousCost = previous?.cost ?? purchase?.cost ?? null;
      var currentStock = productBatches.filter(function (batch) {
        return batch.branch === branch && sellable(batch) && batch.price != null;
      });
      var currentPrice = currentStock[0]?.price ?? previous?.price ?? existingSellingPrice(item, purchase);
      var establishedMarkup = currentStock[0]?.markup ?? previous?.markup;
      var markup = establishedMarkup ?? (currentPrice != null && previousCost > 0 ? currentPrice / previousCost : null);
      var changed = previousCost !== null && round(previousCost) !== round(item.unitCost);
      var newPrice = markup !== null
        ? round(markup * item.unitCost)
        : changed ? null : currentPrice;
      // Keep zero-cost receipts sellable at the established price.
      if (item.unitCost === 0 && currentPrice != null) newPrice = currentPrice;
      if (newPrice != null && newPrice <= 0) newPrice = null;
      var batch = {
        id:receipt.id + '-' + (index + 1), gra:receipt.id, name:item.name, sku:item.sku, unit:item.unit,
        branch:branch, cost:item.unitCost, markup:markup, price:changed ? null : newPrice, available:item.qtyPurchased,
        receivedAt:receipt.recordedAt, expiresAt:item.expiresAt
      };
      next.stockBatches.push(batch);
      if (changed) receipt.pricing.push({
        batchId:batch.id, name:item.name, sku:item.sku, previousCost:previousCost,
        newCost:item.unitCost, previousPrice:currentPrice, newPrice:newPrice,
        existingBatchIds:currentStock.map(function (batch) { return batch.id; }), choice:''
      });
    });
  }

  var dialog = document.createElement('dialog');
  dialog.className = 'gra-price-dialog';
  dialog.setAttribute('aria-labelledby','gra-price-heading');
  document.body.appendChild(dialog);

  function prompt(id) {
    var receipt = store.receipt(id);
    var changes = (receipt?.pricing || []).filter(function (line) { return !line.choice; });
    if (!changes.length || dialog.open) return;
    dialog.replaceChildren();
    var form = document.createElement('form');
    form.innerHTML = `
      <header><h2 id="gra-price-heading">Review Selling Prices</h2>
      <p>The GRA is processed. Choose when to apply the selling price for each product with a changed cost.</p></header>
      <div class="gra-price-lines"></div>
      <footer><p role="alert"></p><button type="button" class="grav-btn-outline">Decide Later</button>
      <button type="submit" class="grav-btn-primary">Save Price Decisions</button></footer>`;
    var lines = form.querySelector('.gra-price-lines');
    changes.forEach(function (line, index) {
      var group = document.createElement('fieldset');
      group.innerHTML = `
        <legend></legend><p class="gra-price-summary"></p>
        <label><input type="radio" name="choice-${index}" value="now" required>
          <span><strong>Apply to current stock now</strong><small>Use the new selling price for current and newly received stock at this branch.</small></span></label>
        <label><input type="radio" name="choice-${index}" value="new-stock" required>
          <span><strong>Use when the new stock sells</strong><small>Keep the current batch prices. The new price applies to units from the new batch.</small></span></label>`;
      group.querySelector('legend').textContent = [line.name, line.sku].filter(Boolean).join(' · ');
      group.querySelector('.gra-price-summary').textContent = 'Cost ' + money(line.previousCost) + ' → ' + money(line.newCost)
        + (line.newPrice == null ? '' : '  •  Selling price ' + money(line.previousPrice) + ' → ' + money(line.newPrice));
      if (line.newPrice === null) {
        var price = document.createElement('label');
        price.className = 'gra-price-manual';
        price.innerHTML = 'New selling price (' + cropMarket.currency + ')<input type="number" name="price-' + index + '" min="0.01" step="0.01" required>';
        group.querySelector('.gra-price-summary').after(price);
      }
      lines.appendChild(group);
    });
    form.querySelector('[type=button]').onclick = function () { dialog.close(); };
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!form.reportValidity()) return;
      var values = new FormData(form);
      var error = store.update(function (next) {
        changes.forEach(function (line, index) {
          var decision = next.gras[id]?.pricing.find(function (item) { return item.batchId === line.batchId; });
          if (!decision || decision.choice) throw Error('This price decision has already been saved.');
          var price = line.newPrice ?? cropMarket.parse(values.get('price-' + index));
          var choice = values.get('choice-' + index);
          if (!['now','new-stock'].includes(choice) || price <= 0 || !Number.isSafeInteger(Math.round(price * 100))) {
            throw Error('Enter a valid selling price and choose when to apply it.');
          }
          var batch = next.stockBatches.find(function (candidate) { return candidate.id === line.batchId; });
          batch.price = price;
          if (line.newPrice === null && batch.cost > 0) batch.markup = price / batch.cost;
          if (choice === 'now') next.stockBatches.forEach(function (existing) {
            if (line.existingBatchIds.includes(existing.id) && sellable(existing)
                && (existing.priceUpdatedAt || '') <= batch.receivedAt) {
              existing.price = price;
              existing.markup = batch.markup;
              existing.priceUpdatedAt = batch.receivedAt;
            }
          });
          Object.assign(decision, { choice:choice, newPrice:price });
        });
      });
      if (error) { form.querySelector('[role=alert]').textContent = error; return; }
      dialog.close();
      openProcessedGra(id);
    };
    dialog.appendChild(form);
    dialog.showModal();
  }

  function renderReceipt(root, receipt) {
    root.querySelector('.gra-price-review')?.remove();
    if (!receipt.pricing?.length) return;
    var card = document.createElement('section');
    card.className = 'grav-card gra-price-review';
    var heading = document.createElement('h3');
    heading.textContent = 'Selling Price Decisions';
    card.appendChild(heading);
    receipt.pricing.forEach(function (line) {
      var row = document.createElement('p');
      var timing = line.choice === 'now' ? 'Applied to current stock'
        : line.choice === 'new-stock' ? 'New batch only' : 'Decision pending';
      row.textContent = line.name + ' · ' + timing + (line.choice ? ' · ' + money(line.newPrice) : '');
      card.appendChild(row);
    });
    if (receipt.pricing.some(function (line) { return !line.choice; })) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'grav-btn-primary';
      button.textContent = 'Review Selling Prices';
      button.onclick = function () { prompt(receipt.id); };
      card.appendChild(button);
    }
    root.querySelector('.grav-grid > div:first-child').appendChild(card);
  }


  var sales = document.getElementById('view-pos-sales');
  var cart = sales.querySelector('.pos-table');
  var searchResults = document.getElementById('pos-search-dropdown');
  var originalSearch = window.onPosCatalogSearch;

  function cartRows() { return Array.from(cart.querySelectorAll('[data-gra-batch]')); }
  function cartQuantity(row) { return Number(row.querySelector('.pos-qty .n').textContent); }
  function salesBranch() {
    return sales.querySelector('.pos-sessionbar span:nth-child(2) b').textContent.trim();
  }
  function availableBatches() {
    var stock = withOpeningStock(store.read());
    return stock.filter(function (batch) {
      return batch.branch === salesBranch() && sellable(batch);
    });
  }
  function addUnit(product) {
    var rows = cartRows();
    var batch = availableBatches().find(function (batch) {
      var reserved = rows.filter(function (row) { return row.dataset.graBatch === batch.id; })
        .reduce(function (sum, row) { return sum + cartQuantity(row); }, 0);
      return sameProduct(batch, product) && batch.available - reserved >= 1;
    });
    if (!batch || batch.price == null) {
      alert(batch ? 'Set the selling price for this batch before selling it.' : 'No more stock is available for this product at this branch.');
      return;
    }
    var row = rows.find(function (row) { return row.dataset.graBatch === batch.id; });
    if (!row) {
      addCartRow(escapeHtml(batch.name), 'Received stock', 1, batch.price);
      row = cart.lastElementChild;
      row.dataset.graBatch = batch.id;
      row.dataset.graPrice = batch.price;
      var batchLabel = document.createElement('small');
      batchLabel.className = 'gra-sale-batch';
      batchLabel.textContent = batch.id + ' · ' + money(batch.price) + ' / ' + batch.unit;
      row.querySelector('.pos-item-name').appendChild(batchLabel);
      var buttons = row.querySelectorAll('.pos-qty button');
      buttons[0].onclick = function () {
        var quantity = cartQuantity(row);
        if (quantity === 1) row.remove();
        else updateRow(row, quantity - 1);
        recalcPosOrderSummary();
      };
      buttons[1].onclick = function () { addUnit(batch); };
      buttons[0].setAttribute('aria-label','Remove one ' + batch.name);
      buttons[1].setAttribute('aria-label','Add one ' + batch.name);
    } else {
      updateRow(row, cartQuantity(row) + 1);
    }
    recalcPosOrderSummary();
  }

  function escapeHtml(value) {
    var node = document.createElement('span');
    node.textContent = value;
    return node.innerHTML;
  }

  function updateRow(row, quantity) {
    row.querySelector('.pos-qty .n').textContent = quantity;
    row.querySelector('.pos-subtotal').textContent = money(round(quantity * Number(row.dataset.graPrice)));
  }

  window.onPosCatalogSearch = function (value) {
    originalSearch.call(this, value);
    var query = normalize(value);
    if (!query) return;
    var products = [];
    availableBatches().forEach(function (batch) {
      if (!normalize(batch.name + ' ' + batch.sku).includes(query)
          || products.some(function (product) { return sameProduct(product,batch); })) return;
      products.push(batch);
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'pos-search-result gra-stock-search';
      button.textContent = batch.name + ' · ' + (batch.price == null ? 'Price pending' : money(batch.price) + ' / ' + batch.unit);
      button.onmousedown = function (event) { event.preventDefault(); };
      button.onclick = function () {
        addUnit(batch);
        searchResults.style.display = 'none';
        document.getElementById('pos-catalog-search').value = '';
      };
      searchResults.prepend(button);
    });
  };

  function paymentTotal() {
    if (!cartRows().length) return null;
    var subtotal = Array.from(cart.querySelectorAll('.pos-table-row')).reduce(function (sum, row) {
      return sum + (row.dataset.graBatch
        ? Number(row.dataset.graPrice) * cartQuantity(row)
        : cropMarket.read(row.querySelector('.pos-subtotal')));
    }, 0);
    return round(subtotal + 12000 + Math.round(subtotal * 0.08) - (window.posLoyaltyDiscountApplied || 0));
  }

  function sellCart() {
    var rows = cartRows();
    if (!rows.length) return true;
    if (window.posCustomerMode === 'vendor') {
      alert('Choose a sales customer type to sell received stock.');
      return false;
    }
    var error = store.update(function (next) {
      next.stockBatches = withOpeningStock(next.stockBatches || []);
      rows.forEach(function (row) {
        var batch = next.stockBatches.find(function (batch) { return batch.id === row.dataset.graBatch; });
        var quantity = cartQuantity(row);
        if (!batch || !sellable(batch) || batch.available < quantity || batch.price !== Number(row.dataset.graPrice)) {
          throw Error('Stock or selling prices changed. Remove the affected product and add it again to review current stock.');
        }
        batch.available -= quantity;
      });
    });
    if (error) { alert(error); return false; }
    rows.forEach(function (row) { row.remove(); });
    return true;
  }
  window.cropGraPricing = { receive:receive, prompt:prompt, renderReceipt:renderReceipt, paymentTotal:paymentTotal, sellCart:sellCart };
})();
