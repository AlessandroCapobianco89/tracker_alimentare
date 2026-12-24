'use strict';
// ═══ Tracker alimentare — PWA locale (IndexedDB + backup JSON) ═══════════════
// Tutti i totali giornalieri e mensili sono DERIVATI dalle voci: modificare un giorno
// aggiorna automaticamente il mese. Nessun passaggio "notturno".

const APP_VERSION = '1.5';   // tenere allineata a VERSION in sw.js
const MEALS =[['colazione', 'Colazione'], ['pranzo', 'Pranzo'], ['cena', 'Cena'], ['snack', 'Snack']];
const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const MACROS = [['carbo', 'Carbo', 'g'], ['prot', 'Proteine', 'g'], ['fat', 'Grassi', 'g'], ['alc', 'Alcool', 'g'], ['fib', 'Fibre', 'g']];
const KEYS = ['kcal', 'carbo', 'prot', 'fat', 'alc', 'fib'];
const KCAL_PER_KG = 7700;
const DEFAULT_SETTINGS = {
  sex: 'M', weight: 80, height: 175, age: 30,
  stepsTarget: 8000, kcalPerK: 40,
  workouts: [{ name: 'Pesi', kcal: 250, perWeek: 3 }],
  pct: { carbo: 0.5, prot: 0.25, fat: 0.25 },
  deficit: 0, fibMin: 30, alcMax: 0,
};

// ─── utilità ────────────────────────────────────────────────────────────────
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = x => Math.round((Number(x) || 0) * 10) / 10;
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; };
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDate(d); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const daysIn = (y, m) => new Date(y, m, 0).getDate();   // m = 1..12
const dayLabel = iso => new Date(iso + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 2200); }

// ─── persistenza: tutto in memoria, scrittura su IndexedDB ───────────────────
const S = { foods: [], entries: [], days: {}, settings: { ...DEFAULT_SETTINGS }, meta: {}, ui: { tab: 'day', date: today(), month: today().slice(0, 7) } };
let db;
const wrap = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const store = (n, mode = 'readonly') => db.transaction(n, mode).objectStore(n);

