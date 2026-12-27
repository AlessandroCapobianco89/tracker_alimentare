# Tracker alimentare (PWA)

App web installabile su Android, 100% locale (IndexedDB), nessuna dipendenza da installare.

## Pubblicazione (una volta, gratis, senza software locale)
1. Crea un repository GitHub e carica **solo** questi file: `index.html style.css app.js nl.js inbox.js i18n.js analysis.js sw.js chart.umd.js manifest.webmanifest icon-192.png icon-512.png icon-maskable-512.png`.
   NON caricare `backup_iniziale.json` (contiene i tuoi dati).
2. Repo → Settings → Pages → Deploy from branch → `main` / root.
3. Dal telefono apri `https://<utente>.github.io/<repo>/` con Chrome → menu ⋮ → "Installa app".
4. Impostazioni → "Importa JSON" e scegli `backup_iniziale.json` (copialo sul telefono via Drive/cavo).

## Aggiornamenti
Dopo ogni modifica ai file cambia `VERSION` in `sw.js`, altrimenti il telefono resta sulla versione in cache.

## Dati
- Totali giornalieri e mensili sono calcolati dalle voci: modifica qualunque giorno e il mese si aggiorna.
- Backup: Impostazioni → Esporta JSON (condividi su Drive). Ripristino: Importa JSON.
- `migrate_excel.py` rigenera il JSON iniziale dall'Excel.
"# tracker_alimentare" 


