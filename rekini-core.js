/* Rēķinu apstrādes kodols (dompdf rēķini).
   Neko neaizklāj: liekās instrukcijas tiek izdzēstas no PDF satura plūsmas,
   pārējās pārbīdītas. Ja kaut kas neatbilst gaidītajam, tiek izmesta kļūda. */
(function (root) {
  'use strict';

  const fail = (msg) => { throw new Error(msg); };
  const latin1 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return s; };

  // --- PDF satura plūsmas sadalīšana komandās ---
  function tokenize(s) {
    const cmds = [];
    let i = 0, args = [], start = -1, depth = 0;
    const ws = /\s/;
    while (i < s.length) {
      const c = s[i];
      if (ws.test(c)) { i++; continue; }
      if (start < 0) start = i;
      if (c === '[') { depth++; args.push('['); i++; continue; }
      if (c === ']') { depth--; args.push(']'); i++; continue; }
      if (c === '(') {
        let j = i + 1, level = 1, out = '';
        while (j < s.length) {
          const d = s[j];
          if (d === '\\') {
            const e = s[j + 1];
            const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
            const oct = /^[0-7]{1,3}/.exec(s.slice(j + 1, j + 4));
            if (oct) { out += String.fromCharCode(parseInt(oct[0], 8)); j += 1 + oct[0].length; continue; }
            out += map[e] !== undefined ? map[e] : e; j += 2; continue;
          }
          if (d === '(') level++;
          if (d === ')' && --level === 0) break;
          out += d; j++;
        }
        if (level !== 0) fail('Bojāta PDF teksta virkne.');
        args.push({ str: out }); i = j + 1; continue;
      }
      let j = i + 1;
      while (j < s.length && !ws.test(s[j]) && !'[]()/'.includes(s[j])) j++;
      const word = s.slice(i, j); i = j;
      if (depth > 0 || word[0] === '/' || /^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) { args.push(word); continue; }
      cmds.push({ op: word, args, raw: s.slice(start, i) });
      args = []; start = -1;
    }
    return cmds;
  }

  const ucs2 = (bin) => { let r = ''; for (let i = 0; i < bin.length; i += 2) r += String.fromCharCode((bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1)); return r; };
  const encodeStr = (text) => {
    let r = '';
    for (const ch of text) {
      const n = ch.charCodeAt(0);
      for (const b of [n >> 8, n & 255]) {
        const c = String.fromCharCode(b);
        r += c === '(' || c === ')' || c === '\\' ? '\\' + c : b === 13 ? '\\r' : c;
      }
    }
    return '(' + r + ')';
  };

  // Sagrupē komandas zīmējamos elementos: teksts, līnija, pārējais
  function parseItems(cmds) {
    const texts = [], lines = [], other = [], lineState = [];
    let fill = '0 0 0 rg', stroke = '0 0 0 RG';
    for (let i = 0; i < cmds.length; i++) {
      const c = cmds[i];
      if (c.op === 'rg') fill = c.raw;
      else if (c.op === 'RG') stroke = c.raw;
      else if (['w', 'J', 'j', 'd'].includes(c.op)) lineState.push(c.raw);
      else if (c.op === 'BT') {
        const [td, tf, tj, et] = cmds.slice(i + 1, i + 5);
        if (!td || td.op !== 'Td' || !tf || tf.op !== 'Tf' || !tj || tj.op !== 'TJ' || !et || et.op !== 'ET') fail('Neatpazīta teksta struktūra rēķinā.');
        const parts = tj.args.filter(a => typeof a === 'object');
        texts.push({ x: +td.args[0], y: +td.args[1], font: tf.args[0], size: +tf.args[1], fill,
          text: ucs2(parts.map(p => p.str).join('')), parts: parts.length, kern: tj.args.filter(a => typeof a === 'string' && !'[]'.includes(a)).reduce((a, n) => a + Number(n), 0), tf: tf.raw, tj: tj.raw });
        i += 4;
      } else if (c.op === 'm') {
        const l = cmds[i + 1], S = cmds[i + 2];
        if (!l || l.op !== 'l' || !S || S.op !== 'S') fail('Neatpazīta līnija rēķinā.');
        lines.push({ x1: +c.args[0], y1: +c.args[1], x2: +l.args[0], y2: +l.args[1], stroke });
        i += 2;
      } else if (['q', 'Q', 'cm', 'Do'].includes(c.op)) other.push(c.raw);
      else fail(`Neatpazīta PDF komanda "${c.op}". Šāds rēķina formāts nav pārbaudīts.`);
    }
    return { texts, lines, other, lineState };
  }

  const cents = (s, what) => {
    const m = /^(?:Eur)?(-?\d+)\.(\d{2})$/.exec(String(s).replace(/\s/g, ''));
    if (!m) fail(`Nevar nolasīt summu (${what}): "${s}"`);
    return (m[1].startsWith('-') ? -1 : 1) * (Math.abs(+m[1]) * 100 + +m[2]);
  };
  const money = (c) => (c / 100).toFixed(2);

  // Kolonnu robežas (pt): summa bez PVN, PVN, summa ar PVN
  const COLS = [{ key: 'bez', l: 387.14, r: 445.06 }, { key: 'pvn', l: 445.06, r: 502.97 }, { key: 'ar', l: 502.97, r: 560.89 }];
  const cellText = (texts, col) => texts.filter(t => t.x >= col.l && t.x < col.r).sort((a, b) => b.y - a.y || a.x - b.x).map(t => t.text).join('');

  const isH = (l) => Math.abs(l.y1 - l.y2) < 0.01;

  // Vienas lapas sadalījums: tabulu rindas (joslas ar kreiso malas līniju) un brīvais teksts
  function splitPage(page, left) {
    const segments = page.lines.filter(l => !isH(l) && Math.abs(l.x1 - left) < 2)
      .map(l => ({ hi: Math.max(l.y1, l.y2) - 0.35, lo: Math.min(l.y1, l.y2) + 0.35 }))
      .sort((a, b) => b.hi - a.hi);
    const rows = segments.map(({ hi, lo }) => ({
      top: hi, bottom: lo, height: hi - lo,
      texts: page.texts.filter(t => t.y < hi && t.y > lo),
      lines: page.lines.filter(l => isH(l)
        ? Math.abs(l.y1 - hi) < 1 || Math.abs(l.y1 - lo) < 1
        : (l.y1 + l.y2) / 2 < hi && (l.y1 + l.y2) / 2 > lo)
    }));
    const used = new Set(rows.flatMap(r => r.texts));
    return { rows, free: page.texts.filter(t => !used.has(t)) };
  }

  // Saliek visas lapas vienā secībā: augšdaļa, tabulas, teksts starp tām, apakšējais bloks
  function readInvoice(pages) {
    const head = pages[0].texts.find(t => t.text === 'PRECE vai pakalpojums');
    if (!head) fail('Pirmajā lapā nav atrasta preču tabula.');
    const left = head.x - 2;
    const events = [];
    pages.forEach((page, p) => {
      const { rows, free } = splitPage(page, left);
      [...rows.map(r => ({ y: r.top, row: r })), ...free.map(t => ({ y: t.y, text: t }))]
        .sort((a, b) => b.y - a.y || (a.text && b.text ? a.text.x - b.text.x : 0))
        .forEach(e => events.push({ ...e, page: p }));
    });

    const top = [], tables = [], gaps = [], pending = [];
    let open = null;
    for (const e of events) {
      if (e.text) {
        if (!tables.length && !open) top.push({ ...e.text, page: e.page });
        else if (open) fail(`Neatpazīts teksts tabulas vidū (${e.page + 1}. lapa): "${e.text.text}"`);
        else pending.push({ ...e.text, page: e.page });
        continue;
      }
      const row = e.row;
      const has = (v) => row.texts.some(t => t.text.trim() === v);
      if (has('PRECE vai pakalpojums')) {
        if (!open) { gaps.push(...pending.splice(0)); open = { header: row, rows: [], total: null }; }
        // citādi: lapas pārnesumā atkārtots virsraksts
      } else if (!open) {
        fail(`${e.page + 1}. lapā ir tabulas rinda bez virsraksta.`);
      } else if (has('Kopā')) {
        if (!open.rows.length) fail('Tabulā nav preču rindu.');
        open.total = row; open.endPage = e.page; tables.push(open); open = null;
      } else if (row.texts.length) {
        open.rows.push(row);
      }
    }
    if (open || !tables.length) fail('Kādai tabulai nav atrasta "Kopā" rinda.');
    if (top.some(t => t.page > 0)) fail('Neatpazīta rēķina augšdaļa.');
    return { top, tables, gaps, tail: pending };
  }

  async function processInvoice(input, ligumaNr, fontBytes, libs) {
    const { PDFLib, fontkit } = libs;
    const { PDFDocument, PDFArray, PDFName, decodePDFRawStream, rgb } = PDFLib;
    const doc = await PDFDocument.load(input, { updateMetadata: false });
    const sourcePages = doc.getPages();
    const { width, height } = sourcePages[0].getSize();
    const oldRefs = [];
    const fontMap = {};
    const pages = sourcePages.map((page, p) => {
      const contents = page.node.get(PDFName.of('Contents'));
      const resolved = doc.context.lookup(contents);
      const refs = resolved instanceof PDFArray ? resolved.asArray() : [contents];
      oldRefs.push(...refs);
      if (resolved instanceof PDFArray) oldRefs.push(contents);
      const source = refs.map(r => latin1(decodePDFRawStream(doc.context.lookup(r)).decode())).join('\n');
      const parsed = parseItems(tokenize(source));
      const fonts = page.node.Resources().lookup(PDFName.of('Font'));
      for (const t of parsed.texts) {
        const ref = String(fonts.get(PDFName.of(t.font.slice(1))));
        if (fontMap[t.font] && fontMap[t.font] !== ref) fail('Lapās atšķiras fontu numerācija, šāds rēķins nav pārbaudīts.');
        fontMap[t.font] = ref;
        t.baseFont = String(fonts.lookup(PDFName.of(t.font.slice(1))).get(PDFName.of('BaseFont')));
      }
      if (p > 0 && parsed.other.some(o => /Do$/.test(o))) fail(`${p + 1}. lapā ir attēls, šāds rēķins nav pārbaudīts.`);
      return parsed;
    });
    const { other, lineState } = pages[0];

    const { top, tables, gaps, tail } = readInvoice(pages);
    const first = tables[0];
    const headerKey = (t) => t.header.texts.map(x => x.text).sort().join('|');
    if (tables.some(t => headerKey(t) !== headerKey(first))) fail('Tabulām ir atšķirīgi virsraksti (piemēram, PVN likme), tās nedrīkst apvienot.');

    // Dzēšamajā zonā drīkst būt tikai saņēmēja bloks; viss cits aptur apstrādi
    const onlyRecipient = (zone) => zone.forEach(t => {
      if (t.text.trim() && !/^(Saņēmējs:|Piegādes adrese:)/.test(t.text)) fail(`Neatpazīts teksts pie saņēmēja datiem: "${t.text}"`);
    });
    onlyRecipient(gaps);

    // --- Summu pārbaude PIRMS jebkādām izmaiņām ---
    const grand = { bez: 0, pvn: 0, ar: 0 };
    tables.forEach((t, n) => {
      for (const col of COLS) {
        const sum = t.rows.reduce((a, row) => a + cents(cellText(row.texts, col), `tabula ${n + 1}, rinda`), 0);
        const total = cents(cellText(t.total.texts, col), `tabula ${n + 1}, Kopā`);
        if (sum !== total) fail(`Tabulā Nr.${n + 1} rindu summa ${money(sum)} nesakrīt ar "Kopā" ${money(total)}.`);
        grand[col.key] += total;
      }
    });
    const below = tail;
    const official = {}, warnings = [];
    const summaryValue = (prefix) => {
      const label = below.find(t => t.text.startsWith(prefix));
      if (!label) fail(`Nav atrasta rinda "${prefix}".`);
      const same = below.filter(t => t.page === label.page && Math.abs(t.y - label.y) < 1).sort((a, b) => a.x - b.x).map(t => t.text).join('');
      return cents(same.slice(prefix.length), prefix);
    };
    for (const [prefix, key] of [['Summa:', 'bez'], ['PVN:', 'pvn'], ['Summa apmaksai:', 'ar']]) {
      const v = summaryValue(prefix);
      official[key] = v;
      const diff = Math.abs(v - grand[key]);
      // summai ar PVN jāsakrīt precīzi; sadalījumā bez PVN / PVN pieļaujama noapaļošana līdz 5 centiem
      if (diff > (key === 'ar' ? 0 : 5)) fail(`"${prefix}" ${money(v)} nesakrīt ar tabulu kopsummu ${money(grand[key])}.`);
      if (diff) warnings.push(`"${prefix}" rēķinā ${money(v)}, tabulu summa ${money(grand[key])} (noapaļošana)`);
    }
    if (official.bez + official.pvn !== official.ar) fail('Rēķina apakšā "Summa" + "PVN" nav vienāds ar "Summa apmaksai".');

    // --- Augšējā daļa: bez svītrkoda, maksāšanas norādes un saņēmēja ---
    const firstTop = first.header.top;
    const unwanted = (t) => t.baseFont.includes('Code128') ||
      /^(SANTA\/|Rēķinu iespējams apmaksāt|Maxima, Narvesen)/.test(t.text);
    const recipient = top.find(t => t.text.startsWith('Saņēmējs:'));
    const cut = recipient ? recipient.y + 1 : firstTop;
    if (recipient) onlyRecipient(top.filter(t => t.y <= cut && !unwanted(t)));
    const keptTop = top.filter(t => t.y > cut && !unwanted(t));

    // --- Summu bloks: katras rindas labā mala = tabulas labā mala ---
    // platumu mēra pēc paša rēķina fonta platumu tabulas
    const widths = {};
    const fontWidths = (name) => {
      if (widths[name]) return widths[name];
      const fonts = sourcePages[0].node.Resources().lookup(PDFName.of('Font'));
      const cid = fonts.lookup(PDFName.of(name.slice(1))).lookup(PDFName.of('DescendantFonts')).lookup(0);
      const dw = cid.lookup(PDFName.of('DW'));
      const w = cid.lookup(PDFName.of('W'));
      const map = new Map();
      const num = (o) => doc.context.lookup(o).asNumber();
      for (let i = 0; w && i < w.size();) {
        const from = num(w.get(i)), next = doc.context.lookup(w.get(i + 1));
        if (next instanceof PDFArray) { next.asArray().forEach((v, k) => map.set(from + k, num(v))); i += 2; }
        else { for (let c = from; c <= next.asNumber(); c++) map.set(c, num(w.get(i + 2))); i += 3; }
      }
      return (widths[name] = { map, dw: dw ? dw.asNumber() : 1000 });
    };
    const textWidth = (t) => {
      const { map, dw } = fontWidths(t.font);
      let units = -t.kern;
      for (let i = 0; i < t.text.length; i++) units += map.has(t.text.charCodeAt(i)) ? map.get(t.text.charCodeAt(i)) : dw;
      return units * t.size / 1000;
    };
    const tableRight = Math.max(...first.total.lines.filter(l => !isH(l)).map(l => l.x1)); // labā vertikālā līnija
    for (const label of tail.filter(t => /^(Summa:|PVN:|Summa apmaksai:)/.test(t.text))) {
      const line = tail.filter(t => t.page === label.page && Math.abs(t.y - label.y) < 1 && t.x >= label.x && t.text.trim());
      const dx = tableRight - Math.max(...line.map(t => t.x + textWidth(t)));
      tail.filter(t => t.page === label.page && Math.abs(t.y - label.y) < 1 && t.x >= label.x).forEach(t => { t.x += dx; });
    }

    // Preces nosaukums: pēc perioda izņemšanas pievelk tālāko tekstu un, ja ietilpst, apvieno divas rindiņas vienā
    const nameRight = Math.min(...first.header.lines.filter(l => !isH(l) && l.x1 > first.header.lines[0].x1 && l.x1 > 100).map(l => l.x1));
    const period = /\s*\(\d{2}\.\d{4}\s*-\s*\d{2}\.\d{4}\)/;
    const tidyRow = (row) => {
      let texts = row.texts.map(t => ({ ...t }));
      let lines = row.lines.map(l => ({ ...l })), height = row.height;
      const inName = (t) => t.x < nameRight;
      const sameLine = (a, b) => Math.abs(a.y - b.y) < 1;
      for (const t of [...texts]) {
        if (!inName(t) || !period.test(t.text)) continue;
        if (t.parts !== 1) fail('Neizdodas droši noņemt periodu no preces nosaukuma.');
        const before = textWidth(t);
        const rest = t.text.replace(period, '');
        const following = texts.filter(o => o !== t && inName(o) && sameLine(o, t) && o.x > t.x);
        if (rest.trim()) {
          t.text = rest; t.tj = `[${encodeStr(rest)}] TJ`; t.kern = 0;
          following.forEach(o => { o.x -= before - textWidth(t); });
        } else {
          const next = following.filter(o => o.text.trim()).sort((a, b) => a.x - b.x)[0];
          const dx = next ? next.x - t.x : 0;
          texts = texts.filter(o => o !== t && !(following.includes(o) && !o.text.trim() && next && o.x < next.x));
          following.forEach(o => { o.x -= dx; });
        }
      }
      const name = texts.filter(inName);
      const baselines = [...new Set(name.map(t => Math.round(t.y * 10) / 10))].sort((a, b) => b - a);
      if (baselines.length === 2) {
        const upper = name.filter(t => Math.abs(t.y - baselines[0]) < 1).sort((a, b) => a.x - b.x);
        const lower = name.filter(t => Math.abs(t.y - baselines[1]) < 1).sort((a, b) => a.x - b.x);
        const end = upper[upper.length - 1];
        const space = /\s$/.test(end.text) ? 0 : end.size * 0.318;
        const start = end.x + textWidth(end) + space;
        const lowerWidth = Math.max(...lower.map(t => t.x + textWidth(t))) - lower[0].x;
        if (start + lowerWidth <= nameRight - 1) {
          const shift = start - lower[0].x, delta = baselines[0] - baselines[1];
          lower.forEach(t => { t.x += shift; t.y = end.y; });
          texts.filter(t => !inName(t)).forEach(t => { t.y = end.y; });
          const lowY = row.bottom + 1;
          lines.forEach(l => {
            if (isH(l)) { if (l.y1 < lowY) { l.y1 += delta; l.y2 += delta; } }
            else if (l.y1 < l.y2) l.y1 += delta; else l.y2 += delta;
          });
          height -= delta;
        }
      }
      return { texts, lines, height, top: row.top };
    };

    // --- Izkārtojums: viena tabula, vajadzības gadījumā vairākās lapās ---
    const MARGIN = 30, PAGE_TOP = height - 34, LINE = 13.83;
    const out = [{ texts: [...keptTop], lines: pages[0].lines.filter(l => Math.min(l.y1, l.y2) > firstTop + 1), draws: [] }];
    const current = () => out[out.length - 1];
    const place = (item, dy) => {
      item.texts.forEach(t => current().texts.push({ ...t, y: t.y + dy }));
      (item.lines || []).forEach(l => current().lines.push({ ...l, y1: l.y1 + dy, y2: l.y2 + dy }));
    };

    // apakšējais bloks: lapas pārnesumu aizstāj ar parastu rindstarpu
    let offset = 0, prev = null;
    const tailTexts = tail.map(t => {
      if (prev && t.page !== prev.page) offset = (prev.y + prev.offset - LINE) - t.y;
      prev = { page: t.page, y: t.y, offset };
      return { ...t, y: t.y + offset };
    });
    const summaryTop = tailTexts[0];
    if (!summaryTop) fail('Aiz tabulām nav atrastas summas.');
    // attālums no pēdējās tabulas apakšas līdz apakšējam blokam (kā oriģinālā)
    const lastTable = tables[tables.length - 1];
    const spaceAbove = summaryTop.page === lastTable.endPage ? lastTable.total.bottom - summaryTop.y : 44;
    const tailHeight = spaceAbove + (summaryTop.y - Math.min(...tailTexts.map(t => t.y)));

    let cursor = firstTop;
    const header = () => { place(first.header, cursor - first.header.top); cursor -= first.header.height; };
    const newPage = () => { out.push({ texts: [], lines: [], draws: [] }); cursor = PAGE_TOP; };
    header();

    const allRows = tables.flatMap(t => t.rows).map(tidyRow);
    let rowsOnPage = 0;
    allRows.forEach((row, index) => {
      // nākamajā lapā līdzi pāriet vismaz 3 rindas, ne viena vientuļa
      const ending = index >= allRows.length - 3;
      const need = ending ? allRows.slice(index).reduce((a, r) => a + r.height, 0) + first.total.height + tailHeight : row.height;
      if (cursor - need < MARGIN && rowsOnPage > 0) { newPage(); header(); rowsOnPage = 0; }
      place(row, cursor - row.top);
      cursor -= row.height;
      rowsOnPage++;
    });

    // "Kopā" rinda: vienai tabulai oriģinālā, vairākām ar aprēķinātu summu
    const merged = tables.length > 1;
    const totalDy = cursor - first.total.top;
    place({ texts: first.total.texts.filter(t => !merged || t.x < COLS[0].l), lines: first.total.lines }, totalDy);
    if (merged) {
      const baseline = first.total.texts.find(t => t.text.trim() === 'Kopā').y + totalDy;
      for (const col of COLS) current().draws.push({ col, y: baseline, value: (col.key === 'ar' ? 'Eur ' : '') + money(official[col.key]) });
    }
    cursor -= first.total.height;
    place({ texts: tailTexts }, cursor - spaceAbove - summaryTop.y);
    if (out.some(p => p.texts.some(t => t.y < 15))) fail('Saturs neietilpst lapā, apstrādājiet ar roku.');

    // --- Jaunas satura plūsmas; vecās tiek izdzēstas no faila ---
    const resources = sourcePages[0].node.Resources();
    for (let i = sourcePages.length - 1; i >= 0; i--) doc.removePage(i);
    oldRefs.forEach(r => doc.context.delete(r));

    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(fontBytes, { subset: true });
    const f = (n) => n.toFixed(3);
    const outPages = out.map((content, i) => {
      const page = doc.addPage([width, height]);
      page.node.set(PDFName.of('Resources'), resources);
      const stream = [...(i === 0 ? other : []), ...new Set(lineState),
        ...content.lines.map(l => `${l.stroke}\n${f(l.x1)} ${f(l.y1)} m ${f(l.x2)} ${f(l.y2)} l S`),
        ...content.texts.map(t => `${t.fill}\nBT ${f(t.x)} ${f(t.y)} Td ${t.tf} ${t.tj} ET`)].join('\n');
      const bytes = Uint8Array.from(stream, ch => ch.charCodeAt(0) & 255);
      page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(bytes)));
      return page;
    });
    const draw = (page, text, x, y, size = 9) => page.drawText(text, { x, y, size, font, color: rgb(0, 0, 0) });
    out.forEach((content, i) => content.draws.forEach(d => {
      const size = Math.min(9, 9 * (d.col.r - d.col.l - 2) / font.widthOfTextAtSize(d.value, 9));
      draw(outPages[i], d.value, (d.col.l + d.col.r - font.widthOfTextAtSize(d.value, size)) / 2, d.y, size);
    }));

    const contract = String(ligumaNr || '').trim();
    if (contract) {
      const buyer = keptTop.find(t => t.text.startsWith('Pircējs:'));
      if (!buyer) fail('Nav atrasta rinda "Pircējs:", nevar pievienot līguma numuru.');
      const lastBuyer = keptTop.filter(t => t.y <= buyer.y && t.x < 300).reduce((a, b) => (b.y < a.y ? b : a));
      const y = lastBuyer.y - LINE;
      if (y < firstTop + 4) fail('Zem pircēja adreses nav vietas līguma numuram.');
      draw(outPages[0], contract, lastBuyer.x, y);
    }

    return { bytes: await doc.save(), tables: tables.length, rows: allRows.length, pages: out.length, total: money(grand.ar), warnings };
  }

  root.processInvoice = processInvoice;
})(typeof window !== 'undefined' ? window : globalThis);
