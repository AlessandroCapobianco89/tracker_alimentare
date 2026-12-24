'use strict';
// ═══ Analisi: periodo (settimana / mese / anno / personalizzato), grafici a dispersione con
// media cumulativa ("media alla data") e selettore di intervallo a calendario ═════════════════
// Nessun dato nuovo: tutto è derivato da totals() (app.js). Giorni non compilati = esclusi, mai zero.

const AN_MODES = ['week', 'month', 'year', 'custom'];
const AN_MAX_DAYS = 366;
const CHART_COLORS = { kcal: null, carbo: '#d97706', prot: '#2563eb', fat: '#9333ea', fib: '#16a34a', steps: null, weight: null };

const diffDays = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
const mondayOf = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return isoDate(d); };
const monthRange = (y, m) => ({ start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(daysIn(y, m))}` });

// ─── periodo ─────────────────────────────────────────────────────────────────
function anRange(an = S.ui.an) {
  const a = an.anchor;
  if (an.mode === 'week') { const s = mondayOf(a); return { start: s, end: addDays(s, 6) }; }
  if (an.mode === 'month') return monthRange(+a.slice(0, 4), +a.slice(5, 7));
  if (an.mode === 'year') return { start: `${a.slice(0, 4)}-01-01`, end: `${a.slice(0, 4)}-12-31` };
  return { start: an.start, end: an.end };
}

function anShifted(an, dir) {
  const a = an.anchor, o = { ...an };
  if (an.mode === 'week') o.anchor = addDays(a, 7 * dir);
  else if (an.mode === 'month') { const d = new Date(+a.slice(0, 4), +a.slice(5, 7) - 1 + dir, 1); o.anchor = isoDate(d); }
  else if (an.mode === 'year') o.anchor = `${+a.slice(0, 4) + dir}-01-01`;
  else { const len = diffDays(an.start, an.end) + 1; o.start = addDays(an.start, len * dir); o.end = addDays(an.end, len * dir); o.anchor = o.end; }
  return o;
}
const anNextDisabled = () => anRange(anShifted(S.ui.an, 1)).start > today();

function anTitle(r, mode) {
  const f = (d, o) => fmtDate(d, o);
  if (mode === 'month') return cap(f(r.start, { month: 'long', year: 'numeric' }));
  if (mode === 'year') return r.start.slice(0, 4);
  const sameYear = r.start.slice(0, 4) === r.end.slice(0, 4);
  return `${f(r.start, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })} – ${f(r.end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

// ─── calcolo ─────────────────────────────────────────────────────────────────
function anCompute(range) {
  const rows = [];
  for (let d = range.start; d <= range.end && rows.length <= AN_MAX_DAYS + 1; d = addDays(d, 1)) rows.push({ date: d, ...totals(d) });
  const f = rows.filter(r => r.filled), tg = targets();
  const avg = k => f.length ? f.reduce((a, r) => a + r[k], 0) / f.length : null;
  const st = rows.filter(r => r.steps != null);
  const elapsed = rows.filter(r => r.date <= today()).length;
  return {
    rows, filled: f.length, elapsed,
    avg: { kcal: avg('kcalAdj'), carbo: avg('carbo'), prot: avg('prot'), fat: avg('fat'), alc: avg('alc'), fib: avg('fib') },
    steps: st.length ? st.reduce((a, r) => a + r.steps, 0) / st.length : null,
    balance: Math.round(f.reduce((a, r) => a + r.kcalAdj - tg.kcal, 0)),
  };
}

// Media alla data: per ogni giorno compilato, media dei valori dall'inizio del periodo a quel giorno incluso.
// I giorni senza dato restano null: non sono zeri, né nei punti né nella media.
function cumulative(vals) {
  let sum = 0, n = 0;
  return vals.map(v => { if (v == null) return null; sum += v; n++; return sum / n; });
}

// ─── vista ───────────────────────────────────────────────────────────────────
let anCache = null;

function viewAnalysis() {
  const an = S.ui.an, range = anRange(an), tg = targets(), c = anCompute(range);
  anCache = { range, c };
  const kg = c.balance / KCAL_PER_KG, diff = c.avg.kcal == null ? null : Math.round(c.avg.kcal - tg.kcal);
  const seg = `<div class="seg" role="tablist">${AN_MODES.map(m => `<button role="tab" aria-selected="${m === an.mode}" class="${m === an.mode ? 'on' : ''}" data-act="anmode" data-mode="${m}" aria-label="${t('an_' + m + '_full')}">${t('an_' + m)}</button>`).join('')}</div>`;
  const nav = `<div class="row sp" style="margin:8px 0 12px"><button class="ico" data-act="anshift" data-n="-1" aria-label="${t('prev')}">‹</button>
    <b class="period">${anTitle(range, an.mode)}</b>
    <span class="row" style="gap:4px"><button class="ico" data-act="anshift" data-n="1" aria-label="${t('next')}" ${anNextDisabled() ? 'disabled' : ''}>›</button><button class="ico" data-act="anpick" aria-label="${t('an_custom_full')}">📅</button></span></div>`;
  if (!c.filled) {
    return `${seg}${nav}${empty('📊', t('an_empty_title'), t('an_empty_hint'), `<button class="pri" data-act="goday" data-date="${today()}">${t('go_diary')}</button>`)}`;
  }
  const kpi = `<div class="card hero"><span class="mut">${t('an_avg_kcal')}</span>
      <div class="row sp"><span class="big">${fmtN(c.avg.kcal)}</span>
        <span class="chip ${diff > 0 ? 'warn' : 'ok'}">${diff > 0 ? '+' : ''}${fmtN(diff)} ${t('vs_target')} ${fmtN(tg.kcal)}</span></div></div>
    <div class="stats3">
      <div class="card"><span class="mut">${t('an_days')}</span><b>${c.filled}<span class="mut"> / ${c.elapsed}</span></b></div>
      <div class="card"><span class="mut">${t('an_balance')}</span><b>${c.balance > 0 ? '+' : ''}${fmtN(c.balance)}</b></div>
      <div class="card"><span class="mut">${t('an_kg')}</span><b>${kg > 0 ? '+' : ''}${fmtN(kg, 2)}<span class="mut"> kg</span></b></div></div>`;
  const macros = `<div class="card"><b>${t('an_macro_avg')}</b><div style="margin-top:8px">${MACROS.filter(([k]) => k !== 'alc' || c.avg.alc > 0).map(([k, , u]) =>
    progress(t('m_' + k), c.avg[k] ?? 0, tg[k], u, k !== 'fib')).join('')}
    ${c.steps != null ? progress(t('steps'), c.steps, S.settings.stepsTarget, '', false) : ''}</div></div>`;
  const chartCard = (id, title, sub) => `<div class="card chart"><div class="row sp"><b>${title}</b><span class="mut" id="${id}_s">${sub || ''}</span></div>
    <div class="legend"><span><i class="dot"></i>${t('chart_day')}</span><span><i class="ln"></i>${t('chart_avg')}</span><span><i class="dash"></i>${t('chart_target')}</span></div>
    <div class="chartbox"><canvas id="${id}" role="img" aria-label="${title}"></canvas></div></div>`;
  const charts = [['k', t('kcal')], ['carbo', t('m_carbo')], ['prot', t('m_prot')], ['fat', t('m_fat')], ['fib', t('m_fib')], ['steps', t('steps')]]
    .map(([id, title]) => chartCard('ch_' + id, title)).join('') +
    `<div class="card chart"><div class="row sp"><b>${t('weight')}</b></div><div class="chartbox"><canvas id="ch_weight" role="img" aria-label="${t('weight')}"></canvas></div></div>`;
  return `${seg}${nav}${kpi}${macros}${charts}${anTable(c, tg)}`;
}

function anTable(c, tg) {
  const long = c.rows.length > 62, wrap = h => `<div class="card"><b>${t('an_detail')}</b><div class="tablewrap">${h}</div></div>`;
  if (!long) {
    const rows = c.rows.filter(r => r.filled || r.steps != null || r.weight != null);
    return wrap(`<table><tr><th>${t('day')}</th><th>kcal</th><th>${t('ab_carbo')}</th><th>${t('ab_prot')}</th><th>${t('ab_fat')}</th><th>${t('steps')}</th></tr>${rows.map(r => `<tr data-act="goday" data-date="${r.date}">
      <td>${fmtDate(r.date, { weekday: 'short', day: 'numeric' })}</td><td class="${r.kcalAdj > tg.kcal ? 'over' : ''}">${r.filled ? fmtN(r.kcalAdj) : '—'}</td>
      <td>${r.filled ? fmtN(r.carbo) : ''}</td><td>${r.filled ? fmtN(r.prot) : ''}</td><td>${r.filled ? fmtN(r.fat) : ''}</td><td>${r.steps != null ? fmtN(r.steps) : ''}</td></tr>`).join('')}</table>`);
  }
  // periodi lunghi: una riga per mese (tocca per aprire quel mese)
  const by = {};
  c.rows.filter(r => r.filled).forEach(r => (by[r.date.slice(0, 7)] ||= []).push(r));
  const avg = (l, k) => l.reduce((a, r) => a + r[k], 0) / l.length;
  return wrap(`<table><tr><th>${t('month')}</th><th>${t('an_days')}</th><th>kcal</th><th>${t('ab_carbo')}</th><th>${t('ab_prot')}</th><th>${t('ab_fat')}</th></tr>${Object.keys(by).map(m => `<tr data-act="anmonth" data-month="${m}">
    <td>${cap(fmtDate(m + '-01', { month: 'short' }))}</td><td>${by[m].length}</td><td>${fmtN(avg(by[m], 'kcalAdj'))}</td><td>${fmtN(avg(by[m], 'carbo'))}</td><td>${fmtN(avg(by[m], 'prot'))}</td><td>${fmtN(avg(by[m], 'fat'))}</td></tr>`).join('')}</table>`);
}

// ─── grafici ─────────────────────────────────────────────────────────────────
// Etichette dell'asse x leggibili anche su schermi stretti: poche etichette, scelte in base alla lunghezza.
function xLabels(rows) {
  const n = rows.length, narrow = window.innerWidth < 420;
  return rows.map((r, i) => {
    const d = r.date, day = +d.slice(8, 10);
    if (n <= 8) return fmtDate(d, { weekday: 'short', day: 'numeric' });
    if (n <= 40) return i % Math.ceil(n / (narrow ? 7 : 10)) === 0 ? String(day) : '';
    if (n <= 120) return i % Math.ceil(n / (narrow ? 4 : 7)) === 0 ? fmtDate(d, { day: 'numeric', month: 'short' }) : '';
    return day === 1 && (+d.slice(5, 7) - 1) % (narrow ? 3 : 1) === 0 ? cap(fmtDate(d, { month: 'short' })) : '';
  });
}

function buildChart(id, rows, o) {
  const el = $('#' + id); if (!el) return;
  const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
  const color = o.color || col('--pri'), mut = col('--mut');
  const vals = rows.map(r => { const v = o.val(r); return v == null ? null : v; });
  const cum = o.cum === false ? null : cumulative(vals);
  const R = rows.length > 200 ? 1.8 : rows.length > 45 ? 2.6 : 3.8;
  const ds = [{ label: t('chart_day'), data: vals, showLine: !!o.line, borderColor: color, backgroundColor: color + 'b3', borderWidth: 1.5, pointRadius: R, pointHoverRadius: R + 3, spanGaps: true, order: 2 }];
  if (cum) ds.push({ label: t('chart_avg'), data: cum, borderColor: color, backgroundColor: color, borderWidth: 2.5, pointRadius: 0, pointHoverRadius: 4, tension: .25, spanGaps: true, order: 1 });
  if (o.target > 0) ds.push({ label: t('chart_target'), data: rows.map(() => o.target), borderColor: mut, borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 0, order: 3 });
  const labels = xLabels(rows);
  const last = cum ? [...cum].reverse().find(v => v != null) : null;
  if (last != null && $('#' + id + '_s')) $('#' + id + '_s').textContent = `${t('chart_avg_short')} ${fmtN(last, o.dec ?? 0)}${o.unit ? ' ' + o.unit : ''}${o.target > 0 ? ' / ' + fmtN(o.target) : ''}`;
  charts.push(new Chart(el, {
    type: 'line', data: { labels, datasets: ds },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          filter: it => it.parsed.y != null,
          callbacks: {
            title: items => fmtDate(rows[items[0].dataIndex].date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
            label: ctx => `${ctx.dataset.label}: ${fmtN(ctx.parsed.y, o.dec ?? 0)}${o.unit ? ' ' + o.unit : ''}`,
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, font: { size: 10 }, callback: (v, i) => labels[i] } },
        y: { beginAtZero: o.zero !== false, grace: '8%', ticks: { maxTicksLimit: 5, font: { size: 10 } } },
      },
    },
  }));
}

