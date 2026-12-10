// ============================================================
// Közös karaoke-kód a vezérlőhöz és a nézőhöz.
// (Ezt a fájlt nem kell szerkeszteni.)
//
//  - LRC fájl beolvasása (sima és szavanként időzített változat is)
//  - a szöveg kirajzolása: előző sor, aktuális sor (szótagonként
//    sárgul), és alatta a következő két sor
//  - visszaszámlálás az első sor előtt (max. 5 mp)
//  - [highlight:line] az LRC-ben: az aktuális sor egyszerre sárgul (nem szótagonként)
// ============================================================

const KARAOKE_COUNTDOWN = 5;   // ennyi másodperccel az első sor előtt indul a visszaszámlálás

function parseLrcTime(s){
  const m = /^(\d+):(\d+(?:[.,]\d+)?)$/.exec(s.trim());
  return m ? parseInt(m[1], 10) * 60 + parseFloat(m[2].replace(',', '.')) : null;
}

function parseLrc(text){
  const meta = {}, lines = [];
  text.replace(/^﻿/, '').split(/\r?\n/).forEach(raw => {
    let rest = raw, times = [], m;
    while((m = /^\s*\[([^\]]*)\]/.exec(rest))){
      const tag = m[1], t = parseLrcTime(tag);
      if(t !== null) times.push(t);
      else { const mm = /^(\w+)\s*:(.*)$/.exec(tag); if(mm) meta[mm[1].toLowerCase()] = mm[2].trim(); }
      rest = rest.slice(m[0].length);
    }
    if(!times.length) return;
    // szavankénti időbélyegek: <mm:ss.xx>szótag
    const syl = [];
    const re = /<([^>]*)>([^<]*)/g;
    const first = rest.indexOf('<');
    if(first > 0) syl.push({ t: null, s: rest.slice(0, first) });
    let w;
    while((w = re.exec(rest))){
      const t = parseLrcTime(w[1]);
      if(t !== null && w[2] !== '') syl.push({ t, s: w[2] });
    }
    times.forEach((t, k) => {
      let parts;
      if(syl.length && k === 0) parts = syl.map(x => ({ t: x.t === null ? t : x.t, s: x.s }));
      else parts = [{ t, s: rest.replace(/<[^>]*>/g, '') }];
      lines.push({ t, syl: parts });
    });
  });
  lines.sort((a, b) => a.t - b.t);
  // Mikor ér véget egy sor? Az LRC csak a szótagok kezdetét tárolja, ezért becsüljük:
  // utolsó szótag + a sor szótagjainak szokásos hossza × 1,5 (0,5 … 2 mp között)
  lines.forEach((l, k) => {
    const ts = l.syl.map(x => x.t), gaps = [];
    for(let j = 1; j < ts.length; j++) gaps.push(ts[j] - ts[j - 1]);
    gaps.sort((a, b) => a - b);
    const med = gaps.length ? gaps[gaps.length >> 1] : 0.6;
    let end = ts[ts.length - 1] + Math.min(2, Math.max(0.5, med * 1.5));
    if(lines[k + 1]) end = Math.min(end, lines[k + 1].t);
    l.end = end;
  });
  // a dal hossza: [length:] mezőből, ha nincs, az utolsó szótag + 10 mp
  let length = meta.length ? parseLrcTime(meta.length) : null;
  if(!length && lines.length){ const l = lines[lines.length - 1]; length = l.syl[l.syl.length - 1].t + 10; }
  return { meta, lines, length, timing: karaokeTiming(meta) };
}

