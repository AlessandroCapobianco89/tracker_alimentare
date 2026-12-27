'use strict';
// ═══ Inserimento in linguaggio naturale ═══════════════════════════════════════
// 1) parser locale (istantaneo): riconosce "200g pollo", "2 uova", "una mela", "2 cucchiai olio"…
//    solo se l'alimento è in libreria e il peso è noto (grammi o "pezzi" con peso del pezzo in libreria).
// 2) il resto va in una coda e viene mandato a Gemini Flash, con tentativi ripetuti nel tempo.
// I tentativi girano mentre l'app è aperta (e alla riapertura): su Android una PWA chiusa non può eseguire codice.

// Il parser capisce italiano e inglese indipendentemente dalla lingua dell'interfaccia.
const NL_FILLERS = new Set(['di', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'd', 'con', 'e', 'il', 'lo', 'la', 'le', 'i', 'gli', 'un', 'uno', 'una', 'al', 'alla', 'allo', 'ai', 'a', 'in', 'per', 'circa', 'ho', 'mangiato', 'bevuto', 'preso',
  'of', 'the', 'an', 'and', 'with', 'for', 'at', 'in', 'about', 'ate', 'had', 'drank', 'some',
  'fatto', 'fatti', 'camminato', 'oggi', 'peso', 'pesato', 'pesata', 'mi', 'sono', 'sto', 'pesavo', 'sul', 'sulla', 'bilancia', 'scala', 'walked', 'did', 'my', 'was', 'is', 'are', 'were']);
const NL_NUMWORDS = { un: 1, uno: 1, una: 1, mezzo: 0.5, mezza: 0.5, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10,
  one: 1, half: 0.5, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
// "2 cucchiai", "tre etti", "mezzo chilo": quantità + parola-unità → grammi (cucchiaio ≈ 10 g, etto = 100 g)
const NL_SPOON = { cucchiaio: 10, cucchiai: 10, cucchiaino: 5, cucchiaini: 5, tablespoon: 10, tablespoons: 10, tbsp: 10, teaspoon: 5, teaspoons: 5, tsp: 5,
  etto: 100, etti: 100, hg: 100, chilo: 1000, chili: 1000, chilogrammo: 1000, chilogrammi: 1000, litro: 1000, litri: 1000 };
const NL_UNITG = { kg: 1000, l: 1000, gr: 1, g: 1, ml: 1, grammi: 1, grammo: 1, ...Object.fromEntries(['etto', 'etti', 'hg'].map(k => [k, 100])),
  chilo: 1000, chili: 1000, chilogrammo: 1000, chilogrammi: 1000, litro: 1000, litri: 1000 };

// Numeri italiani scritti a parole (la voce li può restituire così): "trecento" → 300, "centocinquanta" → 150, "ventuno" → 21, "mille" → 1000
const IT_U = { uno: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9 };
const IT_TEEN = { dieci: 10, undici: 11, dodici: 12, tredici: 13, quattordici: 14, quindici: 15, sedici: 16, diciassette: 17, diciotto: 18, diciannove: 19 };
const IT_TENS = { venti: 20, trenta: 30, quaranta: 40, cinquanta: 50, sessanta: 60, settanta: 70, ottanta: 80, novanta: 90 };
function nlItNumber(w) {
  let s = w, total = 0, m;
  if (s.startsWith('mille')) { total += 1000; s = s.slice(5); }
  else if ((m = s.match(/^(due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|tredici|quattordici|quindici)mila/))) { total += (IT_U[m[1]] || IT_TEEN[m[1]]) * 1000; s = s.slice(m[0].length); }
  if ((m = s.match(/^(due|tre|quattro|cinque|sei|sette|otto|nove)?cento/))) { total += (m[1] ? IT_U[m[1]] : 1) * 100; s = s.slice(m[0].length); }
  let tens = 0;
  for (const [k, v] of Object.entries(IT_TENS)) {
    const stem = k.slice(0, -1);
    if (s.startsWith(k)) { tens = v; s = s.slice(k.length); break; }
    if (s.startsWith(stem) && /^(uno|otto)$/.test(s.slice(stem.length))) { tens = v; s = s.slice(stem.length); break; }   // ventuno, trentotto
  }
  if (!tens && IT_TEEN[s]) { total += IT_TEEN[s]; s = ''; }
  total += tens;
  if (s && IT_U[s] != null) { total += IT_U[s]; s = ''; }
  return s === '' && total > 0 ? total : null;
}
// Sostituisce i numeri a parole con cifre ("un/uno/una" restano: sono anche articoli).
const nlNumberWords = text => text.replace(/[a-zà-ú]+/g, w => {
  if (w === 'un' || w === 'uno' || w === 'una') return w;
  const n = nlItNumber(nlNorm(w));
  return n == null ? w : String(n);
});
const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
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
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|l|grammi|grammo|etto|etti|hg|chilogrammi|chilogrammo|chilo|chili|litri|litro)?(?![a-z])/);
  if (m) {
    const n = parseFloat(m[1].replace(',', '.'));
    if (m[2]) grams = n * NL_UNITG[m[2]]; else count = n;
    s = s.replace(m[0], ' ').trim();
  } else {
    const t = s.split(' ');
    if (NL_NUMWORDS[t[0]] != null) { count = NL_NUMWORDS[t[0]]; s = t.slice(1).join(' '); }
  }
  const t = s.split(' ');
  if (count != null && NL_SPOON[t[0]]) { grams = count * NL_SPOON[t[0]]; count = null; s = t.slice(1).join(' '); }
  return { grams, count, tokens: nlTokens(s) };
}