async function dbOpen() {
  db = await new Promise((ok, ko) => {
    const r = indexedDB.open('tracker-alimentare', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('foods', { keyPath: 'id' });
      d.createObjectStore('entries', { keyPath: 'id' });
      d.createObjectStore('days', { keyPath: 'date' });
      d.createObjectStore('meta', { keyPath: 'k' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  S.foods = await wrap(store('foods').getAll());
  S.entries = await wrap(store('entries').getAll());
  (await wrap(store('days').getAll())).forEach(d => S.days[d.date] = d);
  (await wrap(store('meta').getAll())).forEach(m => S.meta[m.k] = m.v);
  if (S.meta.settings) S.settings = { ...DEFAULT_SETTINGS, ...S.meta.settings };
}
const put = (n, v) => wrap(store(n, 'readwrite').put(v));
const del = (n, k) => wrap(store(n, 'readwrite').delete(k));
const setMeta = (k, v) => { S.meta[k] = v; return put('meta', { k, v }); };
const saveSettings = () => setMeta('settings', S.settings);

async function replaceAll(data) {
  const tx = db.transaction(['foods', 'entries', 'days', 'meta'], 'readwrite');
  ['foods', 'entries', 'days'].forEach(n => tx.objectStore(n).clear());   // meta resta: chiave Gemini e coda non sono nel backup
  data.foods.forEach(f => tx.objectStore('foods').put(f));
  data.entries.forEach(e => tx.objectStore('entries').put(e));
  data.days.forEach(d => tx.objectStore('days').put(d));
  tx.objectStore('meta').put({ k: 'settings', v: data.settings });
  await new Promise((ok, ko) => { tx.oncomplete = ok; tx.onerror = () => ko(tx.error); });
  S.foods = data.foods; S.entries = data.entries; S.days = {};
  data.days.forEach(d => S.days[d.date] = d);
  S.meta.settings = data.settings;
  S.settings = { ...DEFAULT_SETTINGS, ...data.settings };
}

// ─── calcoli: target e totali ────────────────────────────────────────────────
function targets(s = S.settings) {
  const bmr = Math.round(10 * s.weight + 6.25 * s.height - 5 * s.age + (s.sex === 'F' ? -161 : 5));
  const stepsK = Math.round(s.stepsTarget / 1000 * s.kcalPerK);
  const workK = Math.round(s.workouts.reduce((a, w) => a + w.kcal * w.perWeek / 7, 0));
  const tdee = bmr + stepsK + workK;
  const kcal = tdee + s.deficit;
  return {
    bmr, stepsK, workK, tdee, kcal,
    carbo: Math.round(kcal * s.pct.carbo / 4), prot: Math.round(kcal * s.pct.prot / 4), fat: Math.round(kcal * s.pct.fat / 9),
    alc: s.alcMax, fib: s.fibMin,
  };
}

const entriesOf = date => S.entries.filter(e => e.date === date);

// Totali del giorno. kcalAdj = kcal alimenti − kcal extra dei passi (stessa logica del foglio):
// più passi del target → si "possono" mangiare più kcal, quindi le kcal nette scendono.
// I giorni importati dall'Excel senza voci usano i totali storici (già aggiustati).
function totals(date) {
  const es = entriesOf(date), d = S.days[date] || {};
  const t = { kcal: 0, carbo: 0, prot: 0, fat: 0, alc: 0, fib: 0 };
  let filled = false, kcalAdj = 0;
  if (es.length) {
    es.forEach(e => KEYS.forEach(k => t[k] += e[k] || 0));
    filled = true;
    const steps = d.steps ?? S.settings.stepsTarget;
    kcalAdj = t.kcal - (steps - S.settings.stepsTarget) / 1000 * S.settings.kcalPerK;
  } else if (d.hist) {
    KEYS.forEach(k => t[k] = d.hist[k] || 0);
    filled = t.kcal > 0;
    kcalAdj = t.kcal;
  }
  KEYS.forEach(k => t[k] = r1(t[k]));
  return { ...t, kcalAdj: r1(kcalAdj), filled, steps: d.steps ?? null, weight: d.weight ?? null, hist: !es.length && !!d.hist };
}

function monthStats(y, m) {
  const n = daysIn(y, m), rows = [];
  for (let i = 1; i <= n; i++) { const date = `${y}-${pad(m)}-${pad(i)}`; rows.push({ date, day: i, ...totals(date) }); }
  const f = rows.filter(r => r.filled), tg = targets();
  const avg = k => f.length ? r1(f.reduce((a, r) => a + r[k], 0) / f.length) : null;
  const stepsRows = rows.filter(r => r.steps != null);
  return {
    rows, filled: f.length,
    avg: { kcal: avg('kcalAdj'), carbo: avg('carbo'), prot: avg('prot'), fat: avg('fat'), alc: avg('alc'), fib: avg('fib') },
    steps: stepsRows.length ? Math.round(stepsRows.reduce((a, r) => a + r.steps, 0) / stepsRows.length) : null,
    balance: Math.round(f.reduce((a, r) => a + r.kcalAdj - tg.kcal, 0)),
  };
}

// ─── azioni sui dati ─────────────────────────────────────────────────────────
function setDay(date, patch) {
  const d = { ...(S.days[date] || { date }), ...patch };
  ['steps', 'weight'].forEach(k => { if (d[k] == null) delete d[k]; });
  if (!d.steps && d.steps !== 0 && d.weight == null && !d.hist) { delete S.days[date]; return del('days', date); }
  S.days[date] = d; return put('days', d);
}
const findFood = name => S.foods.find(f => f.name.trim().toLowerCase() === String(name).trim().toLowerCase());
function foodValues(food, grams) {
  const v = {}; KEYS.forEach(k => v[k] = r1((food[k] || 0) * grams / 100)); return v;
}

// ─── viste ───────────────────────────────────────────────────────────────────
let charts = [];
function render() {
  charts.forEach(c => c.destroy()); charts = [];
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.ui.tab));
  $('#app').innerHTML = { day: viewDay, month: viewMonth, foods: viewFoods, settings: viewSettings }[S.ui.tab]();
  if (S.ui.tab === 'month') drawCharts();
}

function progress(label, val, target, unit, limit) {
  const pct = target > 0 ? Math.min(100, val / target * 100) : 0, over = target > 0 && val > target && limit;
  return `<div class="row sp"><span>${label}</span><span class="mut">${Math.round(val)} / ${Math.round(target)} ${unit}</span></div>
    <div class="bar ${over ? 'over' : ''}"><i style="width:${pct}%"></i></div>`;
}

function viewDay() {
  const date = S.ui.date, t = totals(date), tg = targets(), es = entriesOf(date);
  const diff = Math.round(t.kcalAdj - tg.kcal);
  const meals = MEALS.map(([key, label]) => {
    const list = es.filter(e => (e.meal || 'snack') === key), sum = Math.round(list.reduce((a, e) => a + e.kcal, 0));
    return `<div class="card"><div class="meal"><b>${label} <span class="mut">${sum ? sum + ' kcal' : ''}</span></b>
      <button class="pri ico" data-act="add" data-meal="${key}">＋</button></div>
      ${list.map(e => `<div class="entry" data-act="edit" data-id="${e.id}"><span>${esc(e.name)} <span class="mut">${e.grams ? e.grams + ' g' : ''}${e.src === 'ai' ? ' 🤖' : ''}</span></span><b>${Math.round(e.kcal)}</b></div>`).join('')}</div>`;
  }).join('');
  const histNote = t.hist ? `<p class="mut">Giorno importato dall'Excel: solo totali. Aggiungere una voce lo sostituisce con il dettaglio.</p>` : '';
  return `<div class="row sp"><button class="ico" data-act="day" data-n="-1">‹</button>
      <div style="text-align:center"><b>${dayLabel(date)}</b><br><input type="date" value="${date}" data-act-change="pickday" style="width:auto;margin-top:4px"></div>
      <button class="ico" data-act="day" data-n="1">›</button></div>
    <div class="card" style="margin-top:10px">
      <div class="row sp"><div><span class="big">${Math.round(t.kcalAdj)}</span> <span class="mut">/ ${tg.kcal} kcal</span></div>
        <div class="mut" style="text-align:right">${t.filled ? (diff > 0 ? '+' : '') + diff + ' vs target' : 'nessun dato'}</div></div>
      <div class="bar ${t.kcalAdj > tg.kcal ? 'over' : ''}"><i style="width:${Math.min(100, t.kcalAdj / tg.kcal * 100)}%"></i></div>
      ${MACROS.map(([k, l, u]) => progress(l, t[k], tg[k], u, k !== 'fib')).join('')}${histNote}</div>
    <div class="card"><div class="grid">
      <div><label>👟 Passi (target ${S.settings.stepsTarget})</label><input id="steps" type="number" inputmode="numeric" value="${t.steps ?? ''}" placeholder="${S.settings.stepsTarget}"></div>
      <div><label>⚖️ Peso (kg)</label><input id="weight" type="number" inputmode="decimal" step="0.1" value="${t.weight ?? ''}"></div></div></div>
    ${nlCard()}${queueCard()}
    ${meals}
    <div class="row"><button data-act="copyprev">Copia voci dal giorno precedente (${new Date(addDays(date, -1) + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })})</button></div>`;
}

function viewMonth() {
  const [y, m] = S.ui.month.split('-').map(Number), st = monthStats(y, m), tg = targets();
  const kg = st.filled ? (st.balance / KCAL_PER_KG) : 0;
  const yearRows = MESI.map((n, i) => ({ n, i: i + 1, s: monthStats(y, i + 1) })).filter(r => r.s.filled);
  return `<div class="row sp"><button class="ico" data-act="month" data-n="-1">‹</button><b>${MESI[m - 1]} ${y}</b><button class="ico" data-act="month" data-n="1">›</button></div>
    <div class="kpi" style="margin-top:10px">
      <div class="card"><span class="mut">Media kcal</span><b>${st.avg.kcal ?? '—'}</b><span class="mut">target ${tg.kcal}</span></div>
      <div class="card"><span class="mut">Giorni compilati</span><b>${st.filled}</b><span class="mut">su ${daysIn(y, m)}</span></div>
      <div class="card"><span class="mut">Bilancio cumulato</span><b>${st.balance > 0 ? '+' : ''}${st.balance}</b><span class="mut">kcal vs target</span></div>
      <div class="card"><span class="mut">Variazione stimata</span><b>${kg > 0 ? '+' : ''}${kg.toFixed(2)} kg</b><span class="mut">7700 kcal/kg</span></div></div>
    <div class="card"><b>Medie macro</b>${MACROS.map(([k, l, u]) => `<div class="row sp mut"><span>${l}</span><span>${st.avg[k] ?? '—'} / ${tg[k]} ${u}${st.avg[k] != null && tg[k] ? ` · ${Math.round(st.avg[k] / tg[k] * 100)}%` : ''}</span></div>`).join('')}
      <div class="row sp mut"><span>Passi medi</span><span>${st.steps ?? '—'} / ${S.settings.stepsTarget}</span></div></div>
    <div class="card"><b>Calorie al giorno</b><canvas id="c1"></canvas></div>
    <div class="card"><b>Macro (g al giorno)</b><canvas id="c2"></canvas></div>
    <div class="card"><b>Passi</b><canvas id="c3"></canvas></div>
    <div class="card"><b>Peso</b><canvas id="c4"></canvas></div>
    <div class="card"><b>Dettaglio giorni</b><table><tr><th>Gg</th><th>kcal</th><th>C</th><th>P</th><th>G</th><th>Passi</th></tr>
      ${st.rows.filter(r => r.filled || r.steps != null || r.weight != null).map(r => `<tr data-act="goday" data-date="${r.date}"><td>${r.day}</td>
        <td class="${r.kcalAdj > tg.kcal ? 'over' : ''}">${r.filled ? Math.round(r.kcalAdj) : '—'}</td><td>${r.filled ? Math.round(r.carbo) : ''}</td><td>${r.filled ? Math.round(r.prot) : ''}</td><td>${r.filled ? Math.round(r.fat) : ''}</td><td>${r.steps ?? ''}</td></tr>`).join('')}</table></div>
    <div class="card"><b>Confronto mesi ${y}</b><table><tr><th>Mese</th><th>Gg</th><th>kcal</th><th>C</th><th>P</th><th>G</th></tr>
      ${yearRows.map(r => `<tr data-act="gomonth" data-month="${y}-${pad(r.i)}"><td>${r.n.slice(0, 3)}</td><td>${r.s.filled}</td><td>${r.s.avg.kcal}</td><td>${Math.round(r.s.avg.carbo)}</td><td>${Math.round(r.s.avg.prot)}</td><td>${Math.round(r.s.avg.fat)}</td></tr>`).join('') || '<tr><td colspan=6 class="mut">Nessun dato</td></tr>'}</table></div>`;
}

function drawCharts() {
  const [y, m] = S.ui.month.split('-').map(Number), st = monthStats(y, m), tg = targets();
  const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
  Chart.defaults.color = col('--mut'); Chart.defaults.borderColor = col('--line');
  const labels = st.rows.map(r => r.day), mk = (id, cfg) => charts.push(new Chart($(id), { ...cfg, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: cfg.legend } }, spanGaps: true, ...(cfg.options || {}) } }));
  const cal = st.rows.map(r => r.filled ? r.kcalAdj : null);
  mk('#c1', { type: 'bar', data: { labels, datasets: [{ data: cal, backgroundColor: cal.map(v => v > tg.kcal ? col('--warn') : col('--pri')) }, { type: 'line', data: labels.map(() => tg.kcal), borderColor: col('--mut'), borderDash: [5, 4], pointRadius: 0 }] } });
  const ds = (k, label, c) => ({ label, data: st.rows.map(r => r.filled ? r[k] : null), borderColor: c, backgroundColor: c, pointRadius: 2, tension: .25 });
  const tgt = (k, label, c) => ({ type: 'line', label: label + ' (target)', data: labels.map(() => tg[k]), borderColor: c, borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0, fill: false });
  mk('#c2', { type: 'line', data: { labels, datasets: [ds('carbo', 'Carbo', '#d97706'), ds('prot', 'Proteine', '#2563eb'), ds('fat', 'Grassi', '#9333ea'),
    tgt('carbo', 'Carbo', '#d97706'), tgt('prot', 'Proteine', '#2563eb'), tgt('fat', 'Grassi', '#9333ea')] },
    options: { plugins: { legend: { display: true, labels: { filter: i => !i.text.includes('target') } } } } });
  mk('#c3', { type: 'bar', data: { labels, datasets: [{ data: st.rows.map(r => r.steps), backgroundColor: col('--pri') }, { type: 'line', data: labels.map(() => S.settings.stepsTarget), borderColor: col('--mut'), borderDash: [5, 4], pointRadius: 0 }] } });
  mk('#c4', { type: 'line', data: { labels, datasets: [{ data: st.rows.map(r => r.weight), borderColor: col('--pri'), backgroundColor: col('--pri'), pointRadius: 3 }] } });
}

