'use strict';
// ═══ Tracker alimentare — PWA locale (IndexedDB + backup JSON) ═══════════════
// Tutti i totali giornalieri e di periodo sono DERIVATI dalle voci: modificare un giorno
// aggiorna automaticamente Analisi. Nessun passaggio "notturno".
// File: i18n.js (stringhe/locale) · nl.js (testo libero, voce, Gemini) · analysis.js (Analisi, grafici, calendario)

const APP_VERSION = '2.6';   // tenere allineata a VERSION in sw.js
const MEALS = ['colazione', 'pranzo', 'cena', 'snack'];          // id salvati nei dati: NON tradurli, si traducono solo le etichette
const MEAL_ICON = { colazione: '☕', pranzo: '🍝', cena: '🌙', snack: '🍎' };
const MACROS = [['carbo', null, 'g'], ['prot', null, 'g'], ['fat', null, 'g'], ['alc', null, 'g'], ['fib', null, 'g']];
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
const mealLabel = id => t('meal_' + id);
let toastTimer;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2600); }

// ─── persistenza: tutto in memoria, scrittura su IndexedDB ───────────────────
const S = { foods: [], entries: [], days: {}, settings: { ...DEFAULT_SETTINGS }, meta: {}, ui: { tab: 'day', date: today(), an: { mode: 'month', anchor: today() } } };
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

// Preferenze UI (lingua, sezioni aperte/chiuse): in meta, fuori dal backup, sopravvivono all'import.
const prefs = () => S.meta.prefs || {};
const setPref = (k, v) => setMeta('prefs', { ...prefs(), [k]: v });
const isOpen = (key, dflt) => (prefs().open || {})[key] ?? dflt;
const setOpen = (key, v) => setPref('open', { ...(prefs().open || {}), [key]: v });

