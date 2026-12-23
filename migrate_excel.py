"""Converte il foglio Excel nel backup JSON da importare nell'app (Impostazioni → Importa JSON).

Uso:  python migrate_excel.py "../excel/tracker_alimentare_2026 (1).xlsx" backup_iniziale.json
Richiede openpyxl (pip install openpyxl).

- 📚 Alimenti        → libreria alimenti (con categorie)
- Gennaio…Dicembre   → totali giornalieri storici (kcal già aggiustate coi passi, macro, passi)
- ⚙️ Target          → impostazioni (peso, altezza, età, passi, allenamenti, macro %, deficit)
"""
import json, sys, datetime
import openpyxl

src, dst = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(src, data_only=True)
MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre']
num = lambda v: round(float(v), 2) if isinstance(v, (int, float)) else 0

# ── Target
t = next(wb[n] for n in wb.sheetnames if 'Target' in n)
settings = {
    'sex': 'M', 'weight': num(t['C3'].value), 'height': num(t['C4'].value), 'age': num(t['C5'].value),
    'stepsTarget': num(t['C11'].value), 'kcalPerK': num(t['C12'].value),
    'workouts': [{'name': str(t.cell(r, 1).value), 'kcal': num(t.cell(r, 2).value), 'perWeek': num(t.cell(r, 3).value)}
                 for r in range(17, 21) if num(t.cell(r, 2).value) * num(t.cell(r, 3).value) > 0],
    'pct': {'carbo': num(t['B27'].value), 'prot': num(t['B28'].value), 'fat': num(t['B29'].value)},
    'deficit': num(t['C35'].value), 'fibMin': num(t['D31'].value), 'alcMax': num(t['D30'].value),
}
year = int(t['C9'].value)

# ── Libreria
lib = next(wb[n] for n in wb.sheetnames if 'Alimenti' in n)
foods, cat = [], ''
for r in range(4, 401):
    a, b = lib.cell(r, 1).value, lib.cell(r, 2).value
    if not a or a == 'Alimento':
        continue
    if not isinstance(b, (int, float)):
        cat = str(a).strip()
        continue
    foods.append({'id': f'f{len(foods) + 1}', 'name': str(a).strip(), 'cat': cat,
                  'kcal': num(b), 'carbo': num(lib.cell(r, 3).value), 'prot': num(lib.cell(r, 4).value),
                  'fat': num(lib.cell(r, 5).value), 'alc': num(lib.cell(r, 6).value), 'fib': num(lib.cell(r, 7).value),
                  'note': str(lib.cell(r, 10).value or '')})

# ── Giorni storici: C kcal, D carbo, E prot, F grassi, G alcool, H fibre, I passi
days = []
for mi, name in enumerate(MESI, 1):
    ws = wb[name]
    for i in range(31):
        row = 6 + i
        if i + 1 > (datetime.date(year + (mi == 12), mi % 12 + 1, 1) - datetime.date(year, mi, 1)).days:
            break
        kcal = ws.cell(row, 3).value
        if not isinstance(kcal, (int, float)) or kcal <= 0:
            continue
        steps = ws.cell(row, 9).value
        d = {'date': f'{year}-{mi:02d}-{i + 1:02d}',
             'hist': {'kcal': num(kcal), 'carbo': num(ws.cell(row, 4).value), 'prot': num(ws.cell(row, 5).value),
                      'fat': num(ws.cell(row, 6).value), 'alc': num(ws.cell(row, 7).value), 'fib': num(ws.cell(row, 8).value)}}
        if isinstance(steps, (int, float)):
            d['steps'] = int(steps)
        days.append(d)

# ── Voci di "Oggi" (se compilate): le importo come voci del giorno corrente non note → ignorate
out = {'app': 'tracker-alimentare', 'version': 1, 'exported': datetime.datetime.now().isoformat(),
       'settings': settings, 'foods': foods, 'entries': [], 'days': days}
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f'{len(foods)} alimenti, {len(days)} giorni storici, anno {year} → {dst}')
