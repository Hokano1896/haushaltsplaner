const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentUser = null;
let currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let monthPurchases = [];

const $ = id => document.getElementById(id);

function pad(n) {
  return String(n).padStart(2, '0');
}

function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getMonthValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

function getMonthStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function getMonthEnd(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function formatDateDE(isoDate) {
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

function parseAmount(value) {
  return Number(String(value).replace(',', '.'));
}

function formatEuro(value) {
  return `${Number(value || 0).toFixed(2).replace('.', ',')} €`;
}

function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined && text !== null) e.textContent = text;
  if (className) e.className = className;
  return e;
}

function showMessage(element, text, type) {
  element.textContent = text;
  element.className = `status ${type || ''}`;
}

$('copyrightYear').textContent = new Date().getFullYear();
$('purchaseDate').value = formatDate(new Date());
$('monthInput').value = getMonthValue(currentMonth);
$('entriesMonth').value = getMonthValue(currentMonth);

function showTab(id) {
  document.querySelectorAll('.tab-section').forEach(section => {
    section.classList.toggle('hidden', section.id !== id);
  });

  document.querySelectorAll('.tab-button').forEach(button => {
    button.classList.toggle('active', button.dataset.target === id);
  });

  $('monthBar').classList.toggle('hidden', id === 'purchasesSection');

  if (id === 'purchasesSection') {
    loadEntries();
  }
}

document.querySelectorAll('.tab-button').forEach(button => {
  button.addEventListener('click', () => showTab(button.dataset.target));
});

$('previousMonth').onclick = () => {
  currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1);
  $('monthInput').value = getMonthValue(currentMonth);
  loadMonth();
};

$('nextMonth').onclick = () => {
  currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
  $('monthInput').value = getMonthValue(currentMonth);
  loadMonth();
};

$('monthInput').onchange = () => {
  if (!$('monthInput').value) return;
  const [year, month] = $('monthInput').value.split('-');
  currentMonth = new Date(Number(year), Number(month) - 1, 1);
  loadMonth();
};

$('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  showMessage($('loginStatus'), 'Anmeldung läuft…', '');

  const { error } = await db.auth.signInWithPassword({
    email: $('loginEmail').value.trim(),
    password: $('loginPassword').value
  });

  if (error) {
    showMessage($('loginStatus'), error.message, 'error');
    return;
  }

  showMessage($('loginStatus'), '', '');
});

$('logoutButton').onclick = async () => {
  await db.auth.signOut();
};

db.auth.onAuthStateChange((event, session) => {
  currentUser = session?.user || null;
  updateView();

  if (currentUser) {
    setTimeout(() => loadMonth(), 0);
  }
});

function updateView() {
  $('loginView').classList.toggle('hidden', !!currentUser);
  $('appView').classList.toggle('hidden', !currentUser);
}

$('photoPreview').classList.add('hidden');

$('purchasePhoto').onchange = () => {
  const file = $('purchasePhoto').files[0];

  if (file) {
    $('photoPreview').src = URL.createObjectURL(file);
    $('photoPreview').classList.remove('hidden');
  }
};

$('saveBudgetButton').onclick = async () => {
  const budget = parseAmount($('budgetInput').value);

  if (!isFinite(budget) || budget < 0) {
    showMessage($('budgetStatus'), 'Bitte ein gültiges Budget eingeben.', 'error');
    return;
  }

  const month = formatDate(getMonthStart(currentMonth));

  const { error } = await db
    .from('household_settings')
    .upsert({ month, monthly_budget: budget }, { onConflict: 'month' });

  if (error) {
    showMessage($('budgetStatus'), error.message, 'error');
    return;
  }

  showMessage($('budgetStatus'), 'Budget gespeichert.', 'ok');
  loadMonth();
};