// Quantità dichiarata in un pezzo di frase non risolto, da passare a Gemini come dato fisso.
// Solo se il pezzo contiene al massimo un numero (altrimenti è ambiguo e decide il testo).
function nlHint(text) {
  const n = (nlNorm(text).match(/\d+(?:[.,]\d+)?/g) || []).length;
  if (n > 1) return {};
  const seg = nlSegment(text), h = {};
  if (seg.grams > 0) h.grams = r1(seg.grams); else if (seg.count > 0) h.count = seg.count;
  return h;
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

// Più alimenti senza separatori ("200g pollo 150g riso 100g broccoli" oppure "pollo 200g riso 150g"):
// se compaiono più quantità in grammi si spezza in un pezzo per quantità, così ogni peso resta legato al suo alimento.
function nlSplitByQty(text) {
  const ms = [...text.matchAll(/\d+(?:[.,]\d+)?\s*(?:kg|gr|g|ml|l)\b/g)];
  if (ms.length < 2) return [text];
  const cuts = /^\s*\d/.test(text) ? ms.slice(1).map(m => m.index)                       // quantità prima del nome: si taglia prima di ogni quantità
    : ms.slice(0, -1).map(m => m.index + m[0].length);                                       // nome prima della quantità: si taglia dopo ogni quantità
  const b = [0, ...cuts, text.length];
  return b.slice(0, -1).map((start, i) => text.slice(start, b[i + 1]));
}

// ─── passi e peso corporeo: "8500 passi", "ho fatto 8.500 passi", "10k steps", "peso 84,2 kg", "weight 84.2" ───
// Il peso corporeo vale solo tra 30 e 300 kg e solo se non è seguito da g/ml ("peso 200g pollo" è un alimento).
function nlExtractBody(text) {
  let s = text, steps = null, weight = null;
  const toNum = v => /^\d{1,3}([.,]\d{3})+$/.test(v) ? +v.replace(/[.,]/g, '') : parseFloat(v.replace(',', '.'));   // 8.500 / 8,500 → 8500
  // "8 mila passi", "ottomila passi"
  const TH = { mille: 1, duemila: 2, tremila: 3, quattromila: 4, cinquemila: 5, seimila: 6, settemila: 7, ottomila: 8, novemila: 9, diecimila: 10, undicimila: 11, dodicimila: 12, tredicimila: 13, quattordicimila: 14, quindicimila: 15 };
  let m = s.match(/(\d+(?:[.,]\d+)?)\s*mila\s*(?:passi|steps)\b/);
  if (m) { steps = Math.round(parseFloat(m[1].replace(',', '.')) * 1000); s = s.replace(m[0], ' '); }
  else if ((m = s.match(new RegExp('\\b(' + Object.keys(TH).join('|') + ')\\s*(?:passi|steps)\\b')))) { steps = TH[m[1]] * 1000; s = s.replace(m[0], ' '); }
  if (steps == null) m = s.match(/(\d[\d.,]*)\s*(k)?\s*(?:passi|steps)\b/) || s.match(/\b(?:passi|steps)\s*(?:di|:|=|è|sono|are|were)?\s*(\d[\d.,]*)\s*(k)?(?![a-z])/);
  if (steps == null && m) {
    const n = toNum(m[1]) * (m[2] ? 1000 : 1);
    if (n >= 100 && n <= 100000) { steps = Math.round(n); s = s.replace(m[0], ' '); }
  }
  m = s.match(/\b(?:peso|pesavo|pesato|pesata|weight|weigh|weighed)\s*(?:corporeo|di|è|:|=|is|of)?\s*(\d{2,3}(?:[.,]\d+)?)(?:\s*(?:kg|kili|chili))?(\s+e\s+mezz[oa])?(?:\s*(?:kg|kili|chili))?(?!\s*(?:g|gr|grammi|ml)\b)(?!\d)/)
    || s.match(/(\d{2,3}(?:[.,]\d+)?)\s*(?:kg|kili|chili)\s*(?:di peso|corporei)\b/);
  if (m) {
    const n = parseFloat(m[1].replace(',', '.')) + (m[2] ? 0.5 : 0);                 // "84 e mezzo" → 84,5
    if (n >= 30 && n <= 300) { weight = r1(n); s = s.replace(m[0], ' '); }
  }
  return { text: s.replace(/\s+/g, ' ').trim(), steps, weight };
}

// ─── pasto: dal testo ("a pranzo", "stasera", "alle 13") e, in mancanza, dall'orario ──────────
// <10 colazione · 10–11:59 snack · 12–15:59 pranzo · 16–19:59 snack · dalle 20 cena (h = ora intera, i minuti non servono)
const mealByHour = h => h < 10 ? 'colazione' : h < 12 ? 'snack' : h < 16 ? 'pranzo' : h < 20 ? 'snack' : 'cena';
const NL_MEAL_WORDS = [
  [/\b(?:a |per |dopo |prima di |at |for |after |before )?(?:colazione|breakfast)\b|\bstamattina\b|\bstamane\b|\bquesta mattina\b|\bdi mattina\b|\bthis morning\b|\bmorning\b/, 'colazione'],
  [/\b(?:a |per |dopo |prima di |at |for |after |before )?(?:pranzo|lunch)\b|\bpranzato\b|\bmezzogiorno\b|\bnoon\b/, 'pranzo'],
  [/\b(?:a |per |dopo |prima di |at |for |after |before )?(?:cena|dinner|supper)\b|\bcenato\b|\bstasera\b|\bquesta sera\b|\bdi sera\b|\bsera\b|\btonight\b|\bthis evening\b|\bevening\b/, 'cena'],
  [/\b(?:a |per |come |as |for |a )?(?:spuntino|merenda|snack)\b|\bnel pomeriggio\b|\bpomeriggio\b|\bafternoon\b/, 'snack'],
];
const NL_TIME = /\b(?:alle|ore|h|at)\s*(\d{1,2})(?:[:.]\d{2})?(?!\d)/;

// Cerca un indicatore di pasto nel pezzo di frase: restituisce {meal, text senza l'indicatore}.
function nlMealMarker(chunk) {
  for (const [re, meal] of NL_MEAL_WORDS) if (re.test(chunk)) return { meal, text: chunk.replace(re, ' ').replace(/\s+/g, ' ').trim() };
  const m = chunk.match(NL_TIME);
  if (m && +m[1] < 24) return { meal: mealByHour(+m[1]), text: chunk.replace(NL_TIME, ' ').replace(/\s+/g, ' ').trim() };
  return { meal: null, text: chunk };
}

// Ogni voce ha il suo pasto: un indicatore vale per i pezzi successivi finché non ne arriva un altro;
// i pezzi prima del primo indicatore ("pollo, riso a pranzo") prendono il pasto del primo.
// opts.at: istante in cui la frase è stata detta (comandi vocali importati in ritardo): fissa giorno di riferimento e ora.
function parseNatural(text, opts = {}) {
  const nowD = opts.at || new Date(), ref = isoDate(nowD);
  // via voce la frase arriva con il verbo ("segna che ho mangiato …"): si toglie, non è parte del cibo
  let t = nlNumberWords(String(text).toLowerCase()).replace(/^\s*(?:(?:segna|annota|registra|aggiungi)(?:re)?|aggiungere)\s+(?:che\s+)?/, ''), date = opts.at ? ref : S.ui.date;
  if (/\b(?:ieri|yesterday)\b/.test(t)) { date = addDays(ref, -1); t = t.replace(/\b(?:ieri|yesterday)\b/, ' '); }
  else if (/\b(?:oggi|today)\b/.test(t)) { date = ref; t = t.replace(/\b(?:oggi|today)\b/, ' '); }

  const body = nlExtractBody(t); t = body.text;
  const chunks = t.split(/[;\n+]|,(?!\d)/).map(c => nlMealMarker(c.trim().replace(/^(?:e|and)\s+|\s+(?:e|and)$/g, ''))).filter(c => c.meal || c.text);
  const first = chunks.find(c => c.meal)?.meal;
  const dflt = first || (date === ref ? mealByHour(nowD.getHours()) : 'snack');
  const viaText = !!first;

  const resolved = [], unresolved = [];
  let cur = dflt;
  chunks.forEach(c => {
    if (c.meal) cur = c.meal;
    if (!c.text || (!nlTokens(c.text).length && !/\d/.test(c.text))) return;          // resti come "ho fatto" dopo aver tolto i passi
    const meal = cur, add = (r, txt) => r ? resolved.push({ ...r, meal }) : unresolved.push({ text: txt, meal, ...nlHint(txt) });
    const whole = nlResolve(c.text);
    if (whole) return add(whole);
    const parts = c.text.split(/\s(?:e|and)\s/).flatMap(nlSplitByQty).map(p => p.trim()).filter(Boolean);
    const bodyish = /\b(?:pes\w*|weigh\w*|kg|pass\w*|steps?|mezz[oa]|bilancia)\b/.test(c.text);   // "84 e mezzo" non va spezzato
    if (parts.length < 2 || bodyish) return add(null, c.text);
    parts.forEach(p => add(nlResolve(p), p));
  });
  return { date, resolved, unresolved, viaText, steps: body.steps, weight: body.weight };
}

// ─── Gemini ──────────────────────────────────────────────────────────────────
const ITEM_SCHEMA = {
  type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    input: { type: 'INTEGER' }, name: { type: 'STRING' }, library_match: { type: 'STRING', nullable: true }, grams: { type: 'NUMBER' },
    kcal_100: { type: 'NUMBER' }, carbo_100: { type: 'NUMBER' }, prot_100: { type: 'NUMBER' },
    fat_100: { type: 'NUMBER' }, alc_100: { type: 'NUMBER' }, fib_100: { type: 'NUMBER' } },
    required: ['input', 'name', 'grams', 'kcal_100', 'carbo_100', 'prot_100', 'fat_100', 'alc_100', 'fib_100'] } },
    steps: { type: 'INTEGER', nullable: true }, weight_kg: { type: 'NUMBER', nullable: true } },     // passi e peso CORPOREO del giorno, solo se dichiarati
  required: ['items'],
};

