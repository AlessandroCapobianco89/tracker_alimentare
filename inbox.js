'use strict';
// ═══ Casella postale (Cloudflare Worker): importa i comandi vocali lasciati da Alexa ═══════════
// Alexa → skill → Worker (/push)  ···  app → Worker (/pull) → addNatural() → /ack
// L'app NON è raggiungibile dal cloud: è lei che va a ritirare i messaggi, quando è aperta
// (all'avvio, quando torna in primo piano, ogni 60 s, e col pulsante "Controlla ora").
// Ogni messaggio porta l'istante in cui è stato detto: giorno e pasto si decidono su quello, non sull'ora dell'import.

let inboxBusy = false;
const inboxCfg = () => S.meta.inbox || {};
const inboxUrl = p => inboxCfg().url.trim().replace(/\/+$/, '') + p;

async function pullInbox(manual) {
  const c = inboxCfg();
  if (!c.url || !c.token || inboxBusy) { if (manual && !(c.url && c.token)) toast(t('inbox_missing')); return; }
  if (navigator.onLine === false) { if (manual) toast(t('inbox_offline')); return; }
  inboxBusy = true;
  const auth = { Authorization: 'Bearer ' + c.token.trim() };
  try {
    const r = await fetch(inboxUrl('/pull'), { headers: auth, cache: 'no-store' });
    if (r.status === 401 || r.status === 403) throw new Error(t('inbox_err_auth'));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const msgs = ((await r.json()).messages || []).filter(m => m && m.id && typeof m.text === 'string').sort((a, b) => a.ts - b.ts);
    const seen = new Set(S.meta.inboxSeen || []);
    let n = 0;
    for (const m of msgs) {
      if (seen.has(m.id)) continue;                         // già importato (ack fallito la volta scorsa): non duplicare
      await addNatural(m.text, { at: new Date(m.ts), via: 'alexa', quiet: true });
      seen.add(m.id); n++;
      await setMeta('inboxSeen', [...seen].slice(-300));    // si segna subito: un'interruzione a metà non duplica nulla
    }
    if (msgs.length) await fetch(inboxUrl('/ack'), { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: msgs.map(m => m.id) }) });
    await setMeta('inboxStatus', { at: Date.now(), n, err: null });
    if (n) { toast('🗣️ ' + t('inbox_imported', { n })); if (S.ui.tab === 'day' && !$('#dlg').open) render(); }
    else if (manual) toast(t('inbox_none'));
    else if (S.ui.tab === 'settings') render();
  } catch (err) {
    await setMeta('inboxStatus', { at: Date.now(), n: 0, err: err.message });
    if (manual) toast(t('inbox_err', { e: err.message }));
  } finally { inboxBusy = false; }
}

const inboxSettingsCard = () => {
  const c = inboxCfg(), st = S.meta.inboxStatus;
  const status = st ? `${t('inbox_last', { t: new Date(st.at).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) })}${st.err ? ' · ⚠️ ' + esc(st.err) : ''}` : t('inbox_never');
  return acc('s:inbox', false, `🗣️ ${t('inbox_title')}`, c.url && c.token ? '✓' : '', `
    <p class="mut" style="margin-top:.5rem">${t('inbox_note')}</p>
    <label for="i_url">${t('inbox_url')}</label><input id="i_url" type="url" inputmode="url" autocomplete="off" value="${esc(c.url || '')}" placeholder="https://….workers.dev">
    <label for="i_token">${t('inbox_token')}</label><input id="i_token" type="password" autocomplete="off" value="${esc(c.token || '')}">
    <div class="row sp" style="margin-top:.75rem"><span class="mut">${status}</span><button class="pri" data-act="inboxnow">${t('inbox_now')}</button></div>`);
};
