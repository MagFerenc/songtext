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
  const beatAt = t => { const s = at(tm, t); return s.q + (t - s.t) * s.v / 60; };
  const T = {
    tm, mm,                                                      // a tempó- és ütemmutató-pontok (a szerkesztésekhez)
    hasMap: tm.length > 1 || mm.length > 1,
    mainBpm: main,
    bpmAt: t => at(tm, t).v,
    meterAt: t => at(mm, t).v,
    barQ: t => qpb(at(mm, t).v),                                 // ütem hossza negyedekben
    barSec: t => qpb(at(mm, t).v) * 60 / at(tm, t).v,            // ütem hossza másodpercben (ott, ahol vagyunk)
    beatAt: t => { const s = at(tm, t); return s.q + (t - s.t) * s.v / 60; },   // eltelt negyedek
    timeAtBeat: b => { let s = tm[0]; for(const x of tm){ if(x.q <= b + 1e-9) s = x; else break; } return s.t + (b - s.q) * 60 / s.v; },
    // annak az ütemnek a kezdete (negyedekben), amelyikben t van (ütemmutató-váltás ütemvonalon)
    barStartBeat: t => { const m = at(mm, t), q0 = beatAt(m.t), bq = qpb(m.v); return q0 + Math.floor((beatAt(t) - q0) / bq + 1e-6) * bq; }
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
  // ov: a Karaoke szerkesztőben erre a közre beállított kezelés ('ki' / 'teljes' / ütemszám), üres = automatikus
  const cut = (from, to, middle, ov) => {
    if(ov === 'teljes') return;
    const forced = ov !== undefined && ov !== null && ov !== '';
    const bq = TM.barQ(from), qf = TM.beatAt(from), qt = TM.beatAt(to);
    // Dal közben csak a valódi közjátékot (legalább 2 ütem szöveg nélkül) vágjuk. Rövidebb szünet
    // többnyire csak egy hosszan kitartott hang (a sor vége csak becsült), és ha abból egy ütemet
    // kivágnánk, a szöveg egy ütemmel előreugrana a zenéhez / Ferenc játékához képest.
    if(middle && !forced && (qt - qf) / bq < KARAOKE_MID_MIN_BARS) return;
    let keep = middle ? keepMid(from) : keepBars(from);
    if(forced) keep = ov === 'ki' ? (middle ? 0 : 1) : Math.max(middle ? 0 : 1, parseInt(ov, 10) || 0);
    const n = Math.floor((qt - qf) / bq - keep + 1e-6);
    if(n < 1) return;
    const lenQ = n * bq, aq = middle ? qf + (qt - qf - lenQ) / 2 : qf;
    cuts.push([middle ? TM.timeAtBeat(aq) : from, TM.timeAtBeat(aq + lenQ)]);
  };
  cut(0, L[0].t, false, lrc.introOv);                                              // előjáték
  for(let k = 0; k + 1 < L.length; k++) cut(L[k].end, L[k + 1].t, true, L[k + 1].gapOv); // közjátékok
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

// ---------- A Karaoke szerkesztőben beállított változások ----------
// Az LRC fájlban az eredeti időbélyegek MINDIG megmaradnak; a szerkesztések két fejléc-sorban vannak:
//   [kihagy:01:23.45-01:45.12;02:10.00-02:31.00]   kihagyott részek (eredeti idő, mindig egész ütemek)
//   [koz:elo=2;01:50.30=ki;02:40.00=teljes]        szöveg nélküli részek kezelése: elo = előjáték,
//        a többi kulcs az utána jövő sor ideje; érték: ki / teljes / ennyi ütem marad
// A kihagyott rész utáni szöveg, akkord és a tempótérkép együtt csúszik előre, egész ütemekkel,
// így a ritmus nem romlik el. Visszaállítás: a sort / kulcsot ki kell venni (a szerkesztő ezt csinálja).
function karaokeParseCuts(meta){
  const out = [];
  String((meta && meta.kihagy) || '').split(';').forEach(x => {
    const m = /^\s*([\d:.,]+)\s*-\s*([\d:.,]+)\s*$/.exec(x); if(!m) return;
    const a = parseLrcTime(m[1]), b = parseLrcTime(m[2]);
    if(a !== null && b !== null && b > a + 0.01) out.push([a, b]);
  });
  out.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for(const c of out){ const l = merged[merged.length - 1]; if(l && c[0] <= l[1] + 0.01) l[1] = Math.max(l[1], c[1]); else merged.push(c.slice()); }
  return merged;
}
function karaokeParseGaps(meta){
  const g = { elo: '', list: [] };
  String((meta && meta.koz) || '').split(';').forEach(x => {
    const m = /^\s*([^=]+?)\s*=\s*(\S+)\s*$/.exec(x); if(!m) return;
    const v = /^(ki|teljes|\d+)$/.test(m[2]) ? m[2] : null; if(!v) return;
    if(m[1] === 'elo') g.elo = v; else { const t = parseLrcTime(m[1]); if(t !== null) g.list.push({ t, v }); }
  });
  return g;
}
const karaokeGapOf = (g, t) => { const x = g.list.find(y => Math.abs(y.t - t) < 0.03); return x ? x.v : ''; };
// ütemvonalak (mp)
function karaokeBarStart(TM, t){ return TM.timeAtBeat(TM.barStartBeat(t)); }
function karaokeBarCeil(TM, t){ const b = TM.barStartBeat(t); return TM.beatAt(t) - b < 1e-3 ? TM.timeAtBeat(b) : TM.timeAtBeat(b + TM.barQ(t)); }
// A sor "súlya": az az ütemvonal, ahol a sor zeneileg kezdődik. Ha a sor az ütem vége felé
// indul (4/4-ben a 3. ütés után, 3/4-ben a 3. ütésen), az felütés (pl. "S hogy jött…"), és a sor
// a következő ütemvonalhoz tartozik; különben ahhoz az ütemhez, amelyikben elkezdődik.
function karaokeLineAnchor(TM, line){
  const S = line.syl.length ? line.syl[0].t : line.t, b = TM.barStartBeat(S), q = TM.beatAt(S), bq = TM.barQ(S);
  return TM.timeAtBeat(q - b >= bq / 2 + 0.4 ? b + bq : b);
}
// Melyik egész ütemeket kell kivágni, ha az i…j sorokat (lines indexek) kihagyjuk
function karaokeCutForLines(TM, lines, i, j){
  const a = karaokeLineAnchor(TM, lines[i]), lj = lines[j];
  const endJ = lj.end || (lj.syl[lj.syl.length - 1].t + 1);
  let b = Math.max(karaokeBarCeil(TM, endJ), karaokeLineAnchor(TM, lj) + TM.barSec(lj.t) * 0.999);
  b = karaokeBarCeil(TM, b - 1e-3);
  if(lines[j + 1]) b = Math.min(b, karaokeLineAnchor(TM, lines[j + 1]));
  return b > a + 0.05 ? [a, b] : null;
}
function karaokeCutTools(cuts){
  // (0,01 mp tűrés: a fájlban az idők kerekítve vannak)
  const shiftBefore = t => cuts.reduce((s, [a, b]) => b <= t + 0.01 ? s + b - a : s, 0);
  const cutAt = t => cuts.find(([a, b]) => t >= a - 0.01 && t < b - 0.01) || null;
  const map = t => { const c = cutAt(t); return c ? c[0] - shiftBefore(c[0]) : t - shiftBefore(t); };
  return { shiftBefore, cutAt, map };
}
function applyKaraokeEdits(lrc){
  if(!lrc || lrc.edited) return lrc;
  const cuts = karaokeParseCuts(lrc.meta), gaps = karaokeParseGaps(lrc.meta);
  const withGaps = (L, extra) => Object.assign({}, lrc, extra, { edited: true, cuts, introOv: gaps.elo,
    lines: L.map(l => Object.assign({}, l, { gapOv: karaokeGapOf(gaps, l.t0 !== undefined ? l.t0 : l.t) })) });
  if(!cuts.length) return withGaps(lrc.lines, {});
  const TM = lrc.timing || karaokeTiming(lrc.meta), K = karaokeCutTools(cuts);
  const lines = [];
  for(const l of lrc.lines){
    const anc = karaokeLineAnchor(TM, l);
    if(K.cutAt(anc)) continue;                       // kihagyott sor
    const d = K.shiftBefore(anc);                    // a felütés a sorával együtt csúszik
    lines.push(Object.assign({}, l, { t0: l.t, t: l.t - d, end: l.end - d, syl: l.syl.map(x => ({ t: x.t - d, s: x.s })) }));
  }
  // tempó- és ütemmutató-térkép az új idővonalra
  const remap = (L, f) => {
    const pts = L.filter(x => !K.cutAt(x.t)).map(x => ({ t: K.map(x.t), v: x.v }));
    cuts.forEach(([a, b]) => pts.push({ t: K.map(b), v: f(b) }));
    pts.sort((x, y) => x.t - y.t);
    return pts.filter((x, i) => i === 0 || x.v !== pts[i - 1].v).map(x => Math.max(0, x.t).toFixed(3) + '=' + x.v).join(';');
  };
  const meta = Object.assign({}, lrc.meta, { tempomap: remap(TM.tm, TM.bpmAt), metermap: remap(TM.mm, TM.meterAt) });
  return withGaps(lines, { meta, timing: karaokeTiming(meta), length: lrc.length ? K.map(lrc.length) : lrc.length });
}
// Az akkordok ugyanúgy csúsznak; ami a kihagyott részben van, kimarad. Ha a kihagyott részben
// kezdődött akkord a rész után is szól, az a rész utáni első ütemre kerül.
function karaokeEditChords(lrc, chords){
  if(!chords || !lrc || !lrc.cuts || !lrc.cuts.length) return chords;
  const K = karaokeCutTools(lrc.cuts), list = chords.slice(), note = c => isChordNote(c.c);
  lrc.cuts.forEach(([a, b]) => {
    const carry = chords.filter(c => !note(c) && c.t < b - 1e-6).pop();
    if(carry && carry.t >= a - 0.01 && !chords.some(c => !note(c) && c.t >= b - 0.01 && c.t < b + 0.05)) list.push({ t: b, c: carry.c });
  });
  list.sort((x, y) => x.t - y.t);
  const out = list.filter(c => !K.cutAt(c.t)).map(c => ({ t: c.t - K.shiftBefore(c.t), c: c.c }));
  out.handEdited = chords.handEdited;
  return out;
}

// Kirajzoló: előző sor, aktuális sor, alatta a következő sorok.
//   opts.next: hány következő sor látszódjon (szám), vagy 'auto' = amennyi kifér (min. opts.min)
// Akkordokat csak akkor mutat, ha setChords()-szal kap — ezt csak a vezérlő hívja, a néző nem.
function karaokeChordAt(chords, t){ let c = null; if(!chords) return c; for(const x of chords){ if(isChordNote(x.c)) continue; if(x.t <= t + 0.05) c = x.c; else break; } return c; }
function karaokeChordsFor(chords, line, nextLine){
  const out = line.syl.map(() => []);
  if(!chords) return out;
  const syl = line.syl, last = syl[syl.length - 1].t;
  const end = Math.min(nextLine ? nextLine.t : Infinity, last + 2);   // hosszú hangszeres részt nem írunk a sor fölé
  const first = karaokeChordAt(chords, syl[0].t + 0.15);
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
  // ugyanannál a szótagnál előbb az akkord(ok), utána a megjegyzés (pl. „C (f#)”, nem „(f#) C”)
  return out.map(a => a.filter(c => !isChordNote(c)).concat(a.filter(isChordNote))).map(a => a.filter((c, i) => i === 0 || c !== a[i - 1]));
}

  // Akkordjelek ne érjenek össze: ha kell, a szövegben nagyobb hézagot hagyunk (csak a vezérlőn,
  // mert akkord csak ott van)
function karaokeSpaceChords(sp){
    let prev = null;
    for(const s of sp){
      const ch = s.querySelector('.kv-ch');
      if(!ch) continue;
      if(prev){
        const a = prev.ch.getBoundingClientRect(), b = s.getBoundingClientRect();
        const gap = parseFloat(getComputedStyle(ch).fontSize) * 0.5;
        if(Math.abs(b.top - prev.s.getBoundingClientRect().top) < 4 && b.left < a.right + gap){
          const need = a.right + gap - b.left, before = s.previousElementSibling;
          if(before){ before.style.marginRight = need + 'px';
            // ha ez egy szó belseje (nincs szóköz a szótag után), halvány vonal köti össze, hogy egy szónak látsszon
            if(!/\s$/.test(before.firstChild && before.firstChild.nodeValue || '')){ before.classList.add('kv-join'); before.style.setProperty('--jw', need + 'px'); } }
        }
      }
      prev = { s, ch };
    }
  }


// ---------- Szöveges nézet (időzítés nélkül) ----------
// A teljes dal szakaszokra bontva, görgethetően. A vezérlőn akkordokkal és megjegyzésekkel
// (és a szöveg nélküli részek akkordjaival), a nézőknél csak a szöveg.
// Szakaszhatár: hosszabb szünet a sorok között (kb. egy ütem); a 6 sornál hosszabb szakasz egyforma
// részekre bontva (legfeljebb 5 soros lépések), hogy telefonon is elférjen.
function karaokeStanzas(lrc){
  const L = lrc.lines, out = [];
  if(!L.length) return out;
  const bar = karaokeBar(lrc.meta || {}), gapMin = Math.max(1.8, (bar || 2) * 0.9);
  let cur = [0];
  for(let k = 1; k < L.length; k++){
    if(L[k].t - (L[k - 1].end || L[k - 1].t) >= gapMin){ out.push(cur); cur = []; }
    cur.push(k);
  }
  out.push(cur);
  const res = [];
  out.forEach(st => { if(st.length <= 6){ res.push(st); return; }
    const k = Math.ceil(st.length / 5), size = Math.ceil(st.length / k);
    for(let i = 0; i < st.length; i += size) res.push(st.slice(i, i + size)); });
  // az 1–2 soros szakasz a szomszédjához kerül (ha együtt legfeljebb 6 sor) — kevesebb lapozás;
  // inkább az előzőhöz, ha az kisebb vagy a következő nem fér
  for(let changed = true; changed; ){
    changed = false;
    for(let i = 0; i < res.length; i++){
      if(res[i].length > 2) continue;
      const p = i > 0 && res[i - 1].length + res[i].length <= 6 ? res[i - 1].length : Infinity;
      const n = i + 1 < res.length && res[i + 1].length + res[i].length <= 6 ? res[i + 1].length : Infinity;
      if(p === Infinity && n === Infinity) continue;
      if(p <= n){ res[i - 1] = res[i - 1].concat(res[i]); res.splice(i, 1); }
      else { res[i + 1] = res[i].concat(res[i + 1]); res.splice(i, 1); }
      changed = true; break;
    }
  }
  return res;
}
function KaraokeTextView(box, opts){
  opts = opts || {};
  box.classList.add('kt');
  let lrc = null, chords = null, st = [], cur = -1, onPick = null, chKey = null;
  const lineEl = (l, next) => {
    const d = document.createElement('div'); d.className = 'kt-ln';
    if(!chords){ d.textContent = l.syl.map(x => x.s).join('').trim(); return d; }
    d.classList.add('kv-hasch');
    const cs = karaokeChordsFor(chords, l, next), sp = [];
    l.syl.forEach((x, k) => {
      const s = document.createElement('span');
      s.textContent = k === l.syl.length - 1 ? x.s.replace(/\s+$/, '') : x.s;
      if(cs[k].length){ const c = document.createElement('i'); c.className = 'kv-ch';
        cs[k].forEach((y, j) => { if(isChordNote(y)){ const m = document.createElement('small'); m.className = 'kv-cm'; m.textContent = y.trim().slice(1, -1).trim(); c.appendChild(m); }
          else c.appendChild(document.createTextNode((j && !isChordNote(cs[k][j - 1]) ? ' ' : '') + y)); });
        s.appendChild(c); s.classList.add('kv-w'); }
      d.appendChild(s); sp.push(s);
    });
    d._sp = sp; return d;
  };
  // szöveg nélküli rész akkordjai (csak a vezérlőn): "♪ C G Am F"
  const chordRow = (from, to, label) => {
    if(!chords) return null;
    let cs = chords.filter(c => c.t >= from - 0.05 && c.t < to - 0.15 && c.c !== 'N.C.' && !isChordNote(c.c)).map(c => c.c);
    const act = karaokeChordAt(chords, from - 0.05);
    if(act && act !== 'N.C.' && cs[0] !== act) cs.unshift(act);
    cs = cs.filter((c, i) => i === 0 || c !== cs[i - 1]);
    if(!cs.length) return null;
    const d = document.createElement('div'); d.className = 'kt-chrow';
    d.textContent = '♪ ' + (label ? label + ': ' : '') + (cs.length > 16 ? cs.slice(0, 16).join('  ') + '  …' : cs.join('  '));
    return d;
  };
  function render(){
    const sc = opts.scroller || box, y = sc.scrollTop;     // újrarajzoláskor (pl. telefon elforgatása) a görgetés maradjon
    box.innerHTML = '';
    if(!lrc){ return; }
    const L = lrc.lines;
    st.forEach((idx, n) => {
      const first = L[idx[0]], prevEnd = n ? (L[st[n - 1][st[n - 1].length - 1]].end || 0) : 0;
      if(first.t - prevEnd > 2.5 || n === 0){ const r = chordRow(prevEnd, first.t, n === 0 ? 'előjáték' : ''); if(r) box.appendChild(r); }
      const d = document.createElement('div'); d.className = 'kt-st' + (n === cur ? ' kt-cur' : ''); d.dataset.n = n;
      idx.forEach(i => d.appendChild(lineEl(L[i], L[i + 1])));
      box.appendChild(d);
    });
    const last = L[L.length - 1];
    if(last){ const r = chordRow(last.end || last.t, lrc.length || Infinity, 'vége'); if(r) box.appendChild(r); }
    if(chords && box.offsetParent) box.querySelectorAll('.kt-ln').forEach(d => d._sp && karaokeSpaceChords(d._sp));
    sc.scrollTop = y;
  }
  // az akkordok közti hézagok újraszámolása egy szakaszban (betűméret-váltás után)
  function respace(el){
    if(!chords) return;
    el.querySelectorAll('.kt-ln').forEach(d => { if(!d._sp) return;
      d._sp.forEach(s => { s.style.marginRight = ''; s.classList.remove('kv-join'); });
      karaokeSpaceChords(d._sp); });
  }
  box.addEventListener('click', e => { const d = e.target.closest('.kt-st'); if(d && onPick) onPick(+d.dataset.n); });
  let rt = null;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if(lrc && box.offsetParent) render(); }, 200); });
  return {
    load(x){ lrc = x; st = x ? karaokeStanzas(x) : []; cur = -1; chKey = null; chords = null; render(); },
    setChords(list){ const k = list && list.length ? JSON.stringify(list) : ''; if(k === chKey) return; chKey = k;   // ha nem változott, nem rajzol újra (a görgetés ne szakadjon meg)
      chords = k ? list : null; render(); if(cur >= 0) this.setCur(cur, false); },
    refresh(){ render(); if(cur >= 0) this.setCur(cur, false); },
    clear(){ lrc = null; st = []; cur = -1; box.innerHTML = ''; },
    count(){ return st.length; },
    // az aktuális szakaszból mennyi lóg ki alul / felül (px) — a vezérlő ennyit lapoz, mielőtt továbblép
    hiddenBelow(){ const el = cur >= 0 ? box.querySelector('.kt-st[data-n="' + cur + '"]') : null, sc = opts.scroller || box;
      return el ? Math.max(0, el.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom + 2) : 0; },
    hiddenAbove(){ const el = cur >= 0 ? box.querySelector('.kt-st[data-n="' + cur + '"]') : null, sc = opts.scroller || box;
      return el ? Math.max(0, sc.getBoundingClientRect().top - el.getBoundingClientRect().top + 2) : 0; },
    current(){ return cur; },
    onPick(f){ onPick = f; },
    // n: az aktuális szakasz (kiemelve); scroll: odagörgessen-e
    setCur(n, scroll){
      cur = typeof n === 'number' && n >= 0 && n < st.length ? n : -1;
      box.querySelectorAll('.kt-st').forEach(d => { d.classList.toggle('kt-cur', +d.dataset.n === cur);
        if(d.style.fontSize && +d.dataset.n !== cur){ d.style.fontSize = ''; respace(d); } });
      const el = cur >= 0 ? box.querySelector('.kt-st[data-n="' + cur + '"]') : null;
      // opts.fit: ha az aktuális szakasz nem fér el a képernyőn, a betűje kisebb lesz (legfeljebb 70%-ra)
      if(el && opts.fit && box.offsetParent){
        const sc = opts.scroller || box, maxH = sc.clientHeight - 24;
        el.style.fontSize = ''; respace(el);
        if(el.offsetHeight > maxH){ el.style.fontSize = Math.max(0.7, maxH / el.offsetHeight * 0.98).toFixed(3) + 'em'; respace(el); }
      }
      if(el && scroll !== false){
        const sc = opts.scroller || box, top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
        // a szakasz teteje kicsit lejjebb, de ha az egész elfér, az alja is látsszon
        const off = Math.min(sc.clientHeight * (opts.at || 0.18), Math.max(6, sc.clientHeight - el.offsetHeight - 6));
        sc.scrollTo({ top: Math.max(0, top - off), behavior: 'smooth' });
      }
    }
  };
}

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
  function chordAt(t){ return karaokeChordAt(chords, t); }
  function chordsFor(line, nextLine){ return karaokeChordsFor(chords, line, nextLine); }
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
  function spaceChords(sp){ karaokeSpaceChords(sp); }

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
        // visszaszámlálás az első sor előtt; ha már megy (pl. hosszú Ketron intro), előtte "♪ intro"
        const html = (left <= KARAOKE_COUNTDOWN && left > 0) ? '<span class="kv-cd">' + Math.ceil(left) + '</span>'
          : (t !== null && left > KARAOKE_COUNTDOWN) ? '<span class="kv-intro" style="opacity:.6">♪ intro</span>' : '';
        if(el.prev._pre !== html){ el.prev._pre = html; el.prev.innerHTML = html; }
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
  }).then(txt => applyKaraokeEdits(parseLrc(txt)));
}
