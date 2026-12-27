'use strict';
// ═══ Localizzazione (it / en) ═════════════════════════════════════════════════
// - Tutte le stringhe dell'interfaccia stanno qui: t('chiave', {param}) con segnaposto {param}.
// - Date, mesi, giorni e numeri seguono la lingua attiva tramite Intl (fmtDate, fmtN).
// - I DATI dell'utente (nomi di alimenti, categorie, allenamenti) non vengono tradotti.
// - Gli id dei pasti salvati (colazione/pranzo/cena/snack) restano invariati: cambiano solo le etichette.

const I18N = {
  it: {
    app_title: 'Tracker alimentare',
    nav_day: 'Giorno', nav_analysis: 'Analisi', nav_foods: 'Alimenti', nav_settings: 'Impostazioni',
    meal_colazione: 'Colazione', meal_pranzo: 'Pranzo', meal_cena: 'Cena', meal_snack: 'Snack',
    m_carbo: 'Carboidrati', m_prot: 'Proteine', m_fat: 'Grassi', m_alc: 'Alcool', m_fib: 'Fibre',
    ab_carbo: 'C', ab_prot: 'P', ab_fat: 'G', ab_alc: 'A', ab_fib: 'F',
    kcal: 'Calorie', steps: 'Passi', steps_lc: 'passi', weight: 'Peso', weight_g: 'Peso (g)', target: 'Target',
    today: 'Oggi', yesterday: 'Ieri', tomorrow: 'Domani', day: 'Giorno', month: 'Mese',
    prev: 'Precedente', next: 'Successivo', prev_day: 'Giorno precedente', next_day: 'Giorno successivo', pick_date: 'Scegli una data',
    vs_target: 'vs target', no_data: 'nessun dato', not_set: 'non impostati',
    n_items_1: '{n} voce', n_items_n: '{n} voci', n_day_1: '{n} giorno', n_day_n: '{n} giorni', n_foods: '{n} alimenti in libreria',
    add_to: 'Aggiungi a {meal}', meal_empty: 'Nessuna voce. Tocca ＋ per aggiungerne una.',
    steps_weight: 'Passi e peso', copy_prev: 'Copia voci dal giorno precedente ({date})',
    copy_none: 'Il {date} non ha voci', copy_done: '{n} voci copiate dal {date}',
    hist_note: "Giorno importato dall'Excel: solo totali. Aggiungere una voce lo sostituisce con il dettaglio.",
    // analisi
    an_week: 'Settimana', an_month: 'Mese', an_year: 'Anno', an_custom: 'Periodo',
    an_week_full: 'Settimana', an_month_full: 'Mese', an_year_full: 'Anno', an_custom_full: 'Periodo personalizzato',
    an_avg_kcal: 'Media kcal al giorno', an_days: 'Giorni compilati', an_balance: 'Bilancio kcal', an_kg: 'Variazione stimata',
    an_macro_avg: 'Medie rispetto al target', an_detail: 'Dettaglio',
    an_empty_title: 'Nessun dato in questo periodo', an_empty_hint: 'Registra qualche giorno nel diario, oppure cambia periodo.', go_diary: 'Vai al diario di oggi',
    chart_day: 'Giorno', chart_avg: 'Media alla data', chart_avg_short: 'media', chart_target: 'Target',
    pk_pick_start: 'Tocca la data di inizio', pk_pick_end: 'tocca la data di fine',
    pk_last_n: 'Ultimi {n} gg', pk_this_month: 'Questo mese', pk_last_month: 'Mese scorso',
    pk_future_note: 'Le date future non sono selezionabili.', pk_too_long: 'Intervallo troppo lungo: massimo {n} giorni.',
    apply: 'Applica', cancel: 'Annulla', save: 'Salva', delete: 'Elimina', saved: 'Salvato',
    // dettatura / testo libero
    nl_label: 'Scrivi o detta cosa hai mangiato', nl_placeholder: 'es. 200g pollo e 2 uova a pranzo, 8500 passi, peso 84,2',
    nl_steps: 'passi {n}', nl_weight: 'peso {n} kg', was: 'era',
    inbox_title: 'Alexa (comandi vocali)', inbox_url: 'Indirizzo della casella (Worker)', inbox_token: 'Chiave di lettura', inbox_now: 'Controlla ora',
    inbox_note: 'I comandi detti ad Alexa restano in una casella online e vengono importati qui quando l\'app è aperta.',
    inbox_last: 'Ultimo controllo: {t}', inbox_never: 'Mai controllata', inbox_imported: '{n} comandi vocali importati', inbox_none: 'Nessun nuovo comando',
    inbox_missing: 'Inserisci indirizzo e chiave', inbox_offline: 'Sei offline', inbox_err_auth: 'Chiave non valida', inbox_err: 'Errore: {e}', nl_nothing: 'Non ho capito: riprova o aggiungi a mano',
    nl_hint: 'Invio per aggiungere', nl_add: 'Aggiungi', mic: 'Detta', mic_stop: 'Ferma',
    mic_unsupported: 'Dettatura non supportata: usa il microfono della tastiera',
    mic_err: 'Microfono: {e}', mic_denied: 'permesso negato', mic_nospeech: 'non ho sentito nulla', mic_network: 'serve la rete', mic_capture: 'microfono non disponibile',
    nl_done: '{n} aggiunti', nl_queued: ', {q} in coda 🤖', nl_by_time: ' (da orario)',
    q_title: 'In coda', q_retry: 'Riprova ora', q_manual: 'A mano', q_nokey: 'serve la chiave Gemini (Impostazioni)',
    q_failed: 'fallito: {e}', q_attempt: 'tentativo {a}/{m}', q_next: ', prossimo alle {h}',
    q_done: '{n} aggiunti: {text}',
    gem_title: 'Gemini (inserimento da testo)', gem_key: 'Chiave API (da aistudio.google.com/apikey)', gem_model: 'Modello',
    gem_note: "La chiave resta solo su questo telefono e non entra nei backup. Il testo delle frasi non risolte in locale viene inviato a Google. Se Gemini non risponde, l'app riprova per circa un'ora (mentre è aperta).",
    err_key_missing: 'Chiave Gemini mancante', err_empty_response: 'Risposta vuota o bloccata', err_invalid_json: 'JSON non valido', err_network: 'Rete: {e}', err_timeout: 'timeout',
    err_no_food: 'Nessun alimento riconosciuto', err_bad_item: 'Voce non valida: {n}', err_bad_nutr: 'Valori nutrizionali non validi: {n}',
    // alimenti
    search_food: 'Cerca alimento…', add_food: 'Nuovo alimento', no_cat: 'Senza categoria', cat_new: '📥 Nuovi alimenti',
    foods_empty: 'La libreria è vuota', foods_empty_hint: 'Importa un backup JSON dalle Impostazioni oppure aggiungi il primo alimento.',
    foods_none: 'Nessun risultato', foods_none_hint: 'Prova con un altro termine di ricerca.',
    edit_food: 'Modifica alimento', new_food: 'Nuovo alimento', name: 'Nome', category: 'Categoria', per_100: 'Valori per 100 g', piece_weight: 'Peso di 1 pezzo (g, opz.)',
    food_note: 'Le voci già registrate non cambiano: mantengono i valori del momento.', confirm_del_food: "Eliminare l'alimento? Le voci registrate restano.",
    err_name: 'Inserisci il nome', err_exists: 'Esiste già',
    // voce
    add_entry: 'Aggiungi voce', edit_entry: 'Modifica voce', food: 'Alimento', meal: 'Pasto', type_to_search: 'Scrivi per cercare…',
    not_in_library: 'Alimento non in libreria: inserisci i totali della porzione.', save_to_library: 'Salva in libreria (valori per 100 g)',
    err_food: "Inserisci l'alimento", err_weight: 'Inserisci il peso', err_kcal: 'Inserisci le kcal',
    // impostazioni
    language: 'Lingua', backup: 'Backup', sex: 'Sesso', sex_m: 'Uomo', sex_f: 'Donna', height: 'Altezza (cm)', age: 'Età',
    steps_target: 'Passi target', kcal_per_k: 'kcal / 1000 passi', deficit: 'Deficit (−) / Surplus (+)', fib_min: 'Fibre min (g)', alc_max: 'Alcool max (g)',
    workouts: 'Allenamenti', workout: 'allenamento', workout_new: 'Nuovo', sessions_wk: 'sess./sett.',
    tdee_line: 'BMR {bmr} + passi {steps} + allenamenti {work} = TDEE {tdee}.', macro_line: 'Macro target: C {c} g · P {p} g · G {f} g.',
    pct_warn: 'Le percentuali non sommano 100.', target_note: 'Il target vale per tutti i giorni (anche passati): cambiandolo, le % storiche si ricalcolano.',
    last_backup: 'Ultimo backup', never: 'mai', backup_note: 'I dati sono solo su questo telefono: fai un backup ogni tanto.',
    export_json: 'Esporta JSON', import_json: 'Importa JSON', version: 'Versione', backup_title: 'Backup tracker',
    backup_exported: 'Backup esportato', backup_imported: 'Backup importato', err_file: 'File non valido',
    confirm_import: 'Sostituire TUTTI i dati attuali con il backup?\n{f} alimenti, {e} voci, {d} giorni.',
  },
  en: {
    app_title: 'Food tracker',
    nav_day: 'Day', nav_analysis: 'Analysis', nav_foods: 'Foods', nav_settings: 'Settings',
    meal_colazione: 'Breakfast', meal_pranzo: 'Lunch', meal_cena: 'Dinner', meal_snack: 'Snack',
    m_carbo: 'Carbs', m_prot: 'Protein', m_fat: 'Fat', m_alc: 'Alcohol', m_fib: 'Fibre',
    ab_carbo: 'C', ab_prot: 'P', ab_fat: 'F', ab_alc: 'A', ab_fib: 'Fb',
    kcal: 'Calories', steps: 'Steps', steps_lc: 'steps', weight: 'Weight', weight_g: 'Weight (g)', target: 'Target',
    today: 'Today', yesterday: 'Yesterday', tomorrow: 'Tomorrow', day: 'Day', month: 'Month',
    prev: 'Previous', next: 'Next', prev_day: 'Previous day', next_day: 'Next day', pick_date: 'Pick a date',
    vs_target: 'vs target', no_data: 'no data', not_set: 'not set',
    n_items_1: '{n} item', n_items_n: '{n} items', n_day_1: '{n} day', n_day_n: '{n} days', n_foods: '{n} foods in library',
    add_to: 'Add to {meal}', meal_empty: 'No items yet. Tap ＋ to add one.',
    steps_weight: 'Steps & weight', copy_prev: 'Copy items from the previous day ({date})',
    copy_none: '{date} has no items', copy_done: '{n} items copied from {date}',
    hist_note: 'Day imported from Excel: totals only. Adding an item replaces them with the detail.',
    an_week: 'Week', an_month: 'Month', an_year: 'Year', an_custom: 'Custom',
    an_week_full: 'Week', an_month_full: 'Month', an_year_full: 'Year', an_custom_full: 'Custom period',
    an_avg_kcal: 'Average kcal per day', an_days: 'Days logged', an_balance: 'kcal balance', an_kg: 'Estimated change',
    an_macro_avg: 'Averages vs target', an_detail: 'Details',
    an_empty_title: 'No data in this period', an_empty_hint: 'Log a few days in the diary, or change the period.', go_diary: "Go to today's diary",
    chart_day: 'Day', chart_avg: 'Running average', chart_avg_short: 'avg', chart_target: 'Target',
    pk_pick_start: 'Tap the start date', pk_pick_end: 'tap the end date',
    pk_last_n: 'Last {n} d', pk_this_month: 'This month', pk_last_month: 'Last month',
    pk_future_note: 'Future dates cannot be selected.', pk_too_long: 'Range too long: {n} days maximum.',
    apply: 'Apply', cancel: 'Cancel', save: 'Save', delete: 'Delete', saved: 'Saved',
    nl_label: 'Type or dictate what you ate', nl_placeholder: 'e.g. 200g chicken and 2 eggs at lunch, 8500 steps, weight 84.2',
    nl_steps: 'steps {n}', nl_weight: 'weight {n} kg', was: 'was',
    inbox_title: 'Alexa (voice commands)', inbox_url: 'Mailbox address (Worker)', inbox_token: 'Read key', inbox_now: 'Check now',
    inbox_note: 'Commands spoken to Alexa wait in an online mailbox and are imported here when the app is open.',
    inbox_last: 'Last check: {t}', inbox_never: 'Never checked', inbox_imported: '{n} voice commands imported', inbox_none: 'No new commands',
    inbox_missing: 'Enter address and key', inbox_offline: 'You are offline', inbox_err_auth: 'Invalid key', inbox_err: 'Error: {e}', nl_nothing: 'Not understood: try again or add manually',
    nl_hint: 'Enter to add', nl_add: 'Add', mic: 'Dictate', mic_stop: 'Stop',
    mic_unsupported: "Dictation not supported: use your keyboard's microphone",
    mic_err: 'Microphone: {e}', mic_denied: 'permission denied', mic_nospeech: "didn't hear anything", mic_network: 'network needed', mic_capture: 'microphone unavailable',
    nl_done: '{n} added', nl_queued: ', {q} queued 🤖', nl_by_time: ' (by time)',
    q_title: 'Queued', q_retry: 'Retry now', q_manual: 'Manually', q_nokey: 'Gemini key needed (Settings)',
    q_failed: 'failed: {e}', q_attempt: 'attempt {a}/{m}', q_next: ', next at {h}',
    q_done: '{n} added: {text}',
    gem_title: 'Gemini (text input)', gem_key: 'API key (from aistudio.google.com/apikey)', gem_model: 'Model',
    gem_note: 'The key stays on this phone only and is not included in backups. Text the app cannot resolve locally is sent to Google. If Gemini is unavailable, the app keeps retrying for about an hour (while open).',
    err_key_missing: 'Gemini key missing', err_empty_response: 'Empty or blocked response', err_invalid_json: 'Invalid JSON', err_network: 'Network: {e}', err_timeout: 'timeout',
    err_no_food: 'No food recognised', err_bad_item: 'Invalid item: {n}', err_bad_nutr: 'Invalid nutrition values: {n}',
    search_food: 'Search food…', add_food: 'New food', no_cat: 'Uncategorised', cat_new: '📥 New foods',
    foods_empty: 'The library is empty', foods_empty_hint: 'Import a JSON backup from Settings or add your first food.',
    foods_none: 'No results', foods_none_hint: 'Try a different search term.',
    edit_food: 'Edit food', new_food: 'New food', name: 'Name', category: 'Category', per_100: 'Values per 100 g', piece_weight: 'Weight of 1 piece (g, opt.)',
    food_note: 'Existing entries do not change: they keep the values they had.', confirm_del_food: 'Delete this food? Logged entries are kept.',
    err_name: 'Enter a name', err_exists: 'Already exists',
    add_entry: 'Add item', edit_entry: 'Edit item', food: 'Food', meal: 'Meal', type_to_search: 'Type to search…',
    not_in_library: 'Food not in library: enter the totals for the portion.', save_to_library: 'Save to library (values per 100 g)',
    err_food: 'Enter the food', err_weight: 'Enter the weight', err_kcal: 'Enter the kcal',
    language: 'Language', backup: 'Backup', sex: 'Sex', sex_m: 'Male', sex_f: 'Female', height: 'Height (cm)', age: 'Age',
    steps_target: 'Steps target', kcal_per_k: 'kcal / 1000 steps', deficit: 'Deficit (−) / Surplus (+)', fib_min: 'Min fibre (g)', alc_max: 'Max alcohol (g)',
    workouts: 'Workouts', workout: 'workout', workout_new: 'New', sessions_wk: 'sessions/wk',
    tdee_line: 'BMR {bmr} + steps {steps} + workouts {work} = TDEE {tdee}.', macro_line: 'Macro targets: C {c} g · P {p} g · F {f} g.',
    pct_warn: 'Percentages do not add up to 100.', target_note: 'The target applies to every day (past ones too): changing it recalculates historical percentages.',
    last_backup: 'Last backup', never: 'never', backup_note: 'Data lives only on this phone: back it up from time to time.',
    export_json: 'Export JSON', import_json: 'Import JSON', version: 'Version', backup_title: 'Tracker backup',
    backup_exported: 'Backup exported', backup_imported: 'Backup imported', err_file: 'Invalid file',
    confirm_import: 'Replace ALL current data with the backup?\n{f} foods, {e} entries, {d} days.',
  },
};

const LOCALES = { it: 'it-IT', en: 'en-GB' };       // en-GB: giorno/mese, settimana da lunedì, 24 h (come in Italia)
let LANG = 'it';
const detectLang = () => (navigator.language || 'it').toLowerCase().startsWith('en') ? 'en' : 'it';
function setLang(l) { LANG = I18N[l] ? l : 'it'; document.documentElement.lang = LANG; }
const loc = () => LOCALES[LANG];

// t('chiave', {param}) — se manca in una lingua ripiega sull'italiano, poi sulla chiave stessa.
const t = (k, p) => {
  const s = I18N[LANG][k] ?? I18N.it[k] ?? k;
  return p ? s.replace(/\{(\w+)\}/g, (_, n) => p[n] ?? '') : s;
};
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const fmtN = (n, d = 0) => n == null || isNaN(n) ? '—' : new Intl.NumberFormat(loc(), { maximumFractionDigits: d }).format(n);
const fmtDate = (iso, opts) => new Date(iso + 'T12:00:00').toLocaleDateString(loc(), opts);