async function replaceAll(data) {
  const tx = db.transaction(['foods', 'entries', 'days', 'meta'], 'readwrite');
  ['foods', 'entries', 'days'].forEach(n => tx.objectStore(n).clear());   // meta resta: chiave Gemini, coda e preferenze non sono nel backup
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
  const tot = { kcal: 0, carbo: 0, prot: 0, fat: 0, alc: 0, fib: 0 };
  let filled = false, kcalAdj = 0;
  if (es.length) {
    es.forEach(e => KEYS.forEach(k => tot[k] += e[k] || 0));
    filled = true;
    const steps = d.steps ?? S.settings.stepsTarget;
    kcalAdj = tot.kcal - (steps - S.settings.stepsTarget) / 1000 * S.settings.kcalPerK;
  } else if (d.hist) {
    KEYS.forEach(k => tot[k] = d.hist[k] || 0);
    filled = tot.kcal > 0;
    kcalAdj = tot.kcal;
  }
  KEYS.forEach(k => tot[k] = r1(tot[k]));
  return { ...tot, kcalAdj: r1(kcalAdj), filled, steps: d.steps ?? null, weight: d.weight ?? null, hist: !es.length && !!d.hist };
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

// ─── componenti UI riusabili ─────────────────────────────────────────────────
// Sezione espandibile. Il titolo/riepilogo restano visibili anche da chiusa; lo stato aperto/chiuso
// scelto dall'utente è salvato (prefs.open), finché non sceglie niente vale il default `dflt`.
function acc(key, dflt, title, summary, body, action = '', force) {
  const open = force ?? isOpen(key, dflt);
  return `<section class="acc ${open ? 'open' : ''}" data-acc="${esc(key)}">
    <div class="acc-head"><button class="acc-toggle" data-act="acc" data-key="${esc(key)}" aria-expanded="${open}">
      <span class="chev" aria-hidden="true">▸</span><span class="acc-title">${title}</span><span class="acc-sum">${summary}</span></button>${action}</div>
    <div class="acc-body">${body}</div></section>`;
}
const empty = (icon, title, hint, cta = '') => `<div class="empty"><div class="empty-ico" aria-hidden="true">${icon}</div><b>${title}</b><p class="mut">${hint}</p>${cta}</div>`;
const skeleton = () => '<div class="skel"><i></i><i></i><i class="short"></i><i></i></div>';

function progress(label, val, target, unit, limit) {
  const pct = target > 0 ? Math.min(100, val / target * 100) : 0, over = target > 0 && val > target && limit;
  return `<div class="row sp"><span>${label}</span><span class="mut">${fmtN(val)} / ${fmtN(target)} ${unit}</span></div>
    <div class="bar ${over ? 'over' : ''}"><i style="width:${pct}%"></i></div>`;
}

// ─── viste ───────────────────────────────────────────────────────────────────
let charts = [];
function applyStatic() {
  document.querySelectorAll('[data-i]').forEach(el => el.textContent = t(el.dataset.i));
  document.querySelectorAll('[data-ia]').forEach(el => el.setAttribute('aria-label', t(el.dataset.ia)));
  document.title = t('app_title');
}
function render() {
  charts.forEach(c => c.destroy()); charts = [];
  document.querySelectorAll('nav button').forEach(b => { const on = b.dataset.tab === S.ui.tab; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  applyStatic();
  $('#app').innerHTML = { day: viewDay, analysis: viewAnalysis, foods: viewFoods, settings: viewSettings }[S.ui.tab]();
  if (S.ui.tab === 'analysis') drawAnalysis();
}

function viewDay() {
  const date = S.ui.date, tt = totals(date), tg = targets(), es = entriesOf(date);
  const diff = Math.round(tt.kcalAdj - tg.kcal), rel = diffDaysFromToday(date);
  const relLabel = rel === 0 ? t('today') : rel === -1 ? t('yesterday') : rel === 1 ? t('tomorrow') : '';
  const meals = MEALS.map(key => {
    const list = es.filter(e => (e.meal || 'snack') === key), sum = list.reduce((a, e) => a + e.kcal, 0), n = list.length;
    const body = n ? list.map(e => `<button class="entry" data-act="edit" data-id="${e.id}"><span>${esc(e.name)} <span class="mut">${e.grams ? fmtN(e.grams, 1) + ' g' : ''}${e.src === 'ai' ? ' 🤖' : ''}${e.via === 'alexa' ? ' 🗣️' : ''}</span></span><b>${fmtN(e.kcal)}</b></button>`).join('')
      : `<p class="mut pad">${t('meal_empty')}</p>`;
    return acc('m:' + key, n > 0, `${MEAL_ICON[key]} ${mealLabel(key)}`, n ? `${t(n === 1 ? 'n_items_1' : 'n_items_n', { n })} · ${fmtN(sum)} kcal` : '', body,
      `<button class="pri ico" data-act="add" data-meal="${key}" aria-label="${t('add_to', { meal: mealLabel(key) })}">＋</button>`);
  }).join('');
  const bodySum = [tt.steps != null ? `${fmtN(tt.steps)} ${t('steps_lc')}` : '', tt.weight != null ? `${fmtN(tt.weight, 1)} kg` : ''].filter(Boolean).join(' · ') || t('not_set');
  const bodyForm = `<div class="grid"><div><label for="steps">${t('steps')} (${t('target')} ${fmtN(S.settings.stepsTarget)})</label><input id="steps" type="number" inputmode="numeric" value="${tt.steps ?? ''}" placeholder="${S.settings.stepsTarget}"></div>
      <div><label for="weight">${t('weight')} (kg)</label><input id="weight" type="number" inputmode="decimal" step="0.1" value="${tt.weight ?? ''}"></div></div>`;
  const mini = k => { const tgv = tg[k], pct = tgv > 0 ? Math.min(100, tt[k] / tgv * 100) : 0;
    return `<div><div class="row sp"><span>${t('m_' + k)}</span><span class="mut">${fmtN(tt[k])}/${fmtN(tgv)}</span></div><div class="bar ${k !== 'fib' && tgv > 0 && tt[k] > tgv ? 'over' : ''}"><i style="width:${pct}%"></i></div></div>`; };
  return `<div class="datenav"><button class="ico" data-act="day" data-n="-1" aria-label="${t('prev_day')}">‹</button>
      <label class="datebtn"><b>${cap(fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</b><span class="mut">${relLabel || t('pick_date')}</span>
        <input type="date" value="${date}" data-act-change="pickday" aria-label="${t('pick_date')}"></label>
      <button class="ico" data-act="day" data-n="1" aria-label="${t('next_day')}">›</button></div>
    <div class="card hero">
      <div class="row sp"><div><span class="big">${fmtN(tt.kcalAdj)}</span> <span class="mut">/ ${fmtN(tg.kcal)} kcal</span></div>
        <span class="chip ${tt.filled ? (diff > 0 ? 'warn' : 'ok') : ''}">${tt.filled ? (diff > 0 ? '+' : '') + fmtN(diff) + ' ' + t('vs_target') : t('no_data')}</span></div>
      <div class="bar ${tt.kcalAdj > tg.kcal ? 'over' : ''}"><i style="width:${Math.min(100, tt.kcalAdj / tg.kcal * 100)}%"></i></div>
      <div class="macros4">${['carbo', 'prot', 'fat', 'fib'].map(mini).join('')}</div>
      ${tt.alc > 0 ? `<p class="mut" style="margin:8px 0 0">${t('m_alc')}: ${fmtN(tt.alc, 1)} g</p>` : ''}
      ${tt.hist ? `<p class="mut" style="margin:8px 0 0">${t('hist_note')}</p>` : ''}</div>
    ${nlCard()}${queueCard()}${meals}
    ${acc('d:body', false, `👟 ${t('steps_weight')}`, bodySum, bodyForm)}
    <div class="row" style="margin-top:6px"><button class="ghost" data-act="copyprev">${t('copy_prev', { date: fmtDate(addDays(date, -1), { day: 'numeric', month: 'short' }) })}</button></div>`;
}
const diffDaysFromToday = iso => Math.round((new Date(iso + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5);

function viewFoods() {
  const q = (S.ui.q || '').trim().toLowerCase();
  const catKey = c => (c || '').replace(/[^\p{L}\p{N} ]/gu, '').trim();       // ordina per nome, ignorando le emoji iniziali
  const list = S.foods.filter(f => f.name.toLowerCase().includes(q)).sort((a, b) => catKey(a.cat).localeCompare(catKey(b.cat), loc()) || a.name.localeCompare(b.name, loc()));
  const groups = [];
  list.forEach(f => { const g = groups[groups.length - 1]; if (g && g.cat === (f.cat || '')) g.items.push(f); else groups.push({ cat: f.cat || '', items: [f] }); });
  const out = groups.map(g => acc('c:' + g.cat, false, esc(g.cat || t('no_cat')), t(g.items.length === 1 ? 'n_items_1' : 'n_items_n', { n: g.items.length }),
    g.items.map(f => `<button class="entry" data-act="editfood" data-id="${f.id}"><span>${esc(f.name)}<br><span class="mut">${t('ab_carbo')} ${fmtN(f.carbo, 1)} · ${t('ab_prot')} ${fmtN(f.prot, 1)} · ${t('ab_fat')} ${fmtN(f.fat, 1)}${f.alc ? ` · ${t('ab_alc')} ${fmtN(f.alc, 1)}` : ''} · ${t('ab_fib')} ${fmtN(f.fib, 1)}</span></span><b>${fmtN(f.kcal)}<span class="mut"> kcal/100 g</span></b></button>`).join(''),
    '', q ? true : undefined)).join('');   // durante la ricerca le categorie con risultati sono aperte
  const body = !S.foods.length ? empty('📚', t('foods_empty'), t('foods_empty_hint'), `<div class="row"><button class="pri" data-act="addfood">${t('add_food')}</button><button data-act="tab" data-tab="settings">${t('nav_settings')}</button></div>`)
    : !list.length ? empty('🔎', t('foods_none'), t('foods_none_hint')) : out;
  return `<div class="row"><input id="fq" type="search" placeholder="${t('search_food')}" aria-label="${t('search_food')}" value="${esc(S.ui.q || '')}"><button class="pri ico" data-act="addfood" aria-label="${t('add_food')}">＋</button></div>
    <p class="mut">${t('n_foods', { n: S.foods.length })}</p>${body}`;
}

function viewSettings() {
  const s = S.settings, tg = targets(), last = S.meta.lastBackup, lang = LANG;
  const stale = !last || (Date.now() - new Date(last)) > 7 * 864e5;
  const fld = (id, label, v, step = 'any') => `<div><label for="${id}">${label}</label><input id="${id}" type="number" inputmode="decimal" step="${step}" value="${v}"></div>`;
  const pctSum = Math.round((s.pct.carbo + s.pct.prot + s.pct.fat) * 100);
  const target = `<div class="grid3">
      <div><label for="s_sex">${t('sex')}</label><select id="s_sex"><option value="M" ${s.sex === 'M' ? 'selected' : ''}>${t('sex_m')}</option><option value="F" ${s.sex === 'F' ? 'selected' : ''}>${t('sex_f')}</option></select></div>
      ${fld('s_weight', t('weight') + ' (kg)', s.weight)}${fld('s_height', t('height'), s.height)}${fld('s_age', t('age'), s.age)}
      ${fld('s_stepsTarget', t('steps_target'), s.stepsTarget)}${fld('s_kcalPerK', t('kcal_per_k'), s.kcalPerK)}
      ${fld('s_deficit', t('deficit'), s.deficit)}${fld('s_fibMin', t('fib_min'), s.fibMin)}${fld('s_alcMax', t('alc_max'), s.alcMax)}
      ${fld('s_pc', t('m_carbo') + ' %', Math.round(s.pct.carbo * 100))}${fld('s_pp', t('m_prot') + ' %', Math.round(s.pct.prot * 100))}${fld('s_pf', t('m_fat') + ' %', Math.round(s.pct.fat * 100))}</div>
    <h3>🏋️ ${t('workouts')}</h3>
    ${s.workouts.map((w, i) => `<div class="grid3"><input data-w="${i}" data-f="name" value="${esc(w.name)}" aria-label="${t('name')}"><input data-w="${i}" data-f="kcal" type="number" inputmode="decimal" value="${w.kcal}" placeholder="kcal" aria-label="kcal"><input data-w="${i}" data-f="perWeek" type="number" inputmode="decimal" value="${w.perWeek}" placeholder="${t('sessions_wk')}" aria-label="${t('sessions_wk')}"></div>`).join('')}
    <button data-act="addworkout" style="margin-top:8px">＋ ${t('workout')}</button>
    <p class="mut">${t('tdee_line', { bmr: tg.bmr, steps: tg.stepsK, work: tg.workK, tdee: tg.tdee })}<br>${t('macro_line', { c: tg.carbo, p: tg.prot, f: tg.fat })}${pctSum !== 100 ? `<br><b class="warnt">${t('pct_warn')}</b>` : ''}</p>
    <p class="mut">${t('target_note')}</p>`;
  const backup = `<p class="mut">${t('last_backup')}: ${last ? new Date(last).toLocaleString(loc()) : t('never')} ${stale ? '⚠️' : ''}<br>${t('backup_note')}</p>
    <div class="row"><button class="pri" data-act="export">${t('export_json')}</button><button data-act="import">${t('import_json')}</button></div>
    <input id="file" type="file" accept=".json,application/json" hidden>`;
  return `<div class="card"><label for="lang" style="margin-top:0">🌐 ${t('language')}</label>
      <select id="lang"><option value="it" ${lang === 'it' ? 'selected' : ''}>Italiano</option><option value="en" ${lang === 'en' ? 'selected' : ''}>English</option></select></div>
    ${acc('s:backup', true, `💾 ${t('backup')}`, stale ? '⚠️' : '✓', backup)}
    ${acc('s:target', false, `🎯 ${t('target')}`, `${fmtN(tg.kcal)} kcal`, target)}
    ${inboxSettingsCard()}
    ${geminiSettingsCard()}
    <p class="mut" style="text-align:center">${t('version')} ${APP_VERSION}</p>`;
}

// ─── dialoghi ────────────────────────────────────────────────────────────────
const dlg = () => $('#dlg');
function openDialog(html) { dlg().innerHTML = html; if (!dlg().open) dlg().showModal(); }
function closeDialog() { if (dlg().open) dlg().close(); }
dlg().addEventListener('click', e => { if (e.target === dlg()) closeDialog(); });

function openEntry(id, meal, prefill) {
  const ex = id ? S.entries.find(e => e.id === id) : null;
  const e = ex || { date: S.ui.date, meal, name: prefill || '', grams: '' };
  const manual = KEYS.map(k => `<div><label for="m_${k}">${k === 'kcal' ? 'kcal' : t('m_' + k) + ' (g)'}</label><input id="m_${k}" type="number" inputmode="decimal" step="any" value="${ex && ex[k] ? ex[k] : ''}"></div>`).join('');
  openDialog(`<h2 style="margin-top:0">${ex ? t('edit_entry') : t('add_entry')}</h2>
    <label for="e_name">${t('food')}</label><input id="e_name" autocomplete="off" value="${esc(e.name)}" placeholder="${t('type_to_search')}"><div id="sug"></div>
    <div class="grid"><div><label for="e_grams">${t('weight_g')}</label><input id="e_grams" type="number" inputmode="decimal" step="any" value="${e.grams ?? ''}"></div>
      <div><label for="e_meal">${t('meal')}</label><select id="e_meal">${MEALS.map(k => `<option value="${k}" ${(e.meal || 'snack') === k ? 'selected' : ''}>${mealLabel(k)}</option>`).join('')}</select></div></div>
    <p id="e_prev" class="mut"></p>
    <div id="e_manual" hidden><p class="mut">${t('not_in_library')}</p><div class="grid3">${manual}</div>
      <label class="check"><input type="checkbox" id="e_save" checked> ${t('save_to_library')}</label></div>
    <div class="row sp" style="margin-top:14px">${ex ? `<button class="bad" id="e_del">${t('delete')}</button>` : '<span></span>'}<span class="row"><button id="e_cancel">${t('cancel')}</button><button class="pri" id="e_ok">${t('save')}</button></span></div>`);

  const name = $('#e_name'), grams = $('#e_grams');
  const upd = () => {
    const f = findFood(name.value), g = num(grams.value);
    $('#e_manual').hidden = !!f || !name.value.trim();
    $('#e_prev').textContent = f && g ? (v => `${fmtN(v.kcal)} kcal · ${t('ab_carbo')} ${fmtN(v.carbo, 1)} · ${t('ab_prot')} ${fmtN(v.prot, 1)} · ${t('ab_fat')} ${fmtN(v.fat, 1)}`)(foodValues(f, g)) : '';
  };
  name.addEventListener('input', () => {
    const q = name.value.trim().toLowerCase();
    const m = q.length < 1 ? [] : [...S.foods.filter(f => f.name.toLowerCase().startsWith(q)), ...S.foods.filter(f => !f.name.toLowerCase().startsWith(q) && f.name.toLowerCase().includes(q))].slice(0, 6);
    $('#sug').innerHTML = m.length && !findFood(name.value) ? `<div class="sug">${m.map(f => `<button data-n="${esc(f.name)}">${esc(f.name)} <span class="mut">${fmtN(f.kcal)} kcal/100 g</span></button>`).join('')}</div>` : '';
    upd();
  });
  $('#sug').addEventListener('click', ev => { const d = ev.target.closest('[data-n]'); if (d) { name.value = d.dataset.n; $('#sug').innerHTML = ''; upd(); grams.focus(); } });
  grams.addEventListener('input', upd);
  $('#e_cancel').onclick = closeDialog;
  if (ex) $('#e_del').onclick = async () => { S.entries = S.entries.filter(x => x.id !== ex.id); await del('entries', ex.id); closeDialog(); render(); };
  $('#e_ok').onclick = async () => {
    const nm = name.value.trim(), g = num(grams.value), f = findFood(nm);
    if (!nm) return toast(t('err_food'));
    const rec = { id: ex ? ex.id : uid(), date: e.date, meal: $('#e_meal').value, name: f ? f.name : nm, grams: g };
    if (ex && ex.src) rec.src = ex.src;
    if (ex && ex.via) rec.via = ex.via;
    if (f) {
      if (!g || g <= 0) return toast(t('err_weight'));
      Object.assign(rec, foodValues(f, g), { foodId: f.id });
    } else {
      KEYS.forEach(k => rec[k] = num($('#m_' + k).value) || 0);
      if (!(rec.kcal > 0)) return toast(t('err_kcal'));
      if ($('#e_save').checked) {
        const base = g > 0 ? g : 100, per = x => r1(x * 100 / base);
        const nf = { id: uid(), name: nm, cat: t('cat_new'), note: 'auto' };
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
  const fld = (k, l) => `<div><label for="f_${k}">${l}</label><input id="f_${k}" type="number" inputmode="decimal" step="any" value="${f[k] ?? ''}"></div>`;
  openDialog(`<h2 style="margin-top:0">${ex ? t('edit_food') : t('new_food')}</h2>
    <label for="f_name">${t('name')}</label><input id="f_name" value="${esc(f.name)}">
    <label for="f_cat">${t('category')}</label><input id="f_cat" list="cats" value="${esc(f.cat)}"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <p class="mut">${t('per_100')}</p><div class="grid3">${fld('kcal', 'kcal')}${fld('carbo', t('m_carbo'))}${fld('prot', t('m_prot'))}${fld('fat', t('m_fat'))}${fld('alc', t('m_alc'))}${fld('fib', t('m_fib'))}</div>
    <div class="grid"><div>${fld('piece', t('piece_weight'))}</div></div>
    <p class="mut">${t('food_note')}</p>
    <div class="row sp" style="margin-top:14px">${ex ? `<button class="bad" id="f_del">${t('delete')}</button>` : '<span></span>'}<span class="row"><button id="f_cancel">${t('cancel')}</button><button class="pri" id="f_ok">${t('save')}</button></span></div>`);
  $('#f_cancel').onclick = closeDialog;
  if (ex) $('#f_del').onclick = async () => { if (!confirm(t('confirm_del_food'))) return; S.foods = S.foods.filter(x => x.id !== ex.id); await del('foods', ex.id); closeDialog(); render(); };
  $('#f_ok').onclick = async () => {
    const nm = $('#f_name').value.trim(); if (!nm) return toast(t('err_name'));
    const dup = findFood(nm); if (dup && (!ex || dup.id !== ex.id)) return toast(t('err_exists'));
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
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: t('backup_title') });
    else throw 0;
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); URL.revokeObjectURL(a.href);
  }
  await setMeta('lastBackup', new Date().toISOString()); toast(t('backup_exported')); render();
}
async function importBackup(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'tracker-alimentare' || !Array.isArray(d.foods) || !Array.isArray(d.entries) || !Array.isArray(d.days)) throw new Error('formato');
    if (!confirm(t('confirm_import', { f: d.foods.length, e: d.entries.length, d: d.days.length }))) return;
    await replaceAll(d); toast(t('backup_imported')); render();
  } catch (err) { toast(t('err_file')); }
}

// ─── eventi ──────────────────────────────────────────────────────────────────
const actions = {
  tab: d => { S.ui.tab = d.tab; render(); window.scrollTo(0, 0); },
  acc: (d, el) => {                                                // apri/chiudi senza ridisegnare: la posizione di scroll non si muove
    const sec = el.closest('.acc'), open = !sec.classList.contains('open');
    sec.classList.toggle('open', open); el.setAttribute('aria-expanded', open); setOpen(d.key, open);
  },
  day: d => { S.ui.date = addDays(S.ui.date, +d.n); render(); },
  goday: d => { S.ui.date = d.date; S.ui.tab = 'day'; render(); },
  add: d => openEntry(null, d.meal),
  edit: d => openEntry(d.id),
  addfood: () => openFood(null),
  editfood: d => openFood(d.id),
  copyprev: async () => {
    // dal giorno PRECEDENTE a quello visualizzato → sul giorno visualizzato
    const from = addDays(S.ui.date, -1), prev = entriesOf(from), short = fmtDate(from, { day: 'numeric', month: 'short' });
    if (!prev.length) return toast(t('copy_none', { date: short }));
    for (const e of prev) { const c = { ...e, id: uid(), date: S.ui.date }; S.entries.push(c); await put('entries', c); }
    toast(t('copy_done', { n: prev.length, date: short }));
    render();
  },
  addworkout: async () => { S.settings.workouts.push({ name: t('workout_new'), kcal: 200, perWeek: 1 }); await saveSettings(); render(); },
  mic: toggleMic,
  nladd: () => { const v = $('#nltext').value.trim(); if (v) addNatural(v); },
  qretry: async d => { const j = S.meta.queue.find(x => x.id === d.id); if (!j) return; j.status = 'pending'; j.nextTry = 0; await saveQueue(); render(); processQueue(j.id).then(render); },
  qdel: async d => { S.meta.queue = S.meta.queue.filter(x => x.id !== d.id); await saveQueue(); render(); },
  qmanual: async d => { const j = S.meta.queue.find(x => x.id === d.id); if (!j) return; S.meta.queue = S.meta.queue.filter(x => x.id !== d.id); await saveQueue(); S.ui.date = j.date; render(); openEntry(null, j.meal, j.text); },
  export: exportBackup,
  import: () => $('#file').click(),
  inboxnow: () => pullInbox(true),
};
Object.assign(actions, anActions, pkActions);
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && actions[el.dataset.act]) actions[el.dataset.act](el.dataset, el); });

