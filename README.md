# Darba rīku portāls — Google Material Design 3 & Android UX

Visas lapas ir pārveidotas vienotā **Google Material Design 3 (M3)** dizaina sistēmā un optimizētas lietošanai uz **Android viedtālruņiem** un datoriem:

## Failu saraksts
- `index.html` — Portāla sākumlapa ar navigācijas kartītēm un gaišā/tumšā režīma pārslēgu.
- `atskaites.html` — Pārdošanas atskaišu veidotājs (Excel) un masveida drukas rinda (vairāki faili, kopijas, visas lapas) A4 izdrukai/PDF.
- `rekini.html` — PDF rēķinu korektora saskarne.
- `rekini-core.js` — apstrāde: īsta dzēšana, tabulu apvienošana, summu pārbaude (dompdf rēķini, arī vairākās lapās).
- `font-dejavu.js` — fonts līguma numuram un kopsummai (PDF tiek iegults tikai vajadzīgais).
- `sw.js` — bezsaistes kešs.
- `m3-theme.css` — Vienotais Material Design 3 stila kodols (48dp skārienmērķi, `100dvh` mobilais izkārtojums, Light/Dark režīms, M3 Snackbar).
- `manifest.json` — PWA konfigurācija, lai Android Chrome pārlūkā portālu varētu pievienot telefona sākuma ekrānam (*Add to Home Screen*) kā pilnvērtīgu aplikāciju.