// ---------- Tempótérkép ----------
// A MIDI menet közben válthat tempót (és ritkán ütemmutatót). Ha a dal fájljában van
// [tempomap:mp=BPM;mp=BPM;…] (és [metermap:mp=3/4;…]), az ütemhossz minden helyen a valódi;
// ha nincs, végig a [tempo:] / [meter:] érvényes (mint régen).
// "Negyed" = a BPM egysége (a MIDI tempó negyedhangra vonatkozik).
function karaokeTiming(meta){
  meta = meta || {};
  const base = parseFloat(meta.tempo) > 0 ? parseFloat(meta.tempo) : 120;
  const list = (s, f) => String(s || '').split(/[;,]/).map(x => x.split('=')).map(([a, b]) => ({ t: parseFloat(a), v: f(b) }))
    .filter(x => x.t >= 0 && x.v).sort((a, b) => a.t - b.t);
  const tm = list(meta.tempomap, b => parseFloat(b) > 0 ? parseFloat(b) : null);
  if(!tm.length || tm[0].t > 0.001) tm.unshift({ t: 0, v: base });
  let q = 0; tm.forEach((x, i) => { if(i) q += (x.t - tm[i - 1].t) * tm[i - 1].v / 60; x.q = q; });
  const mm = list(meta.metermap, b => /^\s*\d+\/\d+\s*$/.test(b || '') ? b.trim() : null);
  if(!mm.length || mm[0].t > 0.001) mm.unshift({ t: 0, v: meta.meter || '4/4' });
  const at = (L, t) => { let s = L[0]; for(const x of L){ if(x.t <= t + 1e-9) s = x; else break; } return s; };
  const qpb = m => { const [n, d] = String(m).split('/').map(Number); const v = (n > 0 ? n : 4) * 4 / (d > 0 ? d : 4); return v > 0 ? v : 4; };
  // a leghosszabb ideig szóló tempó (a vezérlő ezt írja ki "eredeti" BPM-nek)
  const dur = {}; tm.forEach((x, i) => { const e = tm[i + 1] ? tm[i + 1].t : x.t + 60; dur[x.v] = (dur[x.v] || 0) + e - x.t; });
  const main = tm.length > 1 ? +Object.keys(dur).sort((a, b) => dur[b] - dur[a])[0] : base;
  const T = {
    hasMap: tm.length > 1 || mm.length > 1,
    mainBpm: main,
    bpmAt: t => at(tm, t).v,
    meterAt: t => at(mm, t).v,
    barQ: t => qpb(at(mm, t).v),                                 // ütem hossza negyedekben
    barSec: t => qpb(at(mm, t).v) * 60 / at(tm, t).v,            // ütem hossza másodpercben (ott, ahol vagyunk)
    beatAt: t => { const s = at(tm, t); return s.q + (t - s.t) * s.v / 60; },   // eltelt negyedek
    timeAtBeat: b => { let s = tm[0]; for(const x of tm){ if(x.q <= b + 1e-9) s = x; else break; } return s.t + (b - s.q) * 60 / s.v; }
  };
  return T;
}