$('savePurchaseButton').onclick = async () => {
  const amount = parseAmount($('purchaseAmount').value);
  const file = $('purchasePhoto').files[0];

  if (!$('purchaseDate').value) {
    showMessage($('purchaseStatus'), 'Bitte Datum auswählen.', 'error');
    return;
  }

  if (!isFinite(amount) || amount <= 0) {
    showMessage($('purchaseStatus'), 'Bitte eine gültige Summe eingeben.', 'error');
    return;
  }

  $('savePurchaseButton').disabled = true;
  showMessage($('purchaseStatus'), 'Einkauf wird gespeichert…', '');

  let receiptPath = null;

  try {
    if (file) {
      const fileName = `${Date.now()}-${file.name}`.replace(/[^\w.\-]/g, '_');
      receiptPath = `${currentUser.id}/${fileName}`;

      const { error } = await db.storage
        .from(RECEIPT_BUCKET)
        .upload(receiptPath, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type
        });

      if (error) throw error;
    }

    const { error } = await db
      .from('purchases')
      .insert({
        purchase_date: $('purchaseDate').value,
        amount,
        note: $('purchaseNote').value.trim(),
        receipt_path: receiptPath
      });

    if (error) throw error;

    $('purchaseAmount').value = '';
    $('purchaseNote').value = '';
    $('purchasePhoto').value = '';
    $('photoPreview').classList.add('hidden');
    $('photoPreview').src = '';

    showMessage($('purchaseStatus'), 'Einkauf gespeichert.', 'ok');
    loadMonth();
  } catch (error) {
    showMessage($('purchaseStatus'), error.message, 'error');
  } finally {
    $('savePurchaseButton').disabled = false;
  }
};

async function loadMonth() {
  const start = formatDate(getMonthStart(currentMonth));
  const end = formatDate(getMonthEnd(currentMonth));

  const settingsResult = await db
    .from('household_settings')
    .select('monthly_budget')
    .eq('month', start)
    .maybeSingle();

  const budget = Number(settingsResult.data?.monthly_budget || 0);
  $('budgetInput').value = budget.toFixed(2).replace('.', ',');

  const purchasesResult = await db
    .from('purchases')
    .select('id, purchase_date, amount, note, receipt_path')
    .gte('purchase_date', start)
    .lte('purchase_date', end)
    .order('purchase_date', { ascending: true });

  if (purchasesResult.error) {
    console.error(purchasesResult.error);
    showMessage($('budgetStatus'), purchasesResult.error.message, 'error');
    return;
  }

  monthPurchases = purchasesResult.data;

  const total = monthPurchases.reduce((sum, item) => sum + Number(item.amount), 0);

  renderSummary(budget, total);
  renderOverview();
}

function renderSummary(budget, total) {
  const remaining = budget - total;

  $('budgetSummary').textContent = formatEuro(budget);
  $('spentSummary').textContent = formatEuro(total);
  $('remainingSummary').textContent = formatEuro(remaining);
  $('remainingSummary').className = remaining < 0 ? 'negative' : '';
}

function appendReceiptLinks(cell, items) {
  items.filter(item => item.receipt_path).forEach(item => {
    const link = el('a', 'Beleg', 'receipt-link');
    link.href = '#';
    link.onclick = event => {
      event.preventDefault();
      openReceipt(item.receipt_path);
    };
    cell.appendChild(link);
    cell.appendChild(document.createTextNode(' '));
  });
}

function renderOverview() {
  const body = $('overviewBody');
  body.replaceChildren();

  const daysInMonth = getMonthEnd(currentMonth).getDate();

  for (let day = 1; day <= daysInMonth; day++) {
    const dateValue = formatDate(
      new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day)
    );

    const dayItems = monthPurchases.filter(item => item.purchase_date === dateValue);
    const dayTotal = dayItems.reduce((sum, item) => sum + Number(item.amount), 0);
    const notes = dayItems.map(item => item.note).filter(Boolean).join('; ');
    const hasReceipt = dayItems.some(item => item.receipt_path);

    let status = '✅ Vollständig';
    let rowClass = '';

    if (!dayItems.length) {
      status = '⚠️ Kein Eintrag';
      rowClass = 'incomplete';
    } else if (!notes || !hasReceipt) {
      status = '⚠️ Notiz/Beleg fehlt';
      rowClass = 'partial';
    }

    const row = el('tr', null, rowClass);
    row.appendChild(el('td', `${pad(day)}.`));
    row.appendChild(el('td', dayTotal > 0 ? formatEuro(dayTotal) : ''));
    row.appendChild(el('td', notes));

    const receiptCell = el('td');
    appendReceiptLinks(receiptCell, dayItems);
    row.appendChild(receiptCell);

    row.appendChild(el('td', status));
    body.appendChild(row);
  }
}

$('entriesMonth').onchange = loadEntries;
$('entriesSort').onchange = loadEntries;

$('allMonthsButton').onclick = () => {
  $('entriesMonth').value = '';
  loadEntries();
};

