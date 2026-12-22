(function () {
  'use strict';

  var branch = 'Main Store';
  // Separate SKUs let each scenario run independently of the others.
  var fixtures = [
    { po:'PO-DEMO-201', supplier:'Demo Pantry Supply', items:[
      { sku:'DEMO-PST-500', name:'Demo Penne Pasta 500g', available:3, cost:1200, price:1800, incoming:1500, quantity:12 }
    ]},
    { po:'PO-DEMO-202', supplier:'Demo Dairy Supply', items:[
      { sku:'DEMO-EVM-400', name:'Demo Evaporated Milk 400g', available:2, cost:2000, price:2800, incoming:2300, quantity:10 }
    ]},
    { po:'PO-DEMO-203', supplier:'Demo Household Supply', items:[
      { sku:'DEMO-HSP-500', name:'Demo Hand Soap 500ml', available:4, cost:1800, price:2700, incoming:1600, quantity:9 },
      { sku:'DEMO-DSH-750', name:'Demo Dish Soap 750ml', available:3, cost:2200, price:3300, incoming:2500, quantity:8 }
    ]},
    { po:'PO-DEMO-204', supplier:'Demo Pantry Supply', items:[
      { sku:'DEMO-OIL-1L', name:'Demo Sunflower Oil 1L', available:3, cost:3600, price:4500, incoming:4000, quantity:12 }
    ]},
    { po:'PO-DEMO-205', supplier:'Demo Dairy Supply', items:[
      { sku:'DEMO-YGT-500', name:'Demo Plain Yogurt 500g', available:2, cost:2400, price:3000, incoming:2000, quantity:10 }
    ]},
    { po:'PO-DEMO-206', supplier:'Demo Household Supply', items:[
      { sku:'DEMO-LIQ-1L', name:'Demo Laundry Liquid 1L', available:4, cost:3200, price:4800, incoming:3500, quantity:8 },
      { sku:'DEMO-FCL-1L', name:'Demo Floor Cleaner 1L', available:3, cost:2500, price:3750, incoming:2250, quantity:9 }
    ]}
  ];
  var openingStock = fixtures.flatMap(function (fixture) {
    return fixture.items.map(function (item) {
      return {
        id:'OPEN-' + item.sku, sku:item.sku, name:item.name, unit:'units', branch:branch,
        available:item.available, cost:item.cost, price:item.price, receivedAt:'2023-01-01'
      };
    });
  });

  var register = document.getElementById('view-gra-processing');
  var detail = document.getElementById('view-gra-processing-detail');
  var table = detail.querySelector('#gpd-items-table tbody');
  var expiryList = document.querySelector('#graexpiry-modal-overlay .graexpiry-list');
  var originalRows = table.innerHTML;
  var originalExpiry = expiryList.innerHTML;
  var title = detail.querySelector('.gra-hero h1');
  var subtitle = detail.querySelector('.gra-subtitle');
  var supplier = detail.querySelector('.gra-ref-chip');
  var dateChip = detail.querySelectorAll('.gra-ref-chip')[1];
  var count = detail.querySelector('.gra-count-txt');
  var discrepancy = Array.from(detail.querySelectorAll('[id^="gpd-disc-item-"]'));
  var originalDiscrepancy = discrepancy.map(function (section) { return section.innerHTML; });
  var original = [title, subtitle, supplier, dateChip, count].map(function (node) { return node.innerHTML; });
  var activeDemo = false;

  function dateIn(days) {
    var date = new Date();
    date.setDate(date.getDate() + days);
    return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
  }

  fixtures.forEach(function (fixture) {
    window.lpoData[fixture.po] ||= {
      supplier:fixture.supplier, branch:branch, date:dateIn(0),
      items:fixture.items.map(function (item) {
        return { sku:item.sku, name:item.name, unit:'units', qtyPurchased:item.quantity, unitCost:0 };
      })
    };
  });

  function resetDetail() {
    if (!activeDemo) return;
    [title, subtitle, supplier, dateChip, count].forEach(function (node,index) { node.innerHTML = original[index]; });
    table.innerHTML = originalRows;
    // These inputs are inserted after the initial currency conversion on reload.
    table.querySelectorAll('tr').forEach(function (row) {
      var cost = row.querySelectorAll('.gra-received-input')[1];
      cost.dataset.baseAmount = cost.defaultValue;
      cost.value = cropMarket.input(cost.dataset.baseAmount);
    });
    expiryList.innerHTML = originalExpiry;
    discrepancy.forEach(function (section,index) { section.innerHTML = originalDiscrepancy[index]; });
    recalcGraDiscrepancies();
    activeDemo = false;
  }

  function openPending(fixture) {
    var id = 'GRA-' + fixture.po;
    if (window.graStockStore.receipt(id)) {
      openProcessedGra(id);
      return;
    }
    window.showView('gra-processing-detail');
    activeDemo = true;
    title.textContent = 'Process GRA — ' + fixture.po;
    subtitle.textContent = 'Demo receipt · ' + fixture.supplier + ' · ' + branch;
    supplier.textContent = fixture.supplier;
    dateChip.textContent = new Date().toLocaleDateString();
    count.textContent = fixture.items.length + (fixture.items.length === 1 ? ' SKU Item' : ' SKU Items');
    detail.querySelector('.gra-notes-textarea').value = '';
    var template = Array.from(table.rows);
    table.replaceChildren();
    expiryList.innerHTML = originalExpiry;
    var expiryItems = Array.from(expiryList.children);
    fixture.items.forEach(function (item,index) {
      var row = template[index].cloneNode(true);
      var name = row.querySelector('.gra-item-name');
      name.firstChild.nodeValue = item.name;
      name.querySelector('.gred-disc-badge').style.display = 'none';
      row.querySelector('.gra-item-sku').textContent = 'SKU: ' + item.sku;
      row.querySelector('.gra-ordered-qty').textContent = item.quantity;
      var fields = row.querySelectorAll('.gra-received-input');
      fields[0].value = item.quantity;
      fields[1].value = cropMarket.input(item.incoming);
      fields[1].dataset.baseAmount = item.incoming;
      table.appendChild(row);
      var section = discrepancy[index];
      section.innerHTML = originalDiscrepancy[index];
      section.querySelector('.gred-item-name').textContent = item.name;
      section.querySelector('.gred-item-sku').textContent = 'SKU: ' + item.sku;
      var expiry = expiryItems[index];
      expiry.querySelector('.graexpiry-item-name').textContent = item.name;
      expiry.querySelector('.graexpiry-item-sku').textContent = 'SKU: ' + item.sku;
      expiry.querySelector('input').value = dateIn(180);
    });
    expiryItems.slice(fixture.items.length).forEach(function (node) { node.remove(); });
    discrepancy.forEach(function (section) { section.style.display = 'none'; });
    recalcGraDiscrepancies();
  }

  function renderPendingRows() {
    var body = register.querySelector('.grl-table tbody');
    body.querySelectorAll('[data-demo-gra]').forEach(function (row) { row.remove(); });
    var rows = document.createDocumentFragment();
    fixtures.forEach(function (fixture) {
      var id = 'GRA-' + fixture.po;
      if (window.graStockStore.receipt(id)) return;
      var row = document.createElement('tr');
      row.dataset.demoGra = id;
      row.innerHTML = `<td class="grl-gra-id"></td><td></td><td><span class="grl-lpo-link"></span></td><td></td>
        <td><span class="grl-status-pill pending">Pending</span></td>
        <td><span class="grl-status-pill notrecorded">Not Recorded</span></td>
        <td><div class="grl-admin-name">Demo User</div></td>
        <td><button class="ge-link" type="button">Process GRA</button></td>`;
      row.cells[0].textContent = id;
      row.cells[1].textContent = fixture.supplier;
      row.cells[2].firstElementChild.textContent = fixture.po;
      row.cells[3].textContent = new Date().toLocaleDateString();
      row.querySelector('button').setAttribute('aria-label','Process ' + id);
      row.querySelector('button').onclick = function () { openPending(fixture); };
      rows.appendChild(row);
    });
    body.prepend(rows);
  }

  var showView = window.showView;
  window.showView = function (name) {
    if (name === 'gra-processing-detail') resetDetail();
    var result = showView.apply(this,arguments);
    if (name === 'gra-processing') renderPendingRows();
    return result;
  };
  window.addEventListener('crop:gra-updated',renderPendingRows);
  window.cropGraDemo = { openingStock:openingStock };
  renderPendingRows();
})();
