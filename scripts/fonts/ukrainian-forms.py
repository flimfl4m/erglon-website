"""Ukrainian letterforms for Sofia Sans and Sofia Sans Condensed (run once; the output is committed).

The fonts' default Cyrillic letters are the Bulgarian forms (д with a descender, л as Λ, т like m ...). The
standard forms are reached only through `locl` under the Russian language system (RUS), and a browser shaping
Ukrainian text (lang="uk", OpenType language UKR) finds no UKR entry, so Ukrainian pages got Bulgarian letters.
This adds a UKR language system to the Cyrillic script that uses the same features as RUS. Browsers map lang="uk"
to UKR themselves: Ukrainian text gets the standard forms, Bulgarian (lang="bg") keeps its own, nothing else
changes. The fonts are under the SIL Open Font License with no Reserved Font Name, which allows this.

    python3 -m venv .venv && .venv/bin/pip install fonttools brotli
    .venv/bin/python scripts/fonts/ukrainian-forms.py

Reads the Fontsource Cyrillic subsets in node_modules and writes src/assets/fonts/ (src/styles/fonts.css uses them).
"""
import copy
import pathlib

from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'src/assets/fonts'
FAMILIES = ['sofia-sans', 'sofia-sans-condensed']


def add_ukrainian(font: TTFont) -> bool:
    gsub = font['GSUB'].table
    for record in gsub.ScriptList.ScriptRecord:
        if record.ScriptTag != 'cyrl':
            continue
        script = record.Script
        by_tag = {r.LangSysTag: r for r in script.LangSysRecord}
        if 'UKR ' in by_tag:
            return False
        ukr = otTables.LangSysRecord()
        ukr.LangSysTag = 'UKR '
        ukr.LangSys = copy.deepcopy(by_tag['RUS '].LangSys)
        script.LangSysRecord.append(ukr)
        script.LangSysRecord.sort(key=lambda r: r.LangSysTag)
        script.LangSysCount = len(script.LangSysRecord)
        return True
    raise SystemExit('no Cyrillic script in GSUB')


OUT.mkdir(parents=True, exist_ok=True)
for family in FAMILIES:
    name = f'{family}-cyrillic-wght-normal.woff2'
    font = TTFont(ROOT / 'node_modules/@fontsource-variable' / family / 'files' / name)
    changed = add_ukrainian(font)
    font.flavor = 'woff2'
    font.save(OUT / name)
    check = TTFont(OUT / name)
    tags = [r.LangSysTag for s in check['GSUB'].table.ScriptList.ScriptRecord if s.ScriptTag == 'cyrl' for r in s.Script.LangSysRecord]
    print(f'{name}: {"UKR added" if changed else "already had UKR"}; cyrl languages {tags}')