// ---------- Szöveg nélküli részek kihagyása ----------
// Élőben nincs alatta MIDI-zene: Ferenc harmonikán kíséri az akkordok alapján, a nézők énekelnek.
// Ezért az előjáték, a hosszú közjátékok és az utójáték alapból lerövidül: ahol nincs szöveg,
// legfeljebb kb. 2 ütemnyi (min. 4 mp) szünet marad. Mindig egész ütemeket vágunk ki, így a
// metronóm-LED üteme nem csúszik el. A vezérlőn kérésre kikapcsolható (teljes hossz).
//
// Szünet a dal KÖZEPÉN (versszakok között) — a vezérlőn választható, a nézőknél is így megy:
//   'none'   = nincs szünet (ALAPÉRTELMEZÉS): a következő sor rögtön jön (1 ütemnél kevesebb marad)
//   'short'  = rövid, kb. 1 ütem a levegővételhez, visszaszámlálás nélkül
//   'chords' = 2 ütem; a vezérlőn látszanak a közjáték akkordjai, és ütésre visszaszámol (4-3-2-1)
// Az előjáték (2 ütem + visszaszámlálás) és az utójáték mindhárom esetben ugyanaz marad.
const KARAOKE_GAP_MODES = ['none', 'short', 'chords'];
const KARAOKE_GAP_BARS = 2;   // legalább ennyi ütem szünet marad
const KARAOKE_GAP_MIN = 4;    // … és legalább ennyi másodperc (gyors daloknál több ütem)
const KARAOKE_MID_MIN_BARS = 2;   // dal közben ennél rövidebb szünetet nem vágunk (kitartott hang, nem közjáték)
function karaokeBar(meta){                 // egy ütem hossza másodpercben ([tempo:] és [meter:] alapján)
  const bpm = parseFloat(meta && meta.tempo) > 0 ? parseFloat(meta.tempo) : 120;
  const [n, d] = ((meta && meta.meter) || '4/4').split('/').map(Number);
  return (n > 0 ? n : 4) * (4 / (d > 0 ? d : 4)) * 60 / bpm;
}
function compressKaraoke(lrc, chords, gapMode){
  if(!lrc || !lrc.lines.length) return { lrc, chords };
  if(!KARAOKE_GAP_MODES.includes(gapMode)) gapMode = 'none';
  const TM = lrc.timing || karaokeTiming(lrc.meta), L = lrc.lines, cuts = [];
  // Az ütemeket "negyedekben" számoljuk a tempótérkép szerint, így tempóváltásnál is pontosan
  // egész ütemek esnek ki, és a ritmus nem csúszik el.
  const keepBars = t => Math.max(KARAOKE_GAP_BARS, Math.ceil(KARAOKE_GAP_MIN / TM.barSec(t)));   // egész ütemek
  // dal közben ennyi marad: 'none' → 0 (csak a töredék ütem), 'short' → 1 ütem, 'chords' → mint fent
  const keepMid = t => gapMode === 'chords' ? keepBars(t) : gapMode === 'short' ? 1 : 0;
  const cut = (from, to, middle) => {
    const bq = TM.barQ(from), qf = TM.beatAt(from), qt = TM.beatAt(to);
    // Dal közben csak a valódi közjátékot (legalább 2 ütem szöveg nélkül) vágjuk. Rövidebb szünet
    // többnyire csak egy hosszan kitartott hang (a sor vége csak becsült), és ha abból egy ütemet
    // kivágnánk, a szöveg egy ütemmel előreugrana a zenéhez / Ferenc játékához képest.
    if(middle && (qt - qf) / bq < KARAOKE_MID_MIN_BARS) return;
    const n = Math.floor((qt - qf) / bq - (middle ? keepMid(from) : keepBars(from)) + 1e-6);
    if(n < 1) return;
    const lenQ = n * bq, aq = middle ? qf + (qt - qf - lenQ) / 2 : qf;
    cuts.push([middle ? TM.timeAtBeat(aq) : from, TM.timeAtBeat(aq + lenQ)]);
  };
  cut(0, L[0].t, false);                                              // előjáték
  for(let k = 0; k + 1 < L.length; k++) cut(L[k].end, L[k + 1].t, true); // közjátékok
  const map = t => {
    let s = 0;
    for(const [a, b] of cuts){ if(t >= b) s += b - a; else if(t > a) return a - s; else break; }
    return t - s;
  };
  const lines = L.map(l => Object.assign({}, l, { t: map(l.t), end: map(l.end), syl: l.syl.map(x => ({ t: map(x.t), s: x.s })) }));
  const lastEnd = lines[lines.length - 1].end, lastOrig = L[L.length - 1].end;
  const length = Math.min(lrc.length ? map(lrc.length) : Infinity, lastEnd + keepBars(lastOrig) * TM.barSec(lastOrig));   // utójáték
  let ch = chords;
  if(chords){
    ch = [];
    // A kivágott részben lévő akkordok a vágás helyére kerülnének; ezek közül csak az marad,
    // amelyik utána legalább egy ütemig szól (különben pl. egy fél másodperces "C" villanna fel).
    const inCut = t => cuts.some(([a, b]) => t >= a && t < b);
    let lastCut = false;
    for(const c of chords){
      const x = { t: map(c.t), c: c.c };
      if(x.t > length) break;
      if(ch.length && lastCut && x.t - ch[ch.length - 1].t < TM.barSec(c.t) - 1e-3) ch[ch.length - 1] = x; else ch.push(x);
      lastCut = inCut(c.t);
    }
    ch = ch.filter((x, i) => i === 0 || x.c !== ch[i - 1].c);
  }
  // a lerövidített idővonal tempója: visszaszámoljuk az eredeti időre (a kivágások egész ütemek,
  // így az ütés helye az ütemen belül ugyanaz marad)
  const unmap = tc => { let s = 0; for(const [a, b] of cuts){ if(tc + s >= a) s += b - a; else break; } return tc + s; };
  const timing = Object.assign({}, TM, {
    bpmAt: t => TM.bpmAt(unmap(t)), meterAt: t => TM.meterAt(unmap(t)), barQ: t => TM.barQ(unmap(t)),
    barSec: t => TM.barSec(unmap(t)), beatAt: t => TM.beatAt(unmap(t)), timeAtBeat: null
  });
  return { lrc: Object.assign({}, lrc, { lines, length, compressed: true, gapMode, timing }), chords: ch };
}

