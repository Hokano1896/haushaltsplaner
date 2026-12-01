const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentUser = null;
let currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let monthPurchases = [];
let sparLoadId = 0;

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
  if (className) e.className =
