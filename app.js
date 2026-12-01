const db = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

let currentUser = null;
let currentMonth = new Date();
let purchases = [];

const loginView = document.getElementById('loginView');
const appView = document.getElementById('appView');

const loginEmail = document.getElementById('loginEmail');
const loginPassword = document.getElementById('loginPassword');
const loginButton = document.getElementById('loginButton');
const loginStatus = document.getElementById('loginStatus');

const monthInput = document.getElementById('monthInput');
const budgetInput = document.getElementById('budgetInput');
const saveBudgetButton = document.getElementById('saveBudgetButton');

const purchaseDate = document.getElementById('purchaseDate');
const purchaseAmount = document.getElementById('purchaseAmount');
const purchaseNote = document.getElementById('purchaseNote');
const purchasePhoto = document.getElementById('purchasePhoto');
const photoPreview = document.getElementById('photoPreview');
const savePurchaseButton = document.getElementById('savePurchaseButton');
const purchaseStatus = document.getElementById('purchaseStatus');

const overviewBody = document.getElementById('overviewBody');
const budgetSummary = document.getElementById('budgetSummary');
const spentSummary = document.getElementById('spentSummary');
const remainingSummary = document.getElementById('remainingSummary');

document.getElementById('copyrightYear').textContent = new Date().getFullYear();

purchaseDate.value = formatDate(new Date());
monthInput.value = getMonthValue(currentMonth);

document.getElementById('previousMonth').onclick = () => {
  currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1);
  monthInput.value = getMonthValue(currentMonth);
  loadMonth();
};

document.getElementById('nextMonth').onclick = () => {
  currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
  monthInput.value = getMonthValue(currentMonth);
  loadMonth();
};

monthInput.onchange = () => {
  const [year, month] = monthInput.value.split('-');
  currentMonth = new Date(Number(year), Number(month) - 1, 1);
  loadMonth();
};

document.getElementById('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  loginStatus.textContent = 'Anmeldung läuft…';
  loginStatus.className = 'status';

  const { error } = await db.auth.signInWithPassword({
    email: loginEmail.value.trim(),
    password: loginPassword.value
  });

  if (error) {
    loginStatus.textContent = error.message;
    loginStatus.className = 'status error';
    return;
  }

  loginStatus.textContent = '';
});

document.getElementById('logoutButton').onclick = async () => {
  await db.auth.signOut();
};

saveBudgetButton.onclick = saveBudget;

savePurchaseButton.onclick = savePurchase;

purchasePhoto.onchange = () => {
  const file = purchasePhoto.files[0];

  if (file) {
    photoPreview.src = URL.createObjectURL(file);
    photoPreview.classList.remove('hidden');
  }
};

db.auth.onAuthStateChange((event, session) => {
  currentUser = session?.user || null;
  updateView();

  if (currentUser) {
    loadMonth();
  }
});

function updateView() {
  if (currentUser) {
    loginView.classList.add('hidden');
    appView.classList.remove('hidden');
  } else {
    appView.classList.add('hidden');
    loginView.classList.remove('hidden');
  }
}

function getMonthValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function getMonthStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function getMonthEnd(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseAmount(value) {
  return Number(String(value).replace(',', '.'));
}

function formatEuro(value) {
  return `${Number(value || 0).toFixed(2).replace('.', ',')} €`;
}

async function saveBudget() {
  const budget = parseAmount(budgetInput.value);

  if (!isFinite(budget) || budget < 0) {
    showMessage(purchaseStatus, 'Bitte ein gültiges Budget eingeben.', 'error');
    return;
  }

  const month = formatDate(getMonthStart(currentMonth));

  const { data, error } = await db
    .from('household_settings')
    .upsert({
      month,
      monthly_budget: budget
    }, {
      onConflict: 'month'
    })
    .select();

  if (error) {
    showMessage(purchaseStatus, error.message, 'error');
    return;
  }

  showMessage(purchaseStatus, 'Budget gespeichert.', 'ok');
  loadMonth();
}

async function savePurchase() {
  const amount = parseAmount(purchaseAmount.value);
  const file = purchasePhoto.files[0];

  if (!purchaseDate.value) {
    showMessage(purchaseStatus, 'Bitte Datum auswählen.', 'error');
    return;
  }

  if (!isFinite(amount) || amount <= 0) {
    showMessage(purchaseStatus, 'Bitte eine gültige Summe eingeben.', 'error');
    return;
  }

  savePurchaseButton.disabled = true;
  showMessage(purchaseStatus, 'Einkauf wird gespeichert…', '');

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

      if (error) {
        throw error;
      }
    }

    const { error } = await db
      .from('purchases')
      .insert({
        purchase_date: purchaseDate.value,
        amount,
        note: purchaseNote.value.trim(),
        receipt_path: receiptPath
      });

    if (error) {
      throw error;
    }

    purchaseAmount.value = '';
    purchaseNote.value = '';
    purchasePhoto.value = '';
    photoPreview.classList.add('hidden');
    photoPreview.src = '';

    showMessage(purchaseStatus, 'Einkauf gespeichert.', 'ok');
    loadMonth();

  } catch (error) {
    showMessage(purchaseStatus, error.message, 'error');
  } finally {
    savePurchaseButton.disabled = false;
  }
}

async function loadMonth() {
  const start = formatDate(getMonthStart(currentMonth));
  const end = formatDate(getMonthEnd(currentMonth));

  const settingsResult = await db
    .from('household_settings')
    .select('monthly_budget')
    .eq('month', start)
    .maybeSingle();

  const budget = settingsResult.data?.monthly_budget || 0;
  budgetInput.value = Number(budget).toFixed(2).replace('.', ',');

  const purchasesResult = await db
    .from('purchases')
    .select('id, purchase_date, amount, note, receipt_path')
    .gte('purchase_date', start)
    .lte('purchase_date', end)
    .order('purchase_date', { ascending: true });

  if (purchasesResult.error) {
    console.error(purchasesResult.error);
    return;
  }

  purchases = purchasesResult.data;
  renderOverview(budget);
}

function renderOverview(budget) {
  overviewBody.innerHTML = '';

  const daysInMonth = getMonthEnd(currentMonth).getDate();
  let total = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    const dateValue = formatDate(date);

    const dayPurchases = purchases.filter(item => item.purchase_date === dateValue);
    const dayTotal = dayPurchases.reduce((sum, item) => sum + Number(item.amount), 0);

    total += dayTotal;

    const notes = dayPurchases
      .map(item => item.note)
      .filter(Boolean)
      .join('; ');

    const receiptCount = dayPurchases.filter(item => item.receipt_path).length;

    const row = document.createElement('tr');
    const isComplete = dayTotal > 0 && notes && receiptCount > 0;

    if (!isComplete) {
      row.className = 'incomplete';
    }

    const receiptCell = dayPurchases
      .filter(item => item.receipt_path)
      .map(item => `<a class="receipt-link" href="#" data-path="${item.receipt_path}">Beleg</a>`)
      .join(' ');

    row.innerHTML = `
      <td>${String(day).padStart(2, '0')}.</td>
      <td>${dayTotal > 0 ? formatEuro(dayTotal) : ''}</td>
      <td>${notes || ''}</td>
      <td>${receiptCell || ''}</td>
      <td>${isComplete ? '✅' : '⚠️ Kein Eintrag'}</td>
    `;

    overviewBody.appendChild(row);
  }

  budgetSummary.textContent = formatEuro(budget);
  spentSummary.textContent = formatEuro(total);
  remainingSummary.textContent = formatEuro(budget - total);

  overviewBody.querySelectorAll('.receipt-link').forEach(link => {
    link.onclick = async event => {
      event.preventDefault();

      const path = link.dataset.path;

      const { data, error } = await db.storage
        .from(RECEIPT_BUCKET)
        .createSignedUrl(path, 3600);

      if (error || !data) {
        alert('Beleg konnte nicht geöffnet werden.');
        return;
      }

      window.open(data.signedUrl, '_blank');
    };
  });
}

function showMessage(element, text, type) {
  element.textContent = text;
  element.className = `status ${type}`;
}
