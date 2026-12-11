const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentUser = null;
let currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let monthPurchases = [];
let sparLoadId = 0;
let monthLoadId = 0;
let sparHistoryLoadId = 0;

const $ = id => document.getElementById(id);

const sparKindLabels = {
  restgeld: 'Restgeld aus Einkauf',
  einzahlung: 'Einzahlung',
  entnahme: 'Entnahme'
};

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

function parseSparCents(value) {
  const text = String(value).trim();
  if (!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(text)) return null;

  const [euros, decimals = ''] = text.replace(',', '.').split('.');
  return Number(euros) * 100 + Number(decimals.padEnd(2, '0'));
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
  $('sparBox').classList.toggle('hidden', id !== 'overviewSection');

  if (currentUser && (id === 'budgetSection' || id === 'overviewSection')) {
    renderSpar();
  }

  if (id === 'budgetSection' && currentUser) {
    loadMonth();
  }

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

$('loginForm').addEventListener('submit', async event => {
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
    setTimeout(() => {
      if (!currentUser) return;
      loadMonth();
      renderSpar();
    }, 0);
  } else {
    sparLoadId++;
    monthLoadId++;
    sparHistoryLoadId++;
    setSparDisplay('—');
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
  if (!currentUser) return;

  const userId = currentUser.id;
  const purchaseDate = $('purchaseDate').value;
  const amount = parseAmount($('purchaseAmount').value);
  const note = $('purchaseNote').value.trim();
  const file = $('purchasePhoto').files[0];
  const restText = $('restgeldInput').value.trim();
  const restCents = restText === '' ? 0 : parseSparCents(restText);

  if (!purchaseDate) {
    showMessage($('purchaseStatus'), 'Bitte Datum auswählen.', 'error');
    return;
  }

  if (!isFinite(amount) || amount <= 0) {
    showMessage($('purchaseStatus'), 'Bitte eine gültige Summe eingeben.', 'error');
    return;
  }

  if (restCents === null) {
    showMessage(
      $('purchaseStatus'),
      'Bitte gültiges Restgeld mit höchstens zwei Nachkommastellen eingeben, z. B. 1,55.',
      'error'
    );
    return;
  }

  $('savePurchaseButton').disabled = true;
  showMessage($('purchaseStatus'), 'Einkauf wird gespeichert…', '');

  let receiptPath = null;
  let purchaseSaved = false;

  try {
    if (file) {
      const fileName = `${Date.now()}-${file.name}`.replace(/[^\w.\-]/g, '_');
      receiptPath = `${userId}/${fileName}`;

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
        purchase_date: purchaseDate,
        amount,
        note,
        receipt_path: receiptPath
      });

    if (error) throw error;
    purchaseSaved = true;

    $('purchaseAmount').value = '';
    $('purchaseNote').value = '';
    $('purchasePhoto').value = '';
    $('photoPreview').classList.add('hidden');
    $('photoPreview').src = '';

    if (restCents > 0) {
      await addRestgeld(restCents, purchaseDate);
    }

    $('restgeldInput').value = '';

    showMessage(
      $('purchaseStatus'),
      restCents > 0 ? 'Einkauf und Restgeld gespeichert.' : 'Einkauf gespeichert.',
      'ok'
    );
  } catch (error) {
    if (purchaseSaved) {
      showMessage(
        $('purchaseStatus'),
        `Einkauf wurde gespeichert, Restgeld aber nicht: ${error.message}. ` +
        'Bitte den Einkauf nicht erneut erfassen.',
        'error'
      );
    } else {
      showMessage($('purchaseStatus'), error.message, 'error');
    }
  } finally {
    $('savePurchaseButton').disabled = false;

    if (purchaseSaved) {
      loadMonth();
      renderSpar();
    }
  }
};

async function loadMonth() {
  if (!currentUser) return;

  const loadId = ++monthLoadId;
  const userId = currentUser.id;
  const start = formatDate(getMonthStart(currentMonth));
  const end = formatDate(getMonthEnd(currentMonth));

  const [settingsResult, purchasesResult, savingsResult] = await Promise.all([
    db
      .from('household_settings')
      .select('monthly_budget')
      .eq('month', start)
      .maybeSingle(),

    db
      .from('purchases')
      .select('id, purchase_date, amount, note, receipt_path')
      .gte('purchase_date', start)
      .lte('purchase_date', end)
      .order('purchase_date', { ascending: true }),

    getGespartCents({ start, end })
      .then(cents => ({ cents, error: null }))
      .catch(error => ({ cents: null, error }))
  ]);

  if (loadId !== monthLoadId || currentUser?.id !== userId) return;

  if (settingsResult.error || purchasesResult.error) {
    const error = settingsResult.error || purchasesResult.error;
    console.error(error);
    showMessage($('budgetStatus'), error.message, 'error');
    $('remainingSummary').textContent = 'Nicht verfügbar';
    $('remainingSummary').className = '';
    return;
  }

  const budget = Number(settingsResult.data?.monthly_budget || 0);
  $('budgetInput').value = budget.toFixed(2).replace('.', ',');

  monthPurchases = purchasesResult.data;
  const total = monthPurchases.reduce(
    (sum, item) => sum + Number(item.amount),
    0
  );

  if (savingsResult.error) {
    console.error(
      'Restgeld für den Monat konnte nicht geladen werden:',
      savingsResult.error
    );
  }

  renderSummary(budget, total, savingsResult.cents);
  renderOverview();
}

function renderSummary(budget, total, savedThisMonthCents) {
  $('budgetSummary').textContent = formatEuro(budget);
  $('spentSummary').textContent = formatEuro(total);

  const remainingSummary = $('remainingSummary');

  if (savedThisMonthCents === null) {
    remainingSummary.textContent = 'Nicht verfügbar';
    remainingSummary.className = '';
    return;
  }

  const remainingCents =
    Math.round(budget * 100) - Math.round(total * 100) - savedThisMonthCents;

  remainingSummary.textContent = formatEuro(remainingCents / 100);
  remainingSummary.className = remainingCents < 0 ? 'negative' : '';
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
  loadSparMovements();

  let query = db
    .from('purchases')
    .select('id, purchase_date, amount, note, receipt_path');

  if ($('entriesMonth').value) {
    const [year, month] = $('entriesMonth').value.split('-').map(Number);
    const first = `${year}-${pad(month)}-01`;
    const last = formatDate(new Date(year, month, 0));
    query = query.gte('purchase_date', first).lte('purchase_date', last);
  }

  const sort = $('entriesSort').value;

  if (sort === 'amount_desc' || sort === 'amount_asc') {
    query = query
      .order('amount', { ascending: sort === 'amount_asc' })
      .order('purchase_date', { ascending: false });
  } else {
    query = query.order('purchase_date', { ascending: sort === 'asc' });
  }

  const { data, error } = await query;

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

    const editButton = el('button', 'Bearbeiten', 'table-button');
    editButton.type = 'button';
    editButton.onclick = () => editEntry(item);

    const deleteButton = el('button', 'Löschen', 'table-button danger');
    deleteButton.type = 'button';
    deleteButton.onclick = () => deleteEntry(item);

    actionCell.append(editButton, deleteButton);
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

async function editEntry(item) {
  const dateInput = prompt('Datum (TT.MM.JJJJ):', formatDateDE(item.purchase_date));
  if (dateInput === null) return;

  const match = dateInput.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);

  if (!match) {
    alert('Bitte das Datum so eingeben: 30.11.2026');
    return;
  }

  const amountInput = prompt(
    'Betrag in €:',
    Number(item.amount).toFixed(2).replace('.', ',')
  );
  if (amountInput === null) return;

  const amount = parseAmount(amountInput);

  if (!isFinite(amount) || amount <= 0) {
    alert('Bitte einen gültigen Betrag größer als 0 eingeben.');
    return;
  }

  const noteInput = prompt('Notiz:', item.note || '');
  if (noteInput === null) return;

  const { error } = await db
    .from('purchases')
    .update({
      purchase_date: `${match[3]}-${pad(match[2])}-${pad(match[1])}`,
      amount,
      note: noteInput.trim()
    })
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

function setSparDisplay(text) {
  document.querySelectorAll('.spar-total').forEach(node => {
    node.textContent = text;
  });
}

async function getGespartCents(month = null) {
  let totalCents = 0;
  let lastId = null;

  while (true) {
    let query = db
      .from('sparschwein')
      .select('id, amount')
      .order('id', { ascending: true })
      .limit(500);

    if (month) {
      query = query
        .eq('kind', 'restgeld')
        .gte('entry_date', month.start)
        .lte('entry_date', month.end);
    }

    if (lastId !== null) query = query.gt('id', lastId);

    const { data, error } = await query;
    if (error) throw error;
    if (!data.length) return totalCents;

    for (const row of data) {
      totalCents += Math.round(Number(row.amount) * 100);
    }

    lastId = data[data.length - 1].id;
  }
}

async function renderSpar() {
  if (!currentUser) return;

  const loadId = ++sparLoadId;

  try {
    const totalCents = await getGespartCents();

    if (loadId === sparLoadId && currentUser) {
      setSparDisplay(formatEuro(totalCents / 100));
    }
  } catch (error) {
    console.error('Sparschwein konnte nicht geladen werden:', error);

    if (loadId === sparLoadId && currentUser) {
      setSparDisplay('Nicht verfügbar');
    }
  }
}

async function addRestgeld(cents, date) {
  const { error } = await db.from('sparschwein').insert({
    amount: cents / 100,
    kind: 'restgeld',
    entry_date: date
  });

  if (error) throw error;
}

async function fetchAllSpar() {
  const rows = [];
  const size = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await db
      .from('sparschwein')
      .select('id, amount, kind, entry_date, note')
      .order('entry_date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + size - 1);

    if (error) throw error;

    rows.push(...data);
    if (data.length < size) break;
    from += size;
  }

  return rows;
}

async function loadSparMovements() {
  if (!currentUser) return;

  const loadId = ++sparHistoryLoadId;
  const status = $('sparHistoryStatus');

  try {
    const all = await fetchAllSpar();
    if (loadId !== sparHistoryLoadId) return;

    let running = 0;
    all.forEach(row => {
      running += Math.round(Number(row.amount) * 100);
      row.balanceCents = running;
    });

    const month = $('entriesMonth').value;
    const kind = $('sparKindFilter').value;
    const sort = $('sparSort').value;

    const rows = all.filter(row =>
      (!month || row.entry_date.startsWith(month)) &&
      (!kind || row.kind === kind)
    );

    rows.sort((a, b) => {
      if (sort === 'amount_desc') return Number(b.amount) - Number(a.amount);
      if (sort === 'amount_asc') return Number(a.amount) - Number(b.amount);

      const cmp = a.entry_date.localeCompare(b.entry_date) || a.id - b.id;
      return sort === 'date_asc' ? cmp : -cmp;
    });

    const inCents = rows
      .filter(r => Number(r.amount) > 0)
      .reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0);

    const outCents = rows
      .filter(r => Number(r.amount) < 0)
      .reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0);

    $('sparHistorySummary').textContent =
      `${rows.length} Buchungen · Eingezahlt ${formatEuro(inCents / 100)} · ` +
      `Entnommen ${formatEuro(Math.abs(outCents) / 100)} · ` +
      `Aktueller Stand ${formatEuro(running / 100)}`;

    const body = $('sparHistoryBody');
    body.replaceChildren();

    if (!rows.length) {
      const row = el('tr');
      const cell = el('td', 'Keine Buchungen gefunden.');
      cell.colSpan = 5;
      row.appendChild(cell);
      body.appendChild(row);
    }

    rows.forEach(item => {
      const row = el('tr');
      row.appendChild(el('td', formatDateDE(item.entry_date)));
      row.appendChild(el('td', sparKindLabels[item.kind] || item.kind));
      row.appendChild(el(
        'td',
        formatEuro(item.amount),
        Number(item.amount) < 0 ? 'negative' : ''
      ));
      row.appendChild(el('td', formatEuro(item.balanceCents / 100)));
      row.appendChild(el('td', item.note || ''));
      body.appendChild(row);
    });

    showMessage(status, '', '');
  } catch (error) {
    if (loadId === sparHistoryLoadId) {
      showMessage(
        status,
        `Verlauf konnte nicht geladen werden: ${error.message}`,
        'error'
      );
    }
  }
}

