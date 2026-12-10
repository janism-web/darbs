# Darba rīku portāls (Material 3 PWA — v10)

## Uzlabojumi (v10)
- **Iebūvēti SVG simboli (`m3-icons.js`):** Visas ikonas visās 3 lapās (`index.html`, `atskaites.html`, `rekini.html`) ielādējas 0 ms laikā bez ārējā Material Symbols fonta (novēršot neapstrādātu angļu vārdu rādīšanos un ekrānlasītāju troksni).
- **Android Ergonomika un Accessibility:** Semantisks darba moduļu saraksts ar stieptām saitēm, pēdējā izmantotā moduļa birka, dinamisks `<meta name="theme-color">` režīmiem, haptiskā atgriezeniskā saite (`navigator.vibrate`) un `:focus-visible` rāmji.
- **Service Worker (`sw.js`):** Atjaunināts kešs uz `darba-riki-m3-v10` (iekļaujot `m3-icons.js`).