// Le quantità dette dall'utente sono DATI, non da stimare: il codice le ha già estratte (nlHint) e
// le riscrive sopra la risposta (vedi validateItems). Il modello stima il peso solo se manca la quantità.
const jobInputs = job => job.items || [{ text: job.text }];

async function geminiParse(inputs) {
  const g = S.meta.gemini || {};
  if (!g.key) { const e = new Error(t('err_key_missing')); e.fatal = e.nokey = true; throw e; }
  const lines = inputs.map((it, i) => `${i + 1}. "${it.text}"` + (it.grams ? ` — PESO INDICATO: ${it.grams} g (usa esattamente questo)`
    : it.count ? ` — QUANTITÀ INDICATA: ${it.count} pezzi (grams = peso TOTALE dei ${it.count} pezzi)` : ' — nessuna quantità: stima una porzione tipica')).join('\n');
  const prompt = `Sei un assistente per un diario alimentare italiano. Per ogni riga numerata estrai gli alimenti (di solito uno, più di uno solo se la riga ne nomina chiaramente diversi).
Libreria dell'utente: ${S.foods.map(f => f.name).join(' | ') || '(vuota)'}
- "input" = numero della riga di origine.
- "grams" = peso totale in grammi. Se la riga indica un peso o una quantità, rispettalo: NON sostituirlo con una porzione tipica e non arrotondarlo. Stima solo se la quantità manca (porzioni tipiche italiane, peso a crudo; 1 ml ≈ 1 g).
- Se l'alimento corrisponde a uno della libreria, metti in library_match il nome ESATTO della libreria; altrimenti library_match = null.
- Fornisci SEMPRE i valori per 100 g (kcal_100, carbo_100, prot_100, fat_100, alc_100, fib_100; in grammi).
- Non aggiungere alimenti non citati.
- Le righe possono contenere anche i PASSI giornalieri (es. "ho fatto ottomila passi", "8 mila passi") e il PESO CORPOREO dell'utente (es. "mi sono pesato 84 e mezzo", "sono a 84,2 kg"). Non sono alimenti: NON metterli in items. Mettili in "steps" (intero) e "weight_kg" (kg, con decimali). Usa null se non sono dichiarati esplicitamente: non dedurli né stimarli. "peso 200 g di pollo" è il peso di un alimento, non del corpo. Una riga con solo passi/peso non produce items (items = []).
Righe:
${lines}`;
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
  } catch (err) { throw new Error(t('err_network', { e: err.name === 'AbortError' ? t('err_timeout') : err.message })); }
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
  if (!raw) throw new Error(t('err_empty_response'));
  let parsed; try { parsed = JSON.parse(raw); } catch { throw new Error(t('err_invalid_json')); }
  return parsed;
}