$('sparKindFilter').onchange = loadSparMovements;
$('sparSort').onchange = loadSparMovements;

async function einzahlen() {
  const button = $('einzahlenButton');
  const input = $('einzahlungBetrag');
  const status = $('einzahlungStatus');

  if (!currentUser || button.disabled) return;

  const cents = parseSparCents(input.value);

  if (cents === null || cents <= 0) {
    showMessage(
      status,
      'Bitte einen gültigen Betrag größer als 0 eingeben, z. B. 5,00.',
      'error'
    );
    return;
  }

  button.disabled = true;
  showMessage(status, 'Einzahlung wird gespeichert…', '');

  try {
    const { error } = await db.from('sparschwein').insert({
      amount: cents / 100,
      kind: 'einzahlung',
      entry_date: formatDate(new Date())
    });

    if (error) throw error;

    input.value = '';
    showMessage(status, `${formatEuro(cents / 100)} eingezahlt.`, 'ok');
    await renderSpar();
  } catch (error) {
    showMessage(status, `Einzahlung fehlgeschlagen: ${error.message}`, 'error');
  } finally {
    button.disabled = false;
  }
}

$('einzahlenButton').addEventListener('click', einzahlen);

async function entnehmen() {
  const button = $('entnehmenButton');

  if (!currentUser || button.disabled) return;

  const userId = currentUser.id;
  const input = $('entnahmeBetrag');
  const text = input.value.trim();
  const enteredCents = text === '' ? null : parseSparCents(text);

  if (text !== '' && (enteredCents === null || enteredCents <= 0)) {
    alert('Bitte einen gültigen Betrag größer als 0 eingeben, z. B. 10,00.');
    return;
  }

  button.disabled = true;

  try {
    const totalCents = await getGespartCents();
    if (currentUser?.id !== userId) return;

    if (totalCents <= 0) {
      alert('Es ist kein positiver Sparschwein-Stand vorhanden.');
      return;
    }

    const withdrawnCents = enteredCents ?? totalCents;

    if (withdrawnCents > totalCents) {
      alert(`Die Entnahme darf den aktuellen Stand von ${formatEuro(totalCents / 100)} nicht überschreiten.`);
      return;
    }

    const remainingCents = totalCents - withdrawnCents;

    if (!confirm(
      `Entnommen: ${formatEuro(withdrawnCents / 100)}.\n` +
      `Neuer Stand: ${formatEuro(remainingCents / 100)}.\n\n` +
      'Entnahme bestätigen?'
    )) return;

    const { error } = await db.from('sparschwein').insert({
      amount: -withdrawnCents / 100,
      kind: 'entnahme',
      entry_date: formatDate(new Date()),
      note: `Entnommen: ${formatEuro(withdrawnCents / 100)}`
    });

    if (error) throw error;

    input.value = '';
    await renderSpar();
    await loadMonth();
  } catch (error) {
    alert(`Entnahme fehlgeschlagen: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

$('entnehmenButton').addEventListener('click', entnehmen);

showTab('budgetSection');
