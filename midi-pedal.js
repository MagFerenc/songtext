// ============================================================================
//  MIDI LÁBPEDÁL — a karaoke Start / Szünet / Folytatás a pedálról (pl. CC 19)
// ----------------------------------------------------------------------------
//  Ha a Bluetooth-os pedál MIDI üzemmódban EHHEZ a géphez (pl. a MIDI híd laptophoz)
//  van párosítva: minden pedálnyomás (a pedál felváltva 127-et és 0-t küld — mindkettő
//  egy-egy nyomás) ugyanaz, mint a karaoke vezérlő Start gombja:
//      áll → indul,  megy → szünet,  szünet → folytatás.
//  Szöveges nézetben, ha már megy: következő szakasz; az utolsó szakasz után: a dal vége (Stop).
//  A Ketron indítása / leállítása ebből már magától jön (ritmus-panel, midi-ritmus.js).
//  Alapból KI; a csatorna és a vezérlő száma állítható; gépenként megmarad.
//
//  MIDI-PARANCSOK (opcionális): bármilyen MIDI-eszköz gombjai (pl. Bluetooth-os pedál, ami SysEx-et küld)
//  → Start/Szünet, Stop, következő / előző dal, következő / előző szakasz. Mindegyik kód betanítható
//  vagy kézzel beírható (hexa, "xx" = bármilyen bájt). Gépenként megmarad.
//
//  MidiPedal.init({ db, ui:{ chk, state, ch, cc, kChk?, kState?, cmdBox? }, key })
// ============================================================================
window.MidiPedal = { init(o){
  const db = o.db, kRef = db.ref('karaoke'), ui = o.ui, KEY = o.key;
  const SV = firebase.database.ServerValue;
  const D = typeof KARAOKE_SYNC_DELAY === 'number' ? KARAOKE_SYNC_DELAY : 400;
  const CLEAR = { pauseAt: null, pausedAt: null, minT: null };
  let serverOffset = 0, state = null, access = null, lastAt = 0;
  // visszhang elleni védelem: amit mi küldtünk ki (pl. a ritmus-panel Ketron-parancsa), ha 1,5 mp-en belül ugyanúgy visszajön
  // (MIDI thru, Bluetooth-adapter), azt nem vesszük gombnyomásnak
  const sentLog = [];
  if(window.MIDIOutput && MIDIOutput.prototype.send && !MIDIOutput.prototype._mpEcho){
    const orig = MIDIOutput.prototype.send;
    MIDIOutput.prototype.send = function(d){ try{ sentLog.push({ h: Array.from(d).map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(' '), t: performance.now() }); if(sentLog.length > 20) sentLog.shift(); }catch(e){} return orig.apply(this, arguments); };
    MIDIOutput.prototype._mpEcho = true;
  }
  db.ref('.info/serverTimeOffset').on('value', s => serverOffset = s.val() || 0);
  // szöveges nézet: a dal szakaszainak száma (ugyanúgy bontva, mint a vezérlőn)
  let stUrl = null, stN = null;
  function stanzaCount(){
    if(!state || !state.url) return null;
    if(stUrl !== state.url){
      const url = stUrl = state.url; stN = null;
      if(typeof fetchLrc === 'function' && typeof karaokeStanzas === 'function')
        fetchLrc(url).then(l => { if(stUrl === url) stN = karaokeStanzas(l).length; }).catch(() => {});
    }
    return stN;
  }
  kRef.on('value', s => { state = s.val(); if(state && state.szoveg) stanzaCount(); });
  const serverNow = () => Date.now() + serverOffset;
  const rate    = () => (state && state.rate) || 1;
  const running = () => !!(state && state.startedAt && !state.pauseAt);
  const paused  = () => !!(state && state.startedAt && state.pauseAt);

  // ugyanaz, mint a Karaoke vezérlő Start gombja: áll → indul, megy → szünet, szünet → folytatás
  function toggle(){
    if(!state || !state.url) return 'nincs kiválasztott karaoke dal';
    if(state.szoveg && running()){
      const n = stanzaCount(), c = typeof state.szak === 'number' ? state.szak : -1;
      if(n === null) return 'a dal még töltődik';
      if(c >= n - 1){ kRef.update({ startedAt: null, ...CLEAR }); return 'dal vége'; }
      kRef.update({ szak: c + 1 }); return 'következő szakasz';
    }
    if(running()){
      const at = serverNow() + D;
      kRef.update({ pauseAt: at, pausedAt: (at - state.startedAt) / 1000 * rate(), minT: null });
      return 'szünet';
    }
    if(paused()){
      const p = karaokeTime(state, serverNow());
      kRef.update({ startedAt: Math.round(serverNow() + D - p * 1000 / rate()), pauseAt: null, pausedAt: null, minT: p });
      return 'folytatás';
    }
    if(state.szoveg){ kRef.update({ startedAt: SV.TIMESTAMP, ...CLEAR, ketronAt: null, szak: 0 }); return 'indítás'; }   // szöveges nézet: az első szakasztól
    startWithIntro(state.url, !!state.full, state.gap || 'none', rate());
    return 'indítás';
  }
  // indítás ugyanúgy, mint a vezérlő Start gombja: 5 mp visszaszámlálás, és a ritmus úgy indul (ketronAt),
  // hogy a dalhoz beállított intro a visszaszámlálás végén érjen véget. Ha nincs intro megadva: azonnal.
  function startWithIntro(url, full, gap, r){
    const key = encodeURIComponent(url).replace(/\./g, '%2E'), CD = typeof KARAOKE_COUNTDOWN === 'number' ? KARAOKE_COUNTDOWN : 5;
    Promise.all([fetchLrc(url), db.ref('midiRitmus/dal/' + key + '/intro').once('value').then(x => x.val()).catch(() => null)])
      .then(([raw, N]) => {
        if(typeof N !== 'number' || !raw.lines.length) throw 0;
        const shown = full ? raw : compressKaraoke(raw, null, gap).lrc;
        if(!shown.lines.length) throw 0;
        const TM = raw.timing || karaokeTiming(raw.meta), l0 = raw.lines[0];
        const anc = karaokeLineAnchor(TM, l0), d = l0.syl[0].t - anc;
        const A = shown.lines[0].syl[0].t - d, I = N * TM.barSec(Math.max(0, anc - 0.01)) / r;
        const F = serverNow() + Math.max(CD - d / r, I) * 1000;
        kRef.update({ startedAt: Math.round(F - A / r * 1000), ketronAt: Math.round(F - I * 1000), ...CLEAR });
      }).catch(() => kRef.update({ startedAt: SV.TIMESTAMP, ketronAt: null, ...CLEAR }));
  }


  // ---- beállítások (gépenként) ----
  const ls = (k, d) => { try{ const v = localStorage.getItem(KEY + k); return v === null ? d : v; }catch(e){ return d; } };
  const put = (k, v) => { try{ localStorage.setItem(KEY + k, v); }catch(e){} };
  // dupla jel szűrése: egy gombnyomás néha kétszer jön meg — ennyi időn belül a második nem számít (pedálnál is)
  const gapMs = () => { const v = parseInt(ls('Gap', '600'), 10); return v >= 0 && v <= 5000 ? v : 600; };
  ui.ch.value = ls('Ch', '1'); ui.cc.value = ls('Cc', '19');
  ui.ch.addEventListener('change', () => put('Ch', ui.ch.value));
  ui.cc.addEventListener('change', () => put('Cc', ui.cc.value));
  const msg = (t, warn) => { ui.state.textContent = t; ui.state.style.color = warn ? '#f59e0b' : ''; };
  const kmsg = (t, warn) => { if(ui.kState){ ui.kState.textContent = t; ui.kState.style.color = warn ? '#f59e0b' : ''; } };
  const HEX = d => Array.from(d).map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  // A parancs kódja belül hexa minta ("xx" = bármilyen bájt, "+" = bármilyen, csak nem 0), de a zenész olvasható formában
  // látja és írhatja: Start, Stop, Continue · CC 19 (= 127) · Program 5 · Hang 60 — mindegyik után opcionálisan: csat. 2
  // (csatorna nélkül az 1-es). SysEx és minden más: hexa bájtok, pl. F0 26 79 03 0F 7F F7.
  const H2 = n => n.toString(16).toUpperCase().padStart(2, '0');
  const hexNorm = t => t.toUpperCase().replace(/[^0-9A-FX+ ]/g, ' ').trim().split(/\s+/).filter(Boolean)
    .map(b => b === '+' ? '+' : /^X+$/.test(b) ? 'xx' : b.replace(/X/g, '').padStart(2, '0').slice(-2)).join(' ');
  function parseCode(t){                                       // olvasható szöveg vagy hexa → minta ('' = hibás / üres)
    t = (t || '').trim(); if(!t) return '';
    const low = t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if(/^start$/.test(low)) return 'FA';
    if(/^stop$/.test(low)) return 'FC';
    if(/^(continue|folytatas)$/.test(low)) return 'FB';
    const chM = low.match(/(?:csat(?:orna)?|ch(?:annel)?)\.?\s*(\d{1,2})/), ch = chM ? Math.min(16, Math.max(1, +chM[1])) : 1;
    const rest = chM ? low.replace(chM[0], ' ') : low;
    let m;
    if((m = rest.match(/^\W*cc\s*(\d{1,3})\s*(?:=\s*(\d{1,3}))?\W*$/))) return 'B' + H2(ch - 1).slice(1) + ' ' + H2(+m[1] & 127) + ' ' + (m[2] != null ? H2(+m[2] & 127) : 'xx');
    if((m = rest.match(/^\W*(?:program|pc)\s*(\d{1,3})\W*$/))) return 'C' + H2(ch - 1).slice(1) + ' ' + H2(+m[1] & 127);
    if((m = rest.match(/^\W*(?:hang|note)\s*(\d{1,3})\W*$/))) return '9' + H2(ch - 1).slice(1) + ' ' + H2(+m[1] & 127) + ' +';
    if(/^[0-9a-fx+\s]+$/i.test(t)) return hexNorm(t);
    return null;                                               // nem érthető
  }
  function showCode(p){                                        // minta → olvasható szöveg
    if(!p) return '';
    const b = p.split(' '), st = parseInt(b[0], 16), cs = ' · csat. ' + ((st & 15) + 1);
    if(p === 'FA') return 'Start'; if(p === 'FC') return 'Stop'; if(p === 'FB') return 'Continue';
    if(b.length === 3 && (st & 0xF0) === 0xB0 && b[1] !== 'xx') return 'CC ' + parseInt(b[1], 16) + (b[2] === 'xx' ? '' : ' = ' + parseInt(b[2], 16)) + cs;
    if(b.length === 2 && (st & 0xF0) === 0xC0 && b[1] !== 'xx') return 'Program ' + parseInt(b[1], 16) + cs;
    if(b.length === 3 && (st & 0xF0) === 0x90 && b[2] === '+') return 'Hang ' + parseInt(b[1], 16) + cs;
    return p;
  }
  const learnPattern = d => {                                  // betanításkor: hangnál a leütés ereje ne számítson
    const h = Array.from(d).map(H2);
    if((d[0] & 0xF0) === 0x90 && d.length === 3 && d[2] > 0) h[2] = '+';
    return h.join(' ');
  };
  const match = (h, code) => { const a = h.split(' '), b = code.split(' ');
    return a.length === b.length && b.every((x, i) => x === 'xx' || (x === '+' ? a[i] !== '00' : x === a[i])); };

  // ---- MIDI-parancsok: egy-egy betanított (vagy kézzel beírt) kód → művelet ----
  const SONGS = typeof KARAOKE_SONGS !== 'undefined' ? KARAOKE_SONGS : [];
  let favs = [];
  if(SONGS.length && typeof watchFavorites === 'function') watchFavorites(db, SONGS, f => favs = f);
  const curIndex = () => !state ? -1 : typeof state.index === 'number' && SONGS[state.index] && SONGS[state.index].url === state.url ? state.index : SONGS.findIndex(x => x.url === state.url);
  const favOnly = () => ls('FavOnly', '1') === '1' && favs.some(f => f.index >= 0);
  function stepIndex(dir){                                   // ugyanaz, mint a karaoke vezérlő ⏮ ⏭ gombja
    const cur = curIndex();
    if(!favOnly()){ const i = cur + dir; return i >= 0 && i < SONGS.length ? i : -1; }
    const list = favs.filter(f => f.index >= 0), pos0 = list.findIndex(f => f.index === cur);
    if(pos0 < 0) return dir > 0 ? list[0].index : list[list.length - 1].index;
    const pos = pos0 + dir; return pos >= 0 && pos < list.length ? list[pos].index : -1;
  }
  function selectSong(i){
    const sg = SONGS[i], key = encodeURIComponent(sg.url).replace(/\./g, '%2E');
    const title = sg.artist && !sg.title.includes(sg.artist) ? sg.title + ' – ' + sg.artist : sg.title;
    return db.ref('karaokeTempo/' + key).once('value').then(x => x.val()).catch(() => null).then(r => {
      kRef.set({ index: i, id: sg.id, title, url: sg.url, startedAt: null, updatedAt: SV.TIMESTAMP, full: (state && state.full) || null, gap: (state && state.gap) || null,
        rate: typeof r === 'number' && r > 0 ? r : null, szoveg: (state && state.szoveg) || null, szak: null });
      return title;
    });
  }
  function song(dir){
    if(!SONGS.length) return 'nincs daltár ezen a lapon';
    const i = stepIndex(dir); if(i < 0) return dir > 0 ? 'nincs következő dal' : 'nincs előző dal';
    selectSong(i).then(t => kmsg('— ' + (dir > 0 ? 'következő' : 'előző') + ' dal: ' + t));
    return (dir > 0 ? 'következő' : 'előző') + ' dal…';
  }
  function stanza(dir){
    if(!state || !state.url) return 'nincs kiválasztott karaoke dal';
    if(!state.szoveg) return 'csak szöveges nézetben';
    const n = stanzaCount(); if(n === null) return 'a dal még töltődik';
    const c = typeof state.szak === 'number' ? state.szak : -1, t = Math.max(0, Math.min(n - 1, c + dir));
    kRef.update({ szak: t }); return (t + 1) + '. szakasz';
  }
  const CMDS = [
    { id: 'Start', label: '▶ Start / Szünet / Folytatás', note: 'mint a pedál; szöveges nézetben menet közben: következő szakasz', run: toggle },
    { id: 'Stop',  label: '■ Stop', note: 'a dal leáll (a ritmus is)', run: () => { if(!state || !state.startedAt) return 'nem megy semmi'; kRef.update({ startedAt: null, ...CLEAR }); return 'stop'; } },
    { id: 'Next',  label: '⏭ Következő dal', run: () => song(+1) },
    { id: 'Prev',  label: '⏮ Előző dal', run: () => song(-1) },
    { id: 'SzNext', label: '⬇ Következő szakasz', note: 'szöveges nézet', run: () => stanza(+1) },
    { id: 'SzPrev', label: '⬆ Előző szakasz', note: 'szöveges nézet', run: () => stanza(-1) },
  ];
  // régi egygombos beállítás átvétele: az lesz a Start
  if(ls('CmdStart', null) === null) put('CmdStart', ls('KbdMsg', 'F0 26 79 03 0F 7F F7'));
  let learnCmd = null;
  if(ui.cmdBox){
    const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    ui.cmdBox.innerHTML = '<table class="mpCmd">' + CMDS.map(c =>
      '<tr><td>' + esc(c.label) + (c.note ? '<div class="mpNote">' + esc(c.note) + '</div>' : '') + '</td>' +
      '<td><input type="text" spellcheck="false" data-c="' + c.id + '" placeholder="— nincs —"><div class="mpNote mpDesc"></div></td>' +
      '<td><button type="button" data-l="' + c.id + '">🎓 Tanítás</button> <button type="button" data-x="' + c.id + '" title="törlés">✖</button></td></tr>').join('') + '</table>' +
      '<label class="mpFav"><input type="checkbox" class="mpFavChk"> ⏮ ⏭ csak a kedvencek között (K1, K2, … sorrendben), ha vannak kedvencek</label>' +
      '<label class="mpFav">Dupla jel szűrése: <input type="number" class="mpGap" min="0" max="5000" step="50" style="width:80px; padding:4px;"> ms — ' +
      'ha egy nyomás kétszer jön meg, ennyi időn belül a második nem számít (pl. nem lép két szakaszt). A lábpedálra is érvényes.</label>';
    CMDS.forEach(c => {
      const inp = ui.cmdBox.querySelector('[data-c="' + c.id + '"]');
      c.inp = inp; c.desc = inp.parentNode.querySelector('.mpDesc');
      c.code = ls('Cmd' + c.id, '').replace(/^\s+|\s+$/g, ''); inp.value = showCode(c.code); describe(c);
      inp.addEventListener('change', () => {
        const p = parseCode(inp.value);
        if(p === null){ c.desc.textContent = '⚠ nem érthető — pl. „CC 19”, „CC 19 = 127 csat. 2”, „Program 5”, „Hang 60”, „Start” vagy hexa'; c.desc.style.color = '#f59e0b'; return; }
        c.code = p; put('Cmd' + c.id, p); inp.value = showCode(p); describe(c);
      });
      c.btn = ui.cmdBox.querySelector('[data-l="' + c.id + '"]');
      c.btn.addEventListener('click', () => learn(c));
      ui.cmdBox.querySelector('[data-x="' + c.id + '"]').addEventListener('click', () => { c.code = ''; inp.value = ''; put('Cmd' + c.id, ''); describe(c); });
    });
    const fv = ui.cmdBox.querySelector('.mpFavChk');
    fv.checked = ls('FavOnly', '1') === '1'; fv.addEventListener('change', () => put('FavOnly', fv.checked ? '1' : '0'));
    const gp = ui.cmdBox.querySelector('.mpGap');
    gp.value = gapMs(); gp.addEventListener('change', () => { put('Gap', String(Math.max(0, Math.min(5000, parseInt(gp.value, 10) || 0)))); gp.value = gapMs(); });
  }
  function describe(c){                                       // a mező alatt: mit jelent (és a hexa kód)
    if(!c.desc) return;
    const p = c.code || '', b = p.split(' '), st = parseInt(b[0], 16);
    let t = '';
    if(p){
      if((st & 0xF0) === 0xB0 && b.length === 3) t = b[2] === 'xx' ? 'bármilyen értékkel' : 'csak ezzel az értékkel — ha a pedál felváltva 127-et és 0-t küld, töröld az „= …” részt';
      else if((st & 0xF0) === 0x90 && b[2] === '+') t = 'a hang leütése, bármilyen erővel';
      else if(st === 0xF0) t = 'SysEx (gyártói üzenet)';
      if(showCode(p) !== p) t += (t ? ' · ' : '') + 'kód: ' + p;
    }
    c.desc.textContent = t; c.desc.style.color = '';
  }
  function learn(c){
    const was = learnCmd; if(was){ was.btn.textContent = '🎓 Tanítás'; learnCmd = null; }
    if(was === c){ kmsg(''); return; }
    ensureAccess().then(() => { bind(); learnCmd = c; c.btn.textContent = '✖ Mégse'; kmsg('— nyomd meg a gombot az eszközön („' + c.label + '”)…'); })
      .catch(() => kmsg('— a MIDI nem érhető el (Chrome / Edge kell)', true));
  }
  const kbdOn = () => !!(ui.kChk && ui.kChk.checked);
  function onKbd(d){
    if(d[0] === 0xF8 || d[0] === 0xFE) return false;          // órajel, active sensing
    const h = HEX(d);
    if(learnCmd){
      const c = learnCmd; learnCmd = null; c.btn.textContent = '🎓 Tanítás';
      const lp = learnPattern(d); c.code = lp; c.inp.value = showCode(lp); put('Cmd' + c.id, lp); describe(c);
      const dup = CMDS.find(x => x !== c && x.code && match(h, x.code));
      kmsg('— megtanulva („' + c.label + '”): ' + showCode(lp) + (dup ? ' — FIGYELEM: ugyanez a kód a(z) „' + dup.label + '” parancsnál is!' : ''), !!dup);
      return true;
    }
    if(!kbdOn()) return false;
    const c = CMDS.find(x => x.code && match(h, x.code));
    if(!c) return false;
    const now = performance.now();
    if(sentLog.some(x => x.h === h && now - x.t < 1500)){ kmsg('— ' + h + ': visszhang (épp mi küldtük ki) — kihagyva'); return true; }
    if(now - lastAt < gapMs()) return true;                         // pergés ellen
    lastAt = now;
    const r = c.run();
    kmsg('— ' + c.label + ' → ' + r, /^nincs|^csak|^nem/.test(r));
    return true;
  }

  const onMidi = m => {
    if(!ui.chk.checked) return;
    const [st, num, val] = m.data, type = st & 0xF0, ch = (st & 0x0F) + 1;
    if(type !== 0xB0) return;                                   // csak vezérlő (CC) üzenet
    const wantCh = parseInt(ui.ch.value, 10) || 1, wantCc = parseInt(ui.cc.value, 10);
    const label = 'csatorna ' + ch + ', CC ' + num + ' = ' + val;
    if(ch !== wantCh || num !== wantCc){ msg('— jött: ' + label + ' (nem ez van beállítva)'); return; }
    const now = performance.now();
    if(now - lastAt < gapMs()) return;                              // pergés ellen
    lastAt = now;
    const r = toggle();
    msg('— pedál (' + label + ') → ' + r, r.indexOf('nincs') === 0);
  };
  function bind(){
    if(!access) return;
    access.inputs.forEach(i => { if(!i._mp){ i._mp = true; i.addEventListener('midimessage', e => { if(!onKbd(e.data)) onMidi(e); }); } });
    const n = access.inputs.size;
    if(ui.chk.checked) msg(n ? '— figyelve (' + n + ' MIDI eszköz) — nyomd meg a pedált' : '— nincs MIDI eszköz (párosítsd a pedált ezzel a géppel)', !n);
    if(kbdOn() && !learnCmd) kmsg(n ? '— figyelve (' + n + ' MIDI bemenet)' : '— nincs MIDI bemenet', !n);
  }
  // MIDI-hozzáférés (SysEx-szel, hogy a keyboard SysEx-üzenetei is beérjenek)
  let asking = null;
  function ensureAccess(){
    if(access) return Promise.resolve(access);
    if(!navigator.requestMIDIAccess) return Promise.reject(new Error('nincs'));
    return asking || (asking = navigator.requestMIDIAccess({ sysex: true }).catch(() => navigator.requestMIDIAccess()).then(a => {
      access = a; a.addEventListener('statechange', bind); return a;
    }).finally(() => { asking = null; }));
  }
  ui.chk.addEventListener('change', () => {
    put('', ui.chk.checked ? '1' : '0');
    if(!ui.chk.checked){ msg(''); return; }
    ensureAccess().then(bind).catch(e => { msg(e.message === 'nincs' ? '— ez a böngésző nem támogatja (Chrome / Edge kell)' : '— nincs engedély', true); ui.chk.checked = false; });
  });
  if(ls('', '0') === '1'){ ui.chk.checked = true; ui.chk.dispatchEvent(new Event('change')); }   // alapból KI
  if(ui.kChk){
    ui.kChk.addEventListener('change', () => {
      put('Kbd', ui.kChk.checked ? '1' : '0');
      if(!ui.kChk.checked){ kmsg(''); return; }
      ensureAccess().then(bind).catch(() => { kmsg('— a MIDI nem érhető el (Chrome / Edge kell)', true); ui.kChk.checked = false; });
    });
    if(ls('Kbd', '0') === '1'){ ui.kChk.checked = true; ui.kChk.dispatchEvent(new Event('change')); }
  }
} };