// Passi e peso restituiti da Gemini: accettati solo se plausibili E se il testo li menziona davvero
// (evita valori "inventati") e se il peso non è in realtà il peso di un alimento ("peso 200 g pollo").
function validateBody(res, text) {
  const low = nlNorm(text);
  let steps = null, weight = null;
  const s = res.steps, w = res.weight_kg;
  if (typeof s === 'number' && isFinite(s) && s >= 100 && s <= 100000 && /pass|step|cammin|walk|mil/.test(low)) steps = Math.round(s);
  if (typeof w === 'number' && isFinite(w) && w >= 30 && w <= 300 && /pes|weigh|\bkg\b|chil|kili|scala|bilancia/.test(low)
      && !new RegExp('\\b' + String(w).replace('.', '[.,]') + '\\s*(?:g|gr|grammi|ml)\\b').test(low)) weight = r1(w);
  return { steps, weight };
}

// Scrive passi/peso del giorno e restituisce i testi per la notifica, con il valore precedente se è cambiato.
async function applyBody(date, steps, weight) {
  const bits = [], day = S.days[date] || {};
  if (steps == null && weight == null) return bits;
  const was = (old, nw, f) => old != null && old !== nw ? ` (${t('was')} ${f(old)})` : '';
  await setDay(date, { date, ...(steps != null && { steps }), ...(weight != null && { weight }) });
  if (steps != null) bits.push(t('nl_steps', { n: fmtN(steps) }) + was(day.steps, steps, v => fmtN(v)));
  if (weight != null) bits.push(t('nl_weight', { n: fmtN(weight, 1) }) + was(day.weight, weight, v => fmtN(v, 1)));
  return bits;
}

