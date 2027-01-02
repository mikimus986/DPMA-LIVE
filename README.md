# DPMA LIVE

Živý informační systém fiktivní městské dopravy v Aně.

## Linky
- **17** – tmavě zelená; Škoda 45T, evidenční čísla 1501–1516.
- **22** – zelená.
- **23** – světle hnědá.
- **63** – oranžová.
- **74** – tmavě hnědá.

## Funkce
- Simulovaný provoz podle jízdních řádů uložených v `timetable.json`.
- Zobrazení tras, zastávek a pohybu vozidel na mapě.
- Přehled odjezdů a vozidel včetně čísel kurzů.
- Časová synchronizace s časovou zónou `Europe/Prague`.
- Responzivní rozhraní pro mobilní telefony i počítače.

## Provoz
Provozní doba a intervaly jednotlivých linek jsou definovány v `timetable.json`. U linky 17 platí pracovní interval 5 minut ve špičce, 7 minut mimo špičku a víkendový interval 10 minut. Jízdní řád linky 17 počítá s minimálně pětiminutovým pobytem vozidla na obou konečných.

## Mapa
Mapový podklad a trasy linek jsou vykreslovány v aplikaci. Trasy vozidel se řídí definovanými body a jízdními dobami v aplikaci.

## Poznámka
Zobrazené polohy jsou simulované a vypočítané z jízdních řádů; nejde o skutečná GPS data.