function drawAnalysis() {
  if (!anCache) return;
  const { c } = anCache, rows = c.rows, tg = targets(), css = getComputedStyle(document.documentElement);
  Chart.defaults.color = css.getPropertyValue('--mut').trim(); Chart.defaults.borderColor = css.getPropertyValue('--line').trim();
  buildChart('ch_k', rows, { val: r => r.filled ? r.kcalAdj : null, target: tg.kcal, unit: 'kcal' });
  [['carbo', 'carbo'], ['prot', 'prot'], ['fat', 'fat'], ['fib', 'fib']].forEach(([id, k]) =>
    buildChart('ch_' + id, rows, { val: r => r.filled ? r[k] : null, color: CHART_COLORS[k], target: tg[k], unit: 'g', dec: 0 }));
  buildChart('ch_steps', rows, { val: r => r.steps, target: S.settings.stepsTarget });
  buildChart('ch_weight', rows, { val: r => r.weight, cum: false, line: true, zero: false, unit: 'kg', dec: 1 });
}

// ─── azioni ──────────────────────────────────────────────────────────────────
const anActions = {
  anmode: d => {
    const an = S.ui.an;
    if (d.mode === 'custom') {
      if (!an.start) { const r = anRange(an); Object.assign(an, { start: r.start, end: r.end > today() ? today() : r.end }); }
      an.mode = 'custom'; return openRangePicker();
    }
    if (an.mode === 'custom') an.anchor = an.end || today();
    an.mode = d.mode; render();
  },
  anshift: d => { if (+d.n > 0 && anNextDisabled()) return; S.ui.an = anShifted(S.ui.an, +d.n); render(); },
  anpick: () => openRangePicker(),
  anmonth: d => { S.ui.an = { mode: 'month', anchor: d.month + '-01' }; render(); },
};