// Controlla tutta la risposta prima di scrivere qualsiasi cosa (o tutto o niente).
function validateItems(items, inputs = []) {
  if (!Array.isArray(items) || !items.length) throw new Error(t('err_no_food'));
  const ok = (v, max) => typeof v === 'number' && isFinite(v) && v >= 0 && v <= max;
  const list = items.map(it => {
    const name = String(it.name || '').trim(), idx = Number.isInteger(it.input) ? it.input - 1 : -1;
    const fixed = inputs[idx]?.grams > 0;                       // peso dichiarato: il valore del modello conta solo come proporzione
    if (!name || !ok(it.grams, 5000) || !(fixed || it.grams > 0)) throw new Error(t('err_bad_item', { n: name || '?' }));
    const base = { idx, grams: it.grams > 0 ? it.grams : 1 };
    const lib = (it.library_match && findFood(it.library_match)) || findFood(name);
    if (lib) return { ...base, food: lib, name: lib.name };
    const per = { kcal: it.kcal_100, carbo: it.carbo_100, prot: it.prot_100, fat: it.fat_100, alc: it.alc_100, fib: it.fib_100 };
    if (!ok(per.kcal, 950) || !(per.kcal > 0) || ['carbo', 'prot', 'fat', 'alc', 'fib'].some(k => !ok(per[k], 100))) throw new Error(t('err_bad_nutr', { n: name }));
    return { ...base, food: null, name, per };
  });
  // Peso dichiarato = quello detto dall'utente, ripartito tra gli alimenti della riga in proporzione alla stima.
  inputs.forEach((inp, i) => {
    if (!(inp.grams > 0)) return;
    const mine = list.filter(x => x.idx === i), sum = mine.reduce((a, x) => a + x.grams, 0);
    mine.forEach(x => x.grams = sum > 0 ? inp.grams * x.grams / sum : inp.grams);
  });
  list.forEach(x => x.grams = r1(x.grams));
  return list;
}

