'use strict';
// ═══ Inserimento in linguaggio naturale ═══════════════════════════════════════
// 1) parser locale (istantaneo): riconosce "200g pollo", "2 uova", "una mela", "2 cucchiai olio"…
//    solo se l'alimento è in libreria e il peso è noto (grammi o "pezzi" con peso del pezzo in libreria).
// 2) il resto va in una coda e viene mandato a Gemini Flash, con tentativi ripetuti nel tempo.
// I tentativi girano mentre l'app è aperta (e alla riapertura): su Android una PWA chiusa non può eseguire codice.

const NL_FILLERS = new Set(['di', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'd', 'con', 'e', 'il', 'lo', 'la', 'le', 'i', 'gli', 'un', 'uno', 'una', 'al', 'alla', 'allo', 'ai', 'a', 'in', 'per', 'circa', 'ho', 'mangiato', 'bevuto', 'preso']);
const NL_NUMWORDS = { un: 1, uno: 1, una: 1, mezzo: 0.5, mezza: 0.5, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10 };
const NL_SPOON = { cucchiaio: 10, cucchiai: 10, cucchiaino: 5, cucchiaini: 5 };
const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash';
const GEMINI_DELAYS_MIN = [1, 2, 5, 10, 15, 20, 30];     // attese dopo il 1°, 2°, … tentativo fallito (≈ 83 min in tutto)
const GEMINI_MAX_ATTEMPTS = GEMINI_DELAYS_MIN.length + 1;

// ─── parser locale ───────────────────────────────────────────────────────────
const nlNorm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’`]/g, ' ')
  .replace(/[^a-z0-9.,\s]/g, ' ').replace(/\s+/g, ' ').trim();
const nlStem = w => w.length > 3 ? w.replace(/[aeio]$/, '') : w;                 // uova/uovo → uov, mele/mela → mel
const nlTokens = s => nlNorm(s).split(' ').filter(w => w && !NL_FILLERS.has(w) && !/^\d/.test(w)).map(nlStem);

// "200g di pollo", "pollo 200 g", "2 uova", "una mela", "2 cucchiai di olio" → {grams, count, tokens}
function nlSegment(raw) {
  let s = nlNorm(raw), grams = null, count = null;
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|l|grammi|grammo)?(?![a-z])/);
  if (m) {
    const n = parseFloat(m[1].replace(',', '.'));
    if (m[2]) grams = n * ({ kg: 1000, l: 1000 }[m[2]] || 1); else count = n;
    s = s.replace(m[0], ' ').trim();
  } else {
    const t = s.split(' ');
    if (NL_NUMWORDS[t[0]] != null) { count = NL_NUMWORDS[t[0]]; s = t.slice(1).join(' '); }
  }
  const t = s.split(' ');
  if (count != null && NL_SPOON[t[0]]) { grams = count * NL_SPOON[t[0]]; count = null; s = t.slice(1).join(' '); }
  return { grams, count, tokens: nlTokens(s) };
}

// Alimento della libreria che corrisponde ai token. Accetta solo corrispondenze non ambigue.
function nlMatch(tokens) {
  if (!tokens.length) return null;
  const q = new Set(tokens);
  let best = null, second = 0;
  for (const f of S.foods) {
    const fs = new Set(nlTokens(f.name));
    if (!fs.size) continue;
    const inter = [...q].filter(t => fs.has(t)).length;
    if (!inter) continue;
    const score = inter / Math.max(q.size, fs.size);
    if (inter !== q.size && score < 0.75) continue;      // parole in più nella frase ("pollo arrosto" ≠ "Pollo")
    if (!best || score > best.score) { second = best ? best.score : 0; best = { f, score }; }
    else if (score > second) second = score;
  }
  return best && best.score >= 0.5 && best.score > second ? best.f : null;
}

function nlResolve(chunk) {
  const seg = nlSegment(chunk), food = nlMatch(seg.tokens);
  if (!food) return null;
  const grams = seg.grams ?? (seg.count != null && food.piece ? seg.count * food.piece : null);
  return grams > 0 ? { food, grams: r1(grams) } : null;
}

function parseNatural(text) {
  let t = String(text).toLowerCase(), date = S.ui.date, meal = null;
  if (/\bieri\b/.test(t)) { date = addDays(today(), -1); t = t.replace(/\bieri\b/, ' '); }
  else if (/\boggi\b/.test(t)) { date = today(); t = t.replace(/\boggi\b/, ' '); }
  const mm = t.match(/\b(?:a|per|di|al)?\s*(colazione|pranzo|cena|spuntino|merenda|snack)\b/);
  if (mm) { meal = { colazione: 'colazione', pranzo: 'pranzo', cena: 'cena' }[mm[1]] || 'snack'; t = t.replace(mm[0], ' '); }
  if (!meal) { const h = new Date().getHours(); meal = h < 10 ? 'colazione' : h < 15 ? 'pranzo' : h < 18 ? 'snack' : 'cena'; }

  const resolved = [], unresolved = [];
  t.split(/[;\n+]|,(?!\d)/).map(c => c.trim()).filter(Boolean).forEach(chunk => {
    const whole = nlResolve(chunk);
    if (whole) return resolved.push(whole);
    const parts = chunk.split(/\se\s/).map(p => p.trim()).filter(Boolean);
    if (parts.length < 2) return unresolved.push(chunk);
    parts.forEach(p => { const r = nlResolve(p); r ? resolved.push(r) : unresolved.push(p); });
  });
  return { date, meal, resolved, unresolved };
}

// ─── Gemini ──────────────────────────────────────────────────────────────────
const ITEM_SCHEMA = {
  type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    name: { type: 'STRING' }, library_match: { type: 'STRING', nullable: true }, grams: { type: 'NUMBER' },
    kcal_100: { type: 'NUMBER' }, carbo_100: { type: 'NUMBER' }, prot_100: { type: 'NUMBER' },
    fat_100: { type: 'NUMBER' }, alc_100: { type: 'NUMBER' }, fib_100: { type: 'NUMBER' } },
    required: ['name', 'grams', 'kcal_100', 'carbo_100', 'prot_100', 'fat_100', 'alc_100', 'fib_100'] } } },
  required: ['items'],
};

async function geminiParse(text) {
  const g = S.meta.gemini || {};
  if (!g.key) { const e = new Error('Chiave Gemini mancante'); e.fatal = e.nokey = true; throw e; }
  const prompt = `Sei un assistente per un diario alimentare italiano. Estrai gli alimenti dal testo e, per ciascuno, stima il peso in grammi (porzioni tipiche italiane; peso a crudo salvo diversa indicazione; 1 ml di liquido ≈ 1 g).