function viewFoods() {
  const q = (S.ui.q || '').toLowerCase(), list = S.foods.filter(f => f.name.toLowerCase().includes(q)).sort((a, b) => (a.cat || '').localeCompare(b.cat || '') || a.name.localeCompare(b.name));
  let cat = null, out = '';
  list.forEach(f => {
    if (f.cat !== cat) { cat = f.cat; out += `<h2>${esc(cat || 'Senza categoria')}</h2>`; }
    out += `<div class="card entry" data-act="editfood" data-id="${f.id}"><span>${esc(f.name)}<br><span class="mut">C ${f.carbo} · P ${f.prot} · G ${f.fat}${f.alc ? ' · A ' + f.alc : ''} · F ${f.fib}</span></span><b>${f.kcal}<span class="mut"> kcal/100g</span></b></div>`;
  });
  return `<div class="row"><input id="fq" type="search" placeholder="Cerca alimento…" value="${esc(S.ui.q || '')}"><button class="pri" data-act="addfood">＋</button></div>
    <p class="mut">${S.foods.length} alimenti${S.foods.length ? '' : ' — importa un backup JSON da Impostazioni o aggiungine uno.'}</p>${out}`;
}

function viewSettings() {
  const s = S.settings, tg = targets(), last = S.meta.lastBackup;
  const stale = !last || (Date.now() - new Date(last)) > 7 * 864e5;
  const fld = (id, label, v, step = 'any') => `<div><label>${label}</label><input id="${id}" type="number" inputmode="decimal" step="${step}" value="${v}"></div>`;
  return `<h2>🎯 Target (oggi ${tg.kcal} kcal)</h2>
    <div class="card"><div class="grid3">
      <div><label>Sesso</label><select id="s_sex"><option ${s.sex === 'M' ? 'selected' : ''}>M</option><option ${s.sex === 'F' ? 'selected' : ''}>F</option></select></div>
      ${fld('s_weight', 'Peso (kg)', s.weight)}${fld('s_height', 'Altezza (cm)', s.height)}${fld('s_age', 'Età', s.age)}
      ${fld('s_stepsTarget', 'Passi target', s.stepsTarget)}${fld('s_kcalPerK', 'kcal/1000 passi', s.kcalPerK)}
      ${fld('s_deficit', 'Deficit(−)/Surplus(+)', s.deficit)}${fld('s_fibMin', 'Fibre min (g)', s.fibMin)}${fld('s_alcMax', 'Alcool max (g)', s.alcMax)}
      ${fld('s_pc', 'Carbo %', Math.round(s.pct.carbo * 100))}${fld('s_pp', 'Proteine %', Math.round(s.pct.prot * 100))}${fld('s_pf', 'Grassi %', Math.round(s.pct.fat * 100))}</div>
      <h2>🏋️ Allenamenti</h2>
      ${s.workouts.map((w, i) => `<div class="grid3"><input data-w="${i}" data-f="name" value="${esc(w.name)}"><input data-w="${i}" data-f="kcal" type="number" value="${w.kcal}" placeholder="kcal"><input data-w="${i}" data-f="perWeek" type="number" value="${w.perWeek}" placeholder="sess./sett."></div>`).join('')}
      <button data-act="addworkout" style="margin-top:8px">＋ allenamento</button>
      <p class="mut">BMR ${tg.bmr} + passi ${tg.stepsK} + allenamenti ${tg.workK} = TDEE ${tg.tdee}.<br>Macro target: C ${tg.carbo} g · P ${tg.prot} g · G ${tg.fat} g.${Math.round((s.pct.carbo + s.pct.prot + s.pct.fat) * 100) !== 100 ? '<br><b style="color:var(--warn)">Le percentuali non sommano 100.</b>' : ''}</p>
      <p class="mut">Il target vale per tutti i giorni (anche passati): cambiandolo, le % storiche si ricalcolano.</p></div>
    ${geminiSettingsCard()}
    <h2>💾 Backup</h2>
    <div class="card"><p class="mut">Ultimo backup: ${last ? new Date(last).toLocaleString('it-IT') : 'mai'} ${stale ? '⚠️' : ''}<br>I dati sono solo su questo telefono: fai un backup ogni tanto.</p>
      <div class="row"><button class="pri" data-act="export">Esporta JSON</button><button data-act="import">Importa JSON</button></div>
      <input id="file" type="file" accept=".json,application/json" hidden></div>
    <p class="mut" style="text-align:center">Versione ${APP_VERSION}</p>`;
}

