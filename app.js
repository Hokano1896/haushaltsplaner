const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentUser = null;
let currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let monthPurchases = [];
let sparLoadId = 0;
let monthLoadId = 0;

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