Libreria dell'utente: ${S.foods.map(f => f.name).join(' | ') || '(vuota)'}
- Se l'alimento corrisponde a uno della libreria, metti in library_match il nome ESATTO della libreria; altrimenti library_match = null.
- Fornisci SEMPRE i valori per 100 g (kcal_100, carbo_100, prot_100, fat_100, alc_100, fib_100; grammi, fibre incluse nei carboidrati non sottratte).
- Non aggiungere alimenti non citati. Un elemento per alimento.
Testo: """${text}"""`;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(g.model || GEMINI_DEFAULT_MODEL)}:generateContent`;
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 30000);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': g.key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: ITEM_SCHEMA } }),
    });
  } catch (err) { throw new Error('Rete: ' + (err.name === 'AbortError' ? 'timeout' : err.message)); }
  finally { clearTimeout(to); }
  if (!res.ok) {
    let msg = ''; try { msg = (await res.json()).error?.message || ''; } catch { /* corpo non JSON */ }
    const e = new Error(`Gemini ${res.status}: ${msg}`.slice(0, 220));
    e.fatal = [400, 401, 403, 404].includes(res.status);        // 429 e 5xx: si riprova
    e.nokey = res.status === 401 || res.status === 403 || /api key/i.test(msg);
    throw e;
  }
  const data = await res.json();
  const raw = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  if (!raw) throw new Error('Risposta vuota o bloccata');
  let parsed; try { parsed = JSON.parse(raw); } catch { throw new Error('JSON non valido'); }
  return parsed.items;
}

// Controlla tutta la risposta prima di scrivere qualsiasi cosa (o tutto o niente).
function validateItems(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('Nessun alimento riconosciuto');
  const ok = (v, max) => typeof v === 'number' && isFinite(v) && v >= 0 && v <= max;
  return items.map(it => {
    const name = String(it.name || '').trim();
    if (!name || !ok(it.grams, 5000) || !(it.grams > 0)) throw new Error(`Voce non valida: ${name || '?'}`);
    const lib = (it.library_match && findFood(it.library_match)) || findFood(name);
    if (lib) return { food: lib, name: lib.name, grams: r1(it.grams) };
    const per = { kcal: it.kcal_100, carbo: it.carbo_100, prot: it.prot_100, fat: it.fat_100, alc: it.alc_100, fib: it.fib_100 };
    if (!ok(per.kcal, 950) || !(per.kcal > 0) || ['carbo', 'prot', 'fat', 'alc', 'fib'].some(k => !ok(per[k], 100))) throw new Error(`Valori nutrizionali non validi: ${name}`);
    return { food: null, name, grams: r1(it.grams), per };
  });
}

async function applyItems(job, items) {
  const list = validateItems(items);
  for (const it of list) {
    let food = it.food;
    if (!food) {
      food = { id: uid(), name: it.name, cat: '🤖 Stima AI', note: 'stima AI da verificare' };
      KEYS.forEach(k => food[k] = r1(it.per[k]));
      S.foods.push(food); await put('foods', food);
    }
    const rec = { id: uid(), date: job.date, meal: job.meal, name: food.name, grams: it.grams, foodId: food.id, src: 'ai', ...foodValues(food, it.grams) };
    S.entries.push(rec); await put('entries', rec);
  }
  return list.length;
}

// ─── coda e tentativi ────────────────────────────────────────────────────────
const saveQueue = () => setMeta('queue', S.meta.queue || []);
let nlBusy = false;