document.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.actChange === 'pickday') { if (el.value) { S.ui.date = el.value; render(); } return; }
  if (el.id === 'lang') { setLang(el.value); await setPref('lang', el.value); render(); return; }
  if (el.id === 'steps' || el.id === 'weight') { await setDay(S.ui.date, { date: S.ui.date, [el.id]: num(el.value) }); render(); return; }
  if (el.id === 'file') { if (el.files[0]) await importBackup(el.files[0]); el.value = ''; return; }
  if (el.dataset.w != null) { const w = S.settings.workouts[+el.dataset.w], f = el.dataset.f; if (f === 'name') w.name = el.value; else w[f] = num(el.value) || 0; if (f !== 'name' && !w.kcal && !w.perWeek) S.settings.workouts.splice(+el.dataset.w, 1); await saveSettings(); render(); return; }
  if (el.id === 'i_url' || el.id === 'i_token') {
    const c = { ...(S.meta.inbox || {}) }; c[el.id === 'i_url' ? 'url' : 'token'] = el.value.trim();
    await setMeta('inbox', c); toast(t('saved')); pullInbox(); return;
  }
  if (el.id === 'g_key' || el.id === 'g_model') {
    const g = { ...(S.meta.gemini || {}) };
    if (el.id === 'g_key') g.key = el.value.trim(); else g.model = el.value.trim() || GEMINI_DEFAULT_MODEL;
    await setMeta('gemini', g);
    if (g.key) { (S.meta.queue || []).filter(j => j.status === 'nokey').forEach(j => { j.status = 'pending'; j.nextTry = 0; }); await saveQueue(); processQueue(); }
    toast(t('saved')); return;
  }
  if (el.id && el.id.startsWith('s_')) {
    const s = S.settings, v = el.id === 's_sex' ? el.value : num(el.value), k = el.id.slice(2);
    if (v === null) return;
    if (k === 'pc') s.pct.carbo = v / 100; else if (k === 'pp') s.pct.prot = v / 100; else if (k === 'pf') s.pct.fat = v / 100; else s[k] = v;
    await saveSettings(); render();
  }
});
document.addEventListener('input', e => { if (e.target.id === 'fq') { S.ui.q = e.target.value; const p = e.target.selectionStart; render(); const el = $('#fq'); el.focus(); el.setSelectionRange(p, p); } });