// ─── selettore intervallo (calendario) ───────────────────────────────────────
function openRangePicker() {
  const an = S.ui.an, hasRange = an.mode === 'custom' && an.start;
  S.ui.pk = { start: hasRange ? an.start : null, end: hasRange ? an.end : null, view: (hasRange ? an.end : today()).slice(0, 7) };
  renderPicker();
}

function pkSpan() { const p = S.ui.pk; return p.start && p.end ? diffDays(p.start, p.end) + 1 : 0; }

function renderPicker() {
  const p = S.ui.pk, [y, m] = p.view.split('-').map(Number), tdy = today();
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;                     // settimana da lunedì
  const wd = [...Array(7)].map((_, i) => `<span class="cal-wd">${fmtDate(isoDate(new Date(2024, 0, 1 + i)), { weekday: 'narrow' })}</span>`).join('');
  let cells = '<span></span>'.repeat(lead);
  for (let d = 1; d <= daysIn(y, m); d++) {
    const iso = `${y}-${pad(m)}-${pad(d)}`, future = iso > tdy;
    const cls = [iso === tdy ? 'today' : '', iso === p.start ? 'start' : '', iso === (p.end || p.start) && p.start && (p.end || iso === p.start) ? 'end' : '',
      p.start && p.end && iso > p.start && iso < p.end ? 'in' : ''].join(' ');
    cells += `<button class="cal-day ${cls}" data-act="pkday" data-date="${iso}" ${future ? 'disabled' : ''} aria-pressed="${iso === p.start || iso === p.end}" aria-label="${fmtDate(iso, { dateStyle: 'full' })}">${d}</button>`;
  }
  const span = pkSpan(), tooLong = span > AN_MAX_DAYS;
  const summary = !p.start ? t('pk_pick_start') : !p.end ? `${fmtDate(p.start, { day: 'numeric', month: 'short', year: 'numeric' })} → ${t('pk_pick_end')}`
    : `${fmtDate(p.start, { day: 'numeric', month: 'short', year: 'numeric' })} – ${fmtDate(p.end, { day: 'numeric', month: 'short', year: 'numeric' })} · ${t(span === 1 ? 'n_day_1' : 'n_day_n', { n: span })}`;
  const presets = [['p7', t('pk_last_n', { n: 7 })], ['p14', t('pk_last_n', { n: 14 })], ['p30', t('pk_last_n', { n: 30 })], ['p90', t('pk_last_n', { n: 90 })], ['pm0', t('pk_this_month')], ['pm1', t('pk_last_month')]];
  const nextOff = p.view >= tdy.slice(0, 7);
  openDialog(`<h2 style="margin-top:0">${t('an_custom_full')}</h2>
    <div class="chips">${presets.map(([k, l]) => `<button class="chip-btn" data-act="pkpreset" data-p="${k}">${l}</button>`).join('')}</div>
    <div class="row sp"><button class="ico" data-act="pkmonth" data-n="-1" aria-label="${t('prev')}">‹</button><b>${cap(fmtDate(p.view + '-01', { month: 'long', year: 'numeric' }))}</b>
      <button class="ico" data-act="pkmonth" data-n="1" ${nextOff ? 'disabled' : ''} aria-label="${t('next')}">›</button></div>
    <div class="cal">${wd}${cells}</div>
    <p class="mut" style="margin:6px 0 0">${t('pk_future_note')}</p>
    <p class="pk-sum ${tooLong ? 'err' : ''}" aria-live="polite">${tooLong ? t('pk_too_long', { n: AN_MAX_DAYS }) : summary}</p>
    <div class="row sp" style="margin-top:10px"><button data-act="pkcancel">${t('cancel')}</button><button class="pri" data-act="pkapply" ${p.start && p.end && !tooLong ? '' : 'disabled'}>${t('apply')}</button></div>`);
}