function enqueue(text, date, meal) {
  const job = { id: uid(), text, date, meal, status: S.meta.gemini?.key ? 'pending' : 'nokey', attempts: 0, nextTry: 0, created: Date.now() };
  S.meta.queue = [...(S.meta.queue || []), job];
  return saveQueue();
}

async function runJob(job) {
  if (!S.meta.gemini?.key) { job.status = 'nokey'; job.lastError = 'Chiave Gemini mancante'; return saveQueue(); }
  job.attempts++;
  try {
    const n = await applyItems(job, await geminiParse(job.text));
    S.meta.queue = S.meta.queue.filter(j => j.id !== job.id); await saveQueue();
    toast(`🤖 ${n} aliment${n === 1 ? 'o aggiunto' : 'i aggiunti'}: ${job.text.slice(0, 30)}`);
  } catch (err) {
    job.lastError = err.message;
    if (err.nokey) job.status = 'nokey';
    else if (err.fatal || job.attempts >= GEMINI_MAX_ATTEMPTS) job.status = 'failed';
    else job.nextTry = Date.now() + GEMINI_DELAYS_MIN[job.attempts - 1] * 60000;
    await saveQueue();
  }
}

async function processQueue(onlyId) {
  if (nlBusy) return;
  nlBusy = true;
  try {
    for (const job of [...(S.meta.queue || [])]) {
      if (job.status !== 'pending' || (onlyId ? job.id !== onlyId : job.nextTry > Date.now())) continue;
      if (navigator.onLine === false) break;                    // offline: non conta come tentativo
      await runJob(job);
    }
  } finally { nlBusy = false; }
  if (S.ui.tab === 'day' && !$('#dlg').open && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) render();
}

// Frase libera → voci. Ciò che il parser locale non risolve va in coda per Gemini.
async function addNatural(text) {
  const p = parseNatural(text);
  for (const r of p.resolved) {
    const rec = { id: uid(), date: p.date, meal: p.meal, name: r.food.name, grams: r.grams, foodId: r.food.id, src: 'nl', ...foodValues(r.food, r.grams) };
    S.entries.push(rec); await put('entries', rec);
  }
  if (p.unresolved.length) { await enqueue(p.unresolved.join('; '), p.date, p.meal); processQueue(); }
  S.ui.date = p.date;
  toast(`${p.resolved.length} aggiunti${p.unresolved.length ? `, ${p.unresolved.length} in coda 🤖` : ''}`);
  render();
}

// ─── pezzi di UI ─────────────────────────────────────────────────────────────
const nlCard = () => `<div class="card"><label style="margin-top:0">✍️ Scrivi cosa hai mangiato</label>
  <textarea id="nltext" rows="2" placeholder="es. 200g pollo e 2 uova a pranzo"></textarea>
  <div class="row sp" style="margin-top:8px"><span class="mut">Invio per aggiungere</span><button class="pri" data-act="nladd">Aggiungi</button></div></div>`;

function queueCard() {
  const q = S.meta.queue || [];
  if (!q.length) return '';
  const hm = t => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const state = j => j.status === 'nokey' ? '🔑 serve la chiave Gemini (Impostazioni)'
    : j.status === 'failed' ? `❌ fallito: ${esc(j.lastError || '')}`
    : `⏳ tentativo ${j.attempts}/${GEMINI_MAX_ATTEMPTS}${j.nextTry > Date.now() ? ', prossimo alle ' + hm(j.nextTry) : ''}${j.lastError ? ' · ' + esc(j.lastError) : ''}`;
  return `<div class="card"><b>🤖 In coda (${q.length})</b>${q.map(j => `<div style="border-top:1px solid var(--line);padding:8px 0">
      <div>${esc(j.text)} <span class="mut">· ${j.date} · ${j.meal}</span></div><div class="mut">${state(j)}</div>
      <div class="row" style="margin-top:6px"><button data-act="qretry" data-id="${j.id}">Riprova ora</button><button data-act="qmanual" data-id="${j.id}">A mano</button><button class="bad" data-act="qdel" data-id="${j.id}">Elimina</button></div></div>`).join('')}</div>`;
}

const geminiSettingsCard = () => {
  const g = S.meta.gemini || {};
  return `<h2>🤖 Gemini (inserimento da testo)</h2><div class="card">
    <label style="margin-top:0">Chiave API (da aistudio.google.com/apikey)</label><input id="g_key" type="password" autocomplete="off" value="${esc(g.key || '')}" placeholder="AIza…">
    <label>Modello</label><input id="g_model" value="${esc(g.model || GEMINI_DEFAULT_MODEL)}">
    <p class="mut">La chiave resta solo su questo telefono e non entra nei backup. Il testo delle frasi non risolte in locale viene inviato a Google. Se Gemini non risponde, l'app riprova per circa un'ora (mentre è aperta).</p></div>`;
};

document.addEventListener('keydown', e => {
  if (e.target.id === 'nltext' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const v = e.target.value.trim(); if (v) addNatural(v); }
});