async function applyItems(job, items) {
  const list = validateItems(items, jobInputs(job));
  for (const it of list) {
    let food = it.food;
    if (!food) {
      food = { id: uid(), name: it.name, cat: '🤖 AI', note: 'AI estimate · stima AI da verificare' };
      KEYS.forEach(k => food[k] = r1(it.per[k]));
      S.foods.push(food); await put('foods', food);
    }
    const rec = { id: uid(), date: job.date, meal: job.meal, name: food.name, grams: it.grams, foodId: food.id, src: 'ai', ...(job.via && { via: job.via }), ...foodValues(food, it.grams) };
    S.entries.push(rec); await put('entries', rec);
  }
  return list.length;
}

// ─── coda e tentativi ────────────────────────────────────────────────────────
const saveQueue = () => setMeta('queue', S.meta.queue || []);
let nlBusy = false;

function enqueue(items, date, meal, via) {
  const job = { id: uid(), text: items.map(i => i.text).join('; '), items, date, meal, via, status: S.meta.gemini?.key ? 'pending' : 'nokey', attempts: 0, nextTry: 0, created: Date.now() };
  S.meta.queue = [...(S.meta.queue || []), job];
  return saveQueue();
}

async function runJob(job) {
  if (!S.meta.gemini?.key) { job.status = 'nokey'; job.lastError = t('err_key_missing'); return saveQueue(); }
  job.attempts++;
  try {
    const res = await geminiParse(jobInputs(job)), items = Array.isArray(res.items) ? res.items : [];
    const body = validateBody(res, job.text);
    if (!items.length && body.steps == null && body.weight == null) throw new Error(t('err_no_food'));
    const bits = await applyBody(job.date, body.steps, body.weight);       // prima: è idempotente, un nuovo tentativo non duplica nulla
    const n = items.length ? await applyItems(job, items) : 0;
    S.meta.queue = S.meta.queue.filter(j => j.id !== job.id); await saveQueue();
    toast('🤖 ' + [n ? t('q_done', { n, text: job.text.slice(0, 30) }) : '', ...bits].filter(Boolean).join(' · '));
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
  if (S.ui.tab === 'day' && !nlRec && !$('#dlg').open &&!/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) render();
}

// Frase libera → voci. Ciò che il parser locale non risolve va in coda per Gemini.
// opts.at = istante in cui è stata detta · opts.via = origine ('alexa') · opts.quiet = niente toast/cambio giorno/render (importazioni in blocco)
async function addNatural(text, opts = {}) {
  const p = parseNatural(text, opts), via = opts.via ? { via: opts.via } : {};
  for (const r of p.resolved) {
    const rec = { id: uid(), date: p.date, meal: r.meal, name: r.food.name, grams: r.grams, foodId: r.food.id, src: 'nl', ...via, ...foodValues(r.food, r.grams) };
    S.entries.push(rec); await put('entries', rec);
  }
  // una richiesta in coda per ogni pasto, così Gemini non perde l'informazione sul pasto
  for (const meal of [...new Set(p.unresolved.map(u => u.meal))]) await enqueue(p.unresolved.filter(u => u.meal === meal).map(({ text, grams, count }) => ({ text, grams, count })), p.date, meal, opts.via);
  if (p.unresolved.length) processQueue();
  const bodyBits = await applyBody(p.date, p.steps, p.weight);
  if (opts.quiet) return { added: p.resolved.length, queued: p.unresolved.length, body: bodyBits.length };
  S.ui.date = p.date;
  const meals = [...new Set([...p.resolved, ...p.unresolved].map(x => mealLabel(x.meal)))].join(', '), bits = [];
  if (p.resolved.length || p.unresolved.length) bits.push(`${t('nl_done', { n: p.resolved.length })}${p.unresolved.length ? t('nl_queued', { q: p.unresolved.length }) : ''} · ${meals}${p.viaText ? '' : t('nl_by_time')}`);
  bits.push(...bodyBits);
  toast(bits.join(' · ') || t('nl_nothing'));
  render();
}

// ─── pezzi di UI ─────────────────────────────────────────────────────────────
// Dettatura: Web Speech API di Chrome (il riconoscimento è fatto da Google, serve rete). Il testo va nella
// casella e NON viene inserito da solo: lo controlli e premi Aggiungi. Senza supporto, resta il microfono della tastiera.
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let nlRec = null;

function toggleMic() {
  if (!SpeechRec) return toast(t('mic_unsupported'));
  if (nlRec) { nlRec.stop(); return; }
  const ta = $('#nltext'), btn = $('#micbtn'), base = ta.value.trim() ? ta.value.trim() + ' ' : '';
  const rec = nlRec = new SpeechRec();
  rec.lang = loc(); rec.interimResults = true; rec.continuous = true;
  rec.onresult = e => { ta.value = base + [...e.results].map(r => r[0].transcript).join(' ').trim(); };
  rec.onerror = e => toast(t('mic_err', { e: { 'not-allowed': t('mic_denied'), 'no-speech': t('mic_nospeech'), 'network': t('mic_network'), 'audio-capture': t('mic_capture') }[e.error] || e.error }));
  rec.onend = () => { nlRec = null; btn?.classList.remove('rec'); if (btn) { btn.textContent = '🎤'; btn.setAttribute('aria-label', t('mic')); } };
  btn.classList.add('rec'); btn.textContent = '⏹'; btn.setAttribute('aria-label', t('mic_stop'));
  try { rec.start(); } catch { nlRec = null; }
}

const nlCard = () => `<div class="card"><label for="nltext" style="margin-top:0">✍️ ${t('nl_label')}</label>
  <textarea id="nltext" rows="2" placeholder="${t('nl_placeholder')}"></textarea>
  <div class="row sp" style="margin-top:8px"><span class="row">${SpeechRec ? `<button id="micbtn" class="ico" data-act="mic" aria-label="${t('mic')}">🎤</button>` : ''}<span class="mut hint">${t('nl_hint')}</span></span><button class="pri" data-act="nladd">${t('nl_add')}</button></div></div>`;

function queueCard() {
  const q = S.meta.queue || [];
  if (!q.length) return '';
  const hm = ms => new Date(ms).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
  const state = j => j.status === 'nokey' ? '🔑 ' + t('q_nokey')
    : j.status === 'failed' ? '❌ ' + t('q_failed', { e: esc(j.lastError || '') })
    : `⏳ ${t('q_attempt', { a: j.attempts, m: GEMINI_MAX_ATTEMPTS })}${j.nextTry > Date.now() ? t('q_next', { h: hm(j.nextTry) }) : ''}${j.lastError ? ' · ' + esc(j.lastError) : ''}`;
  return `<div class="card"><b>🤖 ${t('q_title')} (${q.length})</b>${q.map(j => `<div class="qitem">
      <div>${esc(j.text)} <span class="mut">· ${fmtDate(j.date, { day: 'numeric', month: 'short' })} · ${mealLabel(j.meal)}</span></div><div class="mut">${state(j)}</div>
      <div class="row wrap" style="margin-top:6px"><button data-act="qretry" data-id="${j.id}">${t('q_retry')}</button><button data-act="qmanual" data-id="${j.id}">${t('q_manual')}</button><button class="bad" data-act="qdel" data-id="${j.id}">${t('delete')}</button></div></div>`).join('')}</div>`;
}

const geminiSettingsCard = () => {
  const g = S.meta.gemini || {};
  return acc('s:gemini', false, `🤖 ${t('gem_title')}`, g.key ? '✓' : '', `
    <label for="g_key" style="margin-top:0">${t('gem_key')}</label><input id="g_key" type="password" autocomplete="off" value="${esc(g.key || '')}" placeholder="AIza…">
    <label for="g_model">${t('gem_model')}</label><input id="g_model" value="${esc(g.model || GEMINI_DEFAULT_MODEL)}">
    <p class="mut">${t('gem_note')}</p>`);
};

document.addEventListener('keydown', e => {
  if (e.target.id === 'nltext' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const v = e.target.value.trim(); if (v) addNatural(v); }
});