// ─── dialoghi ────────────────────────────────────────────────────────────────
const dlg = () => $('#dlg');
function openDialog(html) { dlg().innerHTML = html; if (!dlg().open) dlg().showModal(); }
function closeDialog() { if (dlg().open) dlg().close(); }
dlg().addEventListener('click', e => { if (e.target === dlg()) closeDialog(); });

function openEntry(id, meal, prefill) {
  const ex = id ? S.entries.find(e => e.id === id) : null;
  const e = ex || { date: S.ui.date, meal, name: prefill || '', grams: '' };
  const manual = KEYS.map(k => `<div><label>${k === 'kcal' ? 'kcal' : MACROS.find(m => m[0] === k)[1] + ' (g)'}</label><input id="m_${k}" type="number" inputmode="decimal" step="any" value="${ex && ex[k] ? ex[k] : ''}"></div>`).join('');
  openDialog(`<h2 style="margin-top:0">${ex ? 'Modifica voce' : 'Aggiungi voce'}</h2>
    <label>Alimento</label><input id="e_name" autocomplete="off" value="${esc(e.name)}" placeholder="Scrivi per cercare…"><div id="sug"></div>
    <div class="grid"><div><label>Peso (g)</label><input id="e_grams" type="number" inputmode="decimal" step="any" value="${e.grams ?? ''}"></div>
      <div><label>Pasto</label><select id="e_meal">${MEALS.map(([k, l]) => `<option value="${k}" ${(e.meal || 'snack') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <p id="e_prev" class="mut"></p>
    <div id="e_manual" hidden><p class="mut">Alimento non in libreria: inserisci i totali della porzione.</p><div class="grid3">${manual}</div>
      <label><input type="checkbox" id="e_save" checked style="width:auto"> Salva in libreria (valori per 100 g)</label></div>
    <div class="row sp" style="margin-top:14px">${ex ? '<button class="bad" id="e_del">Elimina</button>' : '<span></span>'}<span class="row"><button id="e_cancel">Annulla</button><button class="pri" id="e_ok">Salva</button></span></div>`);

  const name = $('#e_name'), grams = $('#e_grams');
  const upd = () => {
    const f = findFood(name.value), g = num(grams.value);
    $('#e_manual').hidden = !!f || !name.value.trim();
    $('#e_prev').textContent = f && g ? (v => `${Math.round(v.kcal)} kcal · C ${v.carbo} · P ${v.prot} · G ${v.fat}`)(foodValues(f, g)) : '';
  };
  name.addEventListener('input', () => {
    const q = name.value.trim().toLowerCase();
    const m = q.length < 1 ? [] : [...S.foods.filter(f => f.name.toLowerCase().startsWith(q)), ...S.foods.filter(f => !f.name.toLowerCase().startsWith(q) && f.name.toLowerCase().includes(q))].slice(0, 6);
    $('#sug').innerHTML = m.length && !findFood(name.value) ? `<div class="sug">${m.map(f => `<div data-n="${esc(f.name)}">${esc(f.name)} <span class="mut">${f.kcal} kcal/100g</span></div>`).join('')}</div>` : '';
    upd();
  });
  $('#sug').addEventListener('click', ev => { const d = ev.target.closest('[data-n]'); if (d) { name.value = d.dataset.n; $('#sug').innerHTML = ''; upd(); grams.focus(); } });
  grams.addEventListener('input', upd);
  $('#e_cancel').onclick = closeDialog;
  if (ex) $('#e_del').onclick = async () => { S.entries = S.entries.filter(x => x.id !== ex.id); await del('entries', ex.id); closeDialog(); render(); };
  $('#e_ok').onclick = async () => {
    const nm = name.value.trim(), g = num(grams.value), f = findFood(nm);
    if (!nm) return toast('Inserisci l\'alimento');
    const rec = { id: ex ? ex.id : uid(), date: e.date, meal: $('#e_meal').value, name: f ? f.name : nm, grams: g };
    if (f) {
      if (!g || g <= 0) return toast('Inserisci il peso');
      Object.assign(rec, foodValues(f, g), { foodId: f.id });
    } else {
      KEYS.forEach(k => rec[k] = num($('#m_' + k).value) || 0);
      if (!(rec.kcal > 0)) return toast('Inserisci le kcal');
      if ($('#e_save').checked) {
        const base = g > 0 ? g : 100, per = x => r1(x * 100 / base);
        const nf = { id: uid(), name: nm, cat: '📥 Nuovi alimenti', note: 'auto' };
        KEYS.forEach(k => nf[k] = per(rec[k]));
        S.foods.push(nf); await put('foods', nf); rec.foodId = nf.id;
      }
    }
    S.entries = S.entries.filter(x => x.id !== rec.id).concat(rec);
    await put('entries', rec); closeDialog(); render();
  };
  upd(); if (!ex) name.focus();
}

function openFood(id) {
  const ex = id ? S.foods.find(f => f.id === id) : null, f = ex || { name: '', cat: '', kcal: '', carbo: 0, prot: 0, fat: 0, alc: 0, fib: 0 };
  const cats = [...new Set(S.foods.map(x => x.cat).filter(Boolean))];
  const fld = (k, l) => `<div><label>${l}</label><input id="f_${k}" type="number" inputmode="decimal" step="any" value="${f[k] ?? ''}"></div>`;
  openDialog(`<h2 style="margin-top:0">${ex ? 'Modifica alimento' : 'Nuovo alimento'}</h2>
    <label>Nome</label><input id="f_name" value="${esc(f.name)}">
    <label>Categoria</label><input id="f_cat" list="cats" value="${esc(f.cat)}"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <p class="mut">Valori per 100 g</p><div class="grid3">${fld('kcal', 'kcal')}${fld('carbo', 'Carbo')}${fld('prot', 'Proteine')}${fld('fat', 'Grassi')}${fld('alc', 'Alcool')}${fld('fib', 'Fibre')}</div>
    <div class="grid"><div>${fld('piece', 'Peso di 1 pezzo (g, opz.)')}</div></div>
    <p class="mut">Le voci già registrate non cambiano: mantengono i valori del momento.</p>
    <div class="row sp" style="margin-top:14px">${ex ? '<button class="bad" id="f_del">Elimina</button>' : '<span></span>'}<span class="row"><button id="f_cancel">Annulla</button><button class="pri" id="f_ok">Salva</button></span></div>`);
  $('#f_cancel').onclick = closeDialog;
  if (ex) $('#f_del').onclick = async () => { if (!confirm('Eliminare l\'alimento? Le voci registrate restano.')) return; S.foods = S.foods.filter(x => x.id !== ex.id); await del('foods', ex.id); closeDialog(); render(); };
  $('#f_ok').onclick = async () => {
    const nm = $('#f_name').value.trim(); if (!nm) return toast('Inserisci il nome');
    const dup = findFood(nm); if (dup && (!ex || dup.id !== ex.id)) return toast('Esiste già');
    const rec = { id: ex ? ex.id : uid(), name: nm, cat: $('#f_cat').value.trim(), note: f.note || '' };
    KEYS.forEach(k => rec[k] = num($('#f_' + k).value) || 0);
    const piece = num($('#f_piece').value); if (piece > 0) rec.piece = piece;   // "2 uova" → 2 × peso del pezzo
    S.foods = S.foods.filter(x => x.id !== rec.id).concat(rec); await put('foods', rec); closeDialog(); render();
  };
}

// ─── backup JSON ─────────────────────────────────────────────────────────────
async function exportBackup() {
  const data = { app: 'tracker-alimentare', version: 1, exported: new Date().toISOString(), settings: S.settings, foods: S.foods, entries: S.entries, days: Object.values(S.days) };
  const file = new File([JSON.stringify(data, null, 1)], `tracker-backup-${today()}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Backup tracker' });
    else throw 0;
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); URL.revokeObjectURL(a.href);
  }
  await setMeta('lastBackup', new Date().toISOString()); toast('Backup esportato'); render();
}
async function importBackup(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'tracker-alimentare' || !Array.isArray(d.foods) || !Array.isArray(d.entries) || !Array.isArray(d.days)) throw new Error('formato');
    if (!confirm(`Sostituire TUTTI i dati attuali con il backup?\n${d.foods.length} alimenti, ${d.entries.length} voci, ${d.days.length} giorni.`)) return;
    await replaceAll(d); toast('Backup importato'); render();
  } catch (err) { toast('File non valido'); }
}