// Kirajzoló: előző sor, aktuális sor, alatta a következő sorok.
//   opts.next: hány következő sor látszódjon (szám), vagy 'auto' = amennyi kifér (min. opts.min)
// Akkordokat csak akkor mutat, ha setChords()-szal kap — ezt csak a vezérlő hívja, a néző nem.
function KaraokeView(box, opts){
  opts = opts || {};
  box.classList.add('kv');
  box.innerHTML = '<div class="kv-prev"></div><div class="kv-cur"></div><div class="kv-nexts"></div>';
  const el = { prev: box.querySelector('.kv-prev'), cur: box.querySelector('.kv-cur') };
  const nextsBox = box.querySelector('.kv-nexts');
  let nexts = [];
  function makeNexts(n){
    nextsBox.innerHTML = ''; nexts = [];
    for(let k = 0; k < n; k++){
      const d = document.createElement('div');
      d.className = 'kv-next';
      d.style.opacity = Math.max(0.35, 1 - k * 0.12).toFixed(2);
      nextsBox.appendChild(d); nexts.push(d);
    }
  }
  // 'auto': a rendelkezésre álló magasságból számolja, hány sor fér ki
  function autoCount(){
    const min = opts.min || 4, max = opts.max || 10;
    const h = (opts.fitTo || box.parentElement).clientHeight;
    if(!h) return min;
    const probe = document.createElement('div'); probe.className = 'kv-next'; probe.textContent = 'Ág';
    nextsBox.appendChild(probe);
    const lh = probe.getBoundingClientRect().height || 30;
    probe.remove();
    const used = el.prev.getBoundingClientRect().height + el.cur.getBoundingClientRect().height * 2.2;
    return Math.max(min, Math.min(max, Math.floor((h - used) / (lh * 1.18))));
  }
  let nextCount = opts.next === 'auto' ? (opts.min || 4) : (opts.next || 2);
  makeNexts(nextCount);
  let base = null, lrc = null, chords = null, shownIdx = null, spans = [];

  // Csak a vezérlőn (ha van akkord): a hangszeres részek (eleje, versszakok közötti rész, vége)
  // akkordjai egy-egy tömör "akkordsorba" kerülnek a szövegsorok közé, az idővel együtt
  function rebuild(){
    if(!base){ lrc = null; return; }
    // lerövidített dalnál (alapeset) a szöveg nélküli részeknél nincs külön akkordsor:
    // a zenész csak a szöveg fölötti akkordokat látja
    // ('chords' szünet-módban viszont igen: a megmaradt 2 ütem közjáték akkordjai látszanak)
    if(!chords || (base.compressed && base.gapMode !== 'chords')){ lrc = base; return; }
    const L = base.lines, extra = [];
    const chordLines = (from, to) => {
      let cs = chords.filter(c => c.t >= from - 0.05 && c.t < to - 0.15 && c.c !== 'N.C.' && !isChordNote(c.c));
      const active = chords.filter(c => c.t < from - 0.05 && !isChordNote(c.c)).pop();
      if(active && active.c !== 'N.C.' && (!cs.length || cs[0].t > from + 1)) cs = [{ t: from, c: active.c }, ...cs];
      if(cs.length) extra.push({ t: cs[0].t, end: to, chordOnly: true, syl: cs.map(c => ({ t: c.t, s: c.c })) });
    };
    if(L.length){
      chordLines(0, L[0].t);                                           // eleje
      L.forEach((l, k) => { const nx = L[k + 1]; if(nx && nx.t - l.end > 2.5) chordLines(l.end, nx.t); });
      chordLines(L[L.length - 1].end, base.length || Infinity);       // vége
    }
    lrc = Object.assign({}, base, { lines: [...L, ...extra].sort((a, b) => a.t - b.t) });
  }
  const lineText = l => l ? (l.chordOnly ? l.syl.map(x => x.s).join('    ') : l.syl.map(x => x.s).join('').trim()) : '';

  // Megjegyzés az akkordsorban: zárójeles szöveg, pl. "(f#)" vagy "(lassan)" — kicsiben, zölddel látszik,
// nem akkord (nem transzponálódik, és nem számít "most szóló" akkordnak).
// Melyik akkord melyik szótag fölé kerül: a sor első szótagja fölé a
  // pillanatnyi akkord, a többi fölé csak akkor, ha ott váltás van.
  function chordAt(t){ let c = null; for(const x of chords){ if(isChordNote(x.c)) continue; if(x.t <= t + 0.05) c = x.c; else break; } return c; }
  function chordsFor(line, nextLine){
    const out = line.syl.map(() => []);
    if(!chords) return out;
    const syl = line.syl, last = syl[syl.length - 1].t;
    const end = Math.min(nextLine ? nextLine.t : Infinity, last + 2);   // hosszú hangszeres részt nem írunk a sor fölé
    const first = chordAt(syl[0].t + 0.15);
    if(first) out[0].push(first);
    for(const ch of chords){
      if(isChordNote(ch.c)){             // megjegyzés: ahhoz a szótaghoz, amelyiknél van (a sor elején is)
        if(ch.t < syl[0].t - 0.3 || ch.t >= end - 0.1) continue;
        let k = 0; for(let j = 0; j < syl.length; j++){ if(syl[j].t <= ch.t + 0.15) k = j; else break; }
        out[k].push(ch.c); continue;
      }
      if(ch.t <= syl[0].t + 0.15 || ch.t >= end - 0.1) continue;
      // az a szótag kapja, amelyik ott (vagy közvetlenül utána) kezdődik
      let k = 0; for(let j = 0; j < syl.length; j++){ if(syl[j].t <= ch.t + 0.15) k = j; else break; }
      out[k].push(ch.c);
    }
    return out.map(a => a.filter((c, i) => i === 0 || c !== a[i - 1]));
  }
  function fill(target, idx, keepSpans){
    const l = lrc.lines[idx];
    target.innerHTML = '';
    target.classList.toggle('kv-hasch', !!chords && !(l && l.chordOnly));
    target.classList.toggle('kv-chline', !!(l && l.chordOnly));
    if(!l) return [];
    if(!chords && !keepSpans){ target.textContent = lineText(l); return []; }
    const cs = l.chordOnly ? l.syl.map(() => []) : chordsFor(l, lrc.lines[idx + 1]), sp = [];
    l.syl.forEach((x, k) => {
      const s = document.createElement('span');
      s.textContent = k === l.syl.length - 1 ? x.s.replace(/\s+$/, '') : x.s; s._t = x.t;
      if(l.chordOnly){ const tm = document.createElement('small'); tm.className = 'kv-tm';
        tm.textContent = Math.floor(x.t / 60) + ':' + String(Math.floor(x.t % 60)).padStart(2, '0'); s.appendChild(tm); }
      if(cs[k].length){ const c = document.createElement('i'); c.className = 'kv-ch';
        cs[k].forEach((x, j) => { if(isChordNote(x)){ const m = document.createElement('small'); m.className = 'kv-cm'; m.textContent = x.trim().slice(1, -1).trim(); /* zárójel nélkül */ c.appendChild(m); }
          else c.appendChild(document.createTextNode((j && !isChordNote(cs[k][j - 1]) ? ' ' : '') + x)); });
        s.appendChild(c); s.classList.add('kv-w'); }
      target.appendChild(s); sp.push(s);
    });
    if(chords && !l.chordOnly) spaceChords(sp);
    return sp;
  }
  // Akkordjelek ne érjenek össze: ha kell, a szövegben nagyobb hézagot hagyunk (csak a vezérlőn,
  // mert akkord csak ott van)
  function spaceChords(sp){
    let prev = null;
    for(const s of sp){
      const ch = s.querySelector('.kv-ch');
      if(!ch) continue;
      if(prev){
        const a = prev.ch.getBoundingClientRect(), b = s.getBoundingClientRect();
        const gap = parseFloat(getComputedStyle(ch).fontSize) * 0.5;
        if(Math.abs(b.top - prev.s.getBoundingClientRect().top) < 4 && b.left < a.right + gap){
          const need = a.right + gap - b.left, before = s.previousElementSibling;
          if(before) before.style.marginRight = need + 'px';
        }
      }
      prev = { s, ch };
    }
  }

  function setLines(prevI, curI){
    el.prev.classList.remove('kv-hasch');
    el.prev.textContent = lineText(lrc.lines[prevI]);
    spans = fill(el.cur, curI, true);
    nexts.forEach((d, k) => fill(d, curI + 1 + k, false));
  }
  if(opts.next === 'auto'){
    const refit = () => {
      const n = autoCount();
      if(n !== nextCount){ nextCount = n; makeNexts(n); shownIdx = null; }
    };
    window.addEventListener('resize', refit);
    window.addEventListener('orientationchange', () => setTimeout(refit, 300));
    setTimeout(refit, 50);
    box._refit = refit;
  }

  return {
    load(parsed){ base = parsed; rebuild(); shownIdx = null; if(box._refit) box._refit(); this.render(null); },
    setChords(list){ chords = list && list.length ? list : null; rebuild(); shownIdx = null; },
    clear(){ base = null; lrc = null; chords = null; shownIdx = null; [el.prev, el.cur, ...nexts].forEach(e => { e.textContent = ''; e.classList.remove('kv-hasch'); }); },
    // t: eltelt másodperc a dal indítása óta; null = még nem indult
    render(t){
      if(!lrc || !lrc.lines.length) return;
      let i = -1;
      if(t !== null) for(let k = 0; k < lrc.lines.length; k++){ if(lrc.lines[k].t <= t) i = k; else break; }

      if(i < 0){
        el.cur.classList.remove('kv-line');
        if(shownIdx !== 'pre'){ shownIdx = 'pre'; setLines(-1, 0); }
        const left = t === null ? Infinity : lrc.lines[0].t - t;
        el.prev.innerHTML = (left <= KARAOKE_COUNTDOWN && left > 0)
          ? '<span class="kv-cd">' + Math.ceil(left) + '</span>' : '';
        spans.forEach(sp => sp.classList.remove('on'));
        return;
      }
      // Hangszeres rész: a sor már véget ért, és a következő még messze van (> 2,5 mp szünet)
      // Lerövidített dalnál dal közben csak 'chords' módban van külön szünet-kijelzés;
      // 'none' / 'short' módban a szöveg egyszerűen megy tovább, visszaszámlálás nélkül.
      const cur = lrc.lines[i], nx = lrc.lines[i + 1];
      const midGap = !base.compressed || base.gapMode === 'chords';
      // visszaszámlálás ütésre: az utolsó ütemben 4-3-2-1 (3/4-ben 3-2-1)
      // (a következő sor előtti ütem hossza a tempótérkép szerint)
      const TMv = lrc.timing || karaokeTiming(lrc.meta), barAt = nx ? TMv.barSec(Math.max(0, nx.t - 0.01)) : karaokeBar(lrc.meta);
      const beat = barAt / (parseInt((nx ? TMv.meterAt(Math.max(0, nx.t - 0.01)) : (lrc.meta && lrc.meta.meter)) || '4/4', 10) || 4);
      const beatsLeft = left => (left > 0 && left <= barAt + 0.01) ? Math.ceil(left / beat - 1e-3) : 0;
      if(cur.chordOnly && nx){           // akkordsor (csak a vezérlőn): az akkordok fölött ütésre számol
        if(shownIdx !== i){ shownIdx = i; setLines(i - 1, i); el.prev._cd = null; el.prev._txt = el.prev.textContent; }
        const cd = beatsLeft(nx.t - t);
        if(el.prev._cd !== cd){
          el.prev._cd = cd;
          if(cd) el.prev.innerHTML = '<span class="kv-cd">' + cd + '</span>';
          else el.prev.textContent = el.prev._txt;
        }
        spans.forEach(sp => sp.classList.toggle('on', sp._t <= t));
        let nowCh = null; for(const sp of spans) if(sp._t <= t) nowCh = sp;
        spans.forEach(sp => sp.classList.toggle('kv-now', sp === nowCh));
        return;
      }
      if(midGap && nx && t > cur.end && nx.t - cur.end > 2.5){
        const key = 'gap' + i;
        el.cur.classList.remove('kv-line');
        if(shownIdx !== key){ shownIdx = key; setLines(i, i + 1); el.prev._txt = el.prev.textContent; }
        const cd = beatsLeft(nx.t - t);
        if(el.prev._cd !== cd){
          el.prev._cd = cd;
          if(cd) el.prev.innerHTML = '<span class="kv-cd">' + cd + '</span>';
          else el.prev.textContent = el.prev._txt;
        }
        spans.forEach(sp => sp.classList.remove('on'));
        return;
      }
      if(shownIdx !== i){ shownIdx = i; setLines(i - 1, i); el.prev._cd = null; }
      // [highlight:line] (pl. Chord AI-ból készült dal, ahol a szótagok ideje csak becsült):
      // az egész sor egyszerre sárgul ('kv-line' osztály), az akkordjelek ugyanúgy mennek
      el.cur.classList.toggle('kv-line', !!(lrc.meta && lrc.meta.highlight === 'line'));
      spans.forEach(sp => sp.classList.toggle('on', sp._t <= t));
      // a most szóló akkord jele (az utolsó elért, akkordot viselő szótag) külön jelölést kap
      const isCh = el.cur.classList.contains('kv-chline');
      let nowCh = null; for(const sp of spans) if(sp._t <= t && (isCh || sp.classList.contains('kv-w'))) nowCh = sp;
      spans.forEach(sp => sp.classList.toggle('kv-now', sp === nowCh));
    }
  };
}