async function loadEntries() {
  let query = db
    .from('purchases')
    .select('id, purchase_date, amount, note, receipt_path');

  if ($('entriesMonth').value) {
    const [year, month] = $('entriesMonth').value.split('-').map(Number);
    const first = `${year}-${pad(month)}-01`;
    const last = formatDate(new Date(year, month, 0));
    query = query.gte('purchase_date', first).lte('purchase_date', last);
  }

  const ascending = $('entriesSort').value === 'asc';
  const { data, error } = await query.order('purchase_date', { ascending });

  if (error) {
    showMessage($('entriesStatus'), error.message, 'error');
    return;
  }

  showMessage($('entriesStatus'), '', '');

  const body = $('entriesBody');
  body.replaceChildren();

  const total = data.reduce((sum, item) => sum + Number(item.amount), 0);
  $('entriesSummary').textContent =
    `${data.length} Einträge · Summe ${formatEuro(total)}`;

  if (!data.length) {
    const row = el('tr');
    const cell = el('td', 'Keine Einträge gefunden.');
    cell.colSpan = 5;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  data.forEach(item => {
    const row = el('tr');
    row.appendChild(el('td', formatDateDE(item.purchase_date)));
    row.appendChild(el('td', formatEuro(item.amount)));
    row.appendChild(el('td', item.note || ''));

    const receiptCell = el('td');
    appendReceiptLinks(receiptCell, [item]);
    row.appendChild(receiptCell);

    const actionCell = el('td', null, 'actions');

    const dateButton = el('button', 'Datum', 'table-button');
    dateButton.type = 'button';
    dateButton.onclick = () => changeEntryDate(item);

    const deleteButton = el('button', 'Löschen', 'table-button danger');
    deleteButton.type = 'button';
    deleteButton.onclick = () => deleteEntry(item);

    actionCell.append(dateButton, deleteButton);
    row.appendChild(actionCell);
    body.appendChild(row);
  });
}

async function deleteEntry(item) {
  const text = `${formatDateDE(item.purchase_date)} – ${formatEuro(item.amount)}`;
  if (!confirm(`Eintrag wirklich löschen?\n${text}`)) return;

  if (item.receipt_path) {
    await db.storage.from(RECEIPT_BUCKET).remove([item.receipt_path]);
  }

  const { error } = await db.from('purchases').delete().eq('id', item.id);

  if (error) {
    showMessage($('entriesStatus'), error.message, 'error');
    return;
  }

  loadEntries();
  loadMonth();
}

async function changeEntryDate(item) {
  const input = prompt('Neues Datum im Format TT.MM.JJJJ:');
  if (!input) return;

  const match = input.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);

  if (!match) {
    alert('Bitte das Datum so eingeben: 30.11.2026');
    return;
  }

  const newDate = `${match[3]}-${pad(match[2])}-${pad(match[1])}`;

  const { error } = await db
    .from('purchases')
    .update({ purchase_date: newDate })
    .eq('id', item.id);

  if (error) {
    showMessage($('entriesStatus'), error.message, 'error');
    return;
  }

  loadEntries();
  loadMonth();
}

async function openReceipt(path) {
  const { data, error } = await db.storage
    .from(RECEIPT_BUCKET)
    .createSignedUrl(path, 3600);

  if (error || !data) {
    alert('Beleg konnte nicht geöffnet werden.');
    return;
  }

  window.open(data.signedUrl, '_blank');
}

async function getGespart() {
  const { data, error } = await db.from('sparschwein').select('amount');
  if (error) { console.error(error); return 0; }
  return data.reduce((s, r) => s + Number(r.amount), 0);
}

async function renderSpar() {
  const total = await getGespart();
  const text = total.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  document.querySelectorAll('.spar-total').forEach(el => el.textContent = text);
}

async function addRestgeld(betrag, datum) {
  betrag = parseFloat(String(betrag).replace(',', '.'));
  if (!(betrag > 0)) return;
  const { error } = await db.from('sparschwein').insert({
    amount: betrag, kind: 'restgeld', entry_date: datum
  });
  if (error) { alert('Restgeld konnte nicht gespeichert werden: ' + error.message); return; }
  renderSpar();
}

async function entnehmen() {
  const inp = document.getElementById('entnahmeBetrag');
  const total = await getGespart();
  if (total <= 0) { alert('Das Sparschwein ist bereits leer.'); return; }
  const eingabe = parseFloat(inp.value.replace(',', '.')) || total;
  const { error } = await db.from('sparschwein').insert({
    amount: -total, kind: 'entnahme', note: 'Entnommen: ' + eingabe
  });
  if (error) { alert('Fehler: ' + error.message); return; }
  inp.value = '';
  renderSpar();
}

document.getElementById('entnehmenButton')?.addEventListener('click', entnehmen);
renderSpar();

showTab('budgetSection');