const pkActions = {
  pkday: d => {
    const p = S.ui.pk, date = d.date;
    if (date > today()) return;
    if (!p.start || p.end) { p.start = date; p.end = null; }
    else if (date < p.start) { p.end = p.start; p.start = date; }                        // secondo tap prima dell'inizio → scambia
    else p.end = date;
    renderPicker();
  },
  pkmonth: d => { const [y, m] = S.ui.pk.view.split('-').map(Number), dt = new Date(y, m - 1 + +d.n, 1); S.ui.pk.view = isoDate(dt).slice(0, 7); renderPicker(); },
  pkpreset: d => {
    const p = S.ui.pk, tdy = today();
    if (d.p[1] === 'm') { const dt = new Date(+tdy.slice(0, 4), +tdy.slice(5, 7) - 1 - +d.p[2], 1), r = monthRange(dt.getFullYear(), dt.getMonth() + 1); p.start = r.start; p.end = r.end > tdy ? tdy : r.end; }
    else { p.start = addDays(tdy, -(+d.p.slice(1) - 1)); p.end = tdy; }
    p.view = p.end.slice(0, 7); renderPicker();
  },
  pkcancel: () => closeDialog(),                              // lazy: closeDialog è definita in app.js, caricato dopo
  pkapply: () => {
    const p = S.ui.pk; if (!p.start || !p.end || pkSpan() > AN_MAX_DAYS) return;
    S.ui.an = { mode: 'custom', start: p.start, end: p.end, anchor: p.end };
    closeDialog(); render();
  },
};