// zárójeles megjegyzés az akkordfájlban, pl. "(f#)"
function isChordNote(c){ return /^\(.*\)$/.test((c || '').trim()); }

// Akkordfájl: ugyanaz a név, csak ".akkord.lrc" végződéssel. Ha nincs ilyen, nincs akkord.
function chordUrlFor(url){ return url.replace(/\.lrc$/i, '') + '.akkord.lrc'; }
function fetchChords(url){
  return fetch(encodeURI(chordUrlFor(url)), { cache: 'no-cache' })
    .then(r => r.ok ? r.text() : '')
    .then(txt => {
      if(!txt) return [];
      const p = parseLrc(txt), list = p.lines.map(l => ({ t: l.t, c: l.syl.map(x => x.s).join('').trim() })).filter(x => x.c);
      list.handEdited = /ferenc|kézzel/i.test(p.meta.by || '');   // az akkord szerkesztőben kézzel javított / beírt akkordok
      return list;
    })
    .catch(() => []);
}

// Hol tart a dal (mp) a közös állapot alapján; null = nem indult.
//   startedAt: indulás (szerveridő, ms)
//   pauseAt / pausedAt: ütemezett szünet — eddig a szerveridőig fut, utána pausedAt-nál áll
//   minT: folytatás után ennél nem mutat korábbit (így nincs visszaugrás a hálózati késés miatt)
//   rate: tempó szorzó (1 = eredeti; 1.05 = 5%-kal gyorsabb) — a vezérlőn BPM-ben állítható
const KARAOKE_SYNC_DELAY = 400;   // ms — ennyivel előre ütemezzük a szünetet/folytatást
function karaokeTime(state, now){
  if(!state || !state.startedAt) return null;
  let t = (now - state.startedAt) / 1000 * (state.rate || 1);
  if(typeof state.pausedAt === 'number' && state.pauseAt) t = Math.min(t, state.pausedAt);
  if(typeof state.minT === 'number') t = Math.max(t, state.minT);
  return t;
}

// A képernyő ne sötétüljön el, amíg az oldal nyitva van (ha a böngésző támogatja).
// Visszatéréskor és az első érintésre/gombnyomásra is újrakéri — egyes telefonok csak ekkor engedik.
function keepScreenAwake(){
  if(!('wakeLock' in navigator)) return;
  let lock = null;
  const req = async () => {
    if(document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    try{ lock = await navigator.wakeLock.request('screen'); }catch(e){}
  };
  req();
  document.addEventListener('visibilitychange', req);
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, req, { passive: true }));
}

// LRC letöltése (a fájlnévben lehet szóköz, ékezet, & stb.)
function fetchLrc(url){
  return fetch(encodeURI(url), { cache: 'no-cache' }).then(r => {
    if(!r.ok) throw new Error('HTTP ' + r.status);
    return r.text();
  }).then(parseLrc);
}