// Tastiera aperta: nasconde la barra in basso (altrimenti ruba spazio) e porta il campo in vista.
const isField = el => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|button|file)$/.test(el.type || '');
document.addEventListener('focusin', e => {
  if (!isField(e.target)) return;
  document.body.classList.add('kb');
  setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250);
});
document.addEventListener('focusout', () => setTimeout(() => { if (!isField(document.activeElement)) document.body.classList.remove('kb'); }, 100));

// ─── avvio ───────────────────────────────────────────────────────────────────
(async function init() {
  setLang(detectLang());
  applyStatic();
  $('#app').innerHTML = skeleton();
  await dbOpen();
  setLang(prefs().lang || detectLang());
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!S.foods.length && !S.entries.length) S.ui.tab = 'settings';   // primo avvio: invita a importare il backup
  render();
  // Tentativi Gemini: ogni 20 s, e subito quando l'app torna in primo piano o la rete ritorna.
  setInterval(() => { if (!document.hidden) processQueue(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { processQueue(); pullInbox(); } });
  window.addEventListener('online', () => { processQueue(); pullInbox(); });
  setInterval(() => { if (!document.hidden) pullInbox(); }, 60000);    // casella Alexa: 1440 richieste/giorno al massimo, nei limiti gratuiti
  processQueue();
  pullInbox();
})();
