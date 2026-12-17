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
  // kézzel beírt kód: hexa bájtok szóközzel; "xx" = bármilyen érték (pl. B0 13 xx = CC 19 bármilyen értékkel)
  const norm = t => (t || '').toUpperCase().replace(/[^0-9A-FX ]/g, ' ').trim().split(/\s+/).filter(Boolean)
    .map(b => /^X+$/.test(b) ? 'xx' : b.replace(/X/g, '').padStart(2, '0').slice(-2)).join(' ');
  const match = (h, code) => { const a = h.split(' '), b = code.split(' '); return a.length === b.length && b.every((x, i) => x === 'xx' || x === a[i]); };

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
      '<td><input type="text" spellcheck="false" data-c="' + c.id + '" placeholder="— nincs —"></td>' +
      '<td><button type="button" data-l="' + c.id + '">🎓 Tanítás</button> <button type="button" data-x="' + c.id + '" title="törlés">✖</button></td></tr>').join('') + '</table>' +
      '<label class="mpFav"><input type="checkbox" class="mpFavChk"> ⏮ ⏭ csak a kedvencek között (K1, K2, … sorrendben), ha vannak kedvencek</label>' +
      '<label class="mpFav">Dupla jel szűrése: <input type="number" class="mpGap" min="0" max="5000" step="50" style="width:80px; padding:4px;"> ms — ' +
      'ha egy nyomás kétszer jön meg, ennyi időn belül a második nem számít (pl. nem lép két szakaszt). A lábpedálra is érvényes.</label>';
    CMDS.forEach(c => {
      const inp = ui.cmdBox.querySelector('[data-c="' + c.id + '"]');
      c.inp = inp; inp.value = ls('Cmd' + c.id, '');
      inp.addEventListener('change', () => { inp.value = norm(inp.value); put('Cmd' + c.id, inp.value); });
      c.btn = ui.cmdBox.querySelector('[data-l="' + c.id + '"]');
      c.btn.addEventListener('click', () => learn(c));
      ui.cmdBox.querySelector('[data-x="' + c.id + '"]').addEventListener('click', () => { inp.value = ''; put('Cmd' + c.id, ''); });
    });
    const fv = ui.cmdBox.querySelector('.mpFavChk');
    fv.checked = ls('FavOnly', '1') === '1'; fv.addEventListener('change', () => put('FavOnly', fv.checked ? '1' : '0'));
    const gp = ui.cmdBox.querySelector('.mpGap');
    gp.value = gapMs(); gp.addEventListener('change', () => { put('Gap', String(Math.max(0, Math.min(5000, parseInt(gp.value, 10) || 0)))); gp.value = gapMs(); });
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
      c.inp.value = h; put('Cmd' + c.id, h);
      const dup = CMDS.find(x => x !== c && x.inp.value && match(h, x.inp.value));
      kmsg('— megtanulva („' + c.label + '”): ' + h + (dup ? ' — FIGYELEM: ugyanez a kód a(z) „' + dup.label + '” parancsnál is!' : ''), !!dup);
      return true;
    }
    if(!kbdOn()) return false;
    const c = CMDS.find(x => x.inp && x.inp.value && match(h, x.inp.value));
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