// ─── eventi ──────────────────────────────────────────────────────────────────
const actions = {
  tab: d => { S.ui.tab = d.tab; render(); },
  day: d => { S.ui.date = addDays(S.ui.date, +d.n); render(); },
  goday: d => { S.ui.date = d.date; S.ui.tab = 'day'; render(); },
  month: d => { const [y, m] = S.ui.month.split('-').map(Number), dt = new Date(y, m - 1 + +d.n, 1); S.ui.month = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`; render(); },
  gomonth: d => { S.ui.month = d.month; render(); },
  add: d => openEntry(null, d.meal),
  edit: d => openEntry(d.id),
  addfood: () => openFood(null),
  editfood: d => openFood(d.id),
  copyprev: async () => {
    // dal giorno PRECEDENTE a quello visualizzato → sul giorno visualizzato
    const from = addDays(S.ui.date, -1), prev = entriesOf(from), short = d => new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
    if (!prev.length) return toast(`Il ${short(from)} non ha voci`);
    for (const e of prev) { const c = { ...e, id: uid(), date: S.ui.date }; S.entries.push(c); await put('entries', c); }
    toast(`${prev.length} voci copiate dal ${short(from)}`);
    render();
  },
  addworkout: async () => { S.settings.workouts.push({ name: 'Nuovo', kcal: 200, perWeek: 1 }); await saveSettings(); render(); },
  mic: toggleMic,
  nladd: () => { const v = $('#nltext').value.trim(); if (v) addNatural(v); },
  qretry: async d => { const j = S.meta.queue.find(x => x.id === d.id); if (!j) return; j.status = 'pending'; j.nextTry = 0; await saveQueue(); render(); processQueue(j.id).then(render); },
  qdel: async d => { S.meta.queue = S.meta.queue.filter(x => x.id !== d.id); await saveQueue(); render(); },
  qmanual: async d => { const j = S.meta.queue.find(x => x.id === d.id); if (!j) return; S.meta.queue = S.meta.queue.filter(x => x.id !== d.id); await saveQueue(); S.ui.date = j.date; render(); openEntry(null, j.meal, j.text); },
  export: exportBackup,
  import: () => $('#file').click(),
};
document.addEventListener('click', e => { const t = e.target.closest('[data-act]'); if (t && actions[t.dataset.act]) actions[t.dataset.act](t.dataset); });

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.actChange === 'pickday') { if (t.value) { S.ui.date = t.value; render(); } return; }
  if (t.id === 'steps' || t.id === 'weight') { await setDay(S.ui.date, { date: S.ui.date, [t.id]: num(t.value) }); render(); return; }
  if (t.id === 'file') { if (t.files[0]) await importBackup(t.files[0]); t.value = ''; return; }
  if (t.dataset.w != null) { const w = S.settings.workouts[+t.dataset.w], f = t.dataset.f; if (f === 'name') w.name = t.value; else w[f] = num(t.value) || 0; if (f !== 'name' && !w.kcal && !w.perWeek) S.settings.workouts.splice(+t.dataset.w, 1); await saveSettings(); render(); return; }
  if (t.id === 'g_key' || t.id === 'g_model') {
    const g = { ...(S.meta.gemini || {}) };
    if (t.id === 'g_key') g.key = t.value.trim(); else g.model = t.value.trim() || GEMINI_DEFAULT_MODEL;
    await setMeta('gemini', g);
    if (g.key) { (S.meta.queue || []).filter(j => j.status === 'nokey').forEach(j => { j.status = 'pending'; j.nextTry = 0; }); await saveQueue(); processQueue(); }
    toast('Salvato'); return;
  }
  if (t.id && t.id.startsWith('s_')) {
    const s = S.settings, v = t.id === 's_sex' ? t.value : num(t.value), k = t.id.slice(2);
    if (v === null) return;
    if (k === 'pc') s.pct.carbo = v / 100; else if (k === 'pp') s.pct.prot = v / 100; else if (k === 'pf') s.pct.fat = v / 100; else s[k] = v;
    await saveSettings(); render();
  }
});
document.addEventListener('input', e => { if (e.target.id === 'fq') { S.ui.q = e.target.value; const p = e.target.selectionStart; render(); const el = $('#fq'); el.focus(); el.setSelectionRange(p, p); } });

// ─── avvio ───────────────────────────────────────────────────────────────────
(async function init() {
  await dbOpen();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!S.foods.length && !S.entries.length) S.ui.tab = 'settings';   // primo avvio: invita a importare il backup
  render();
  // Tentativi Gemini: ogni 20 s, e subito quando l'app torna in primo piano o la rete ritorna.
  setInterval(() => { if (!document.hidden) processQueue(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) processQueue(); });
  window.addEventListener('online', () => processQueue());
  processQueue();
})();
