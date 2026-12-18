// ============================================================================
//  MIDI-PARANCSOK — a karaoke vezérlése pedálról / gombról (bármilyen MIDI-eszköz EHHEZ a géphez csatlakoztatva)
// ----------------------------------------------------------------------------
//  Parancsok: Start/Szünet/Folytatás (= a vezérlő Start gombja; szöveges nézetben menet közben: következő szakasz,
//  az utolsó után a dal vége), Stop, következő / előző dal, következő / előző szakasz.
//  Mindegyikhez egy MIDI-üzenet: típus (CC, hang, program, MIDI Start/Stop, SysEx) + szám + csatorna,
//  vagy 🎓 Tanítás. Dupla jel szűrése állítható. Alapból KI; gépenként megmarad.
//  A Ketron indítása / leállítása ebből magától jön (ritmus-panel, midi-ritmus.js).
//
//  MidiPedal.init({ db, ui:{ kChk, kState, cmdBox }, key })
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
  // a parancsok kódjai és a két beállítás (FavOnly, Gap) a Firebase-ben is (midiRitmus/parancsok) — minden gépen ugyanaz;
  // a be/ki kapcsoló gépenként marad (csak azon a gépen figyeljen, amelyikhez a pedál csatlakozik)
  const SHARED = /^(Cmd\w+|FavOnly|Gap)$/, pRef = db.ref('midiRitmus/parancsok');   // a midiRitmus alá: ide van írási jog, és a ritmus-mentésbe is bekerül
  const putLocal = (k, v) => { try{ localStorage.setItem(KEY + k, v); }catch(e){} };
  const put = (k, v) => { putLocal(k, v); if(SHARED.test(k)) pRef.child(k).set(v).catch(() => {}); };
  // dupla jel szűrése: egy gombnyomás néha kétszer jön meg — ennyi időn belül a második nem számít (pedálnál is)
  const gapMs = () => { const v = parseInt(ls('Gap', '600'), 10); return v >= 0 && v <= 5000 ? v : 600; };
    const kmsg = (t, warn) => { if(ui.kState){ ui.kState.textContent = t; ui.kState.style.color = warn ? '#f59e0b' : ''; } };
  const HEX = d => Array.from(d).map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  // A parancs kódja belül hexa minta ("xx" = bármilyen bájt, "+" = bármilyen, csak nem 0); a felületen típus + szám + csatorna.
  const H2 = n => n.toString(16).toUpperCase().padStart(2, '0');
  const hexNorm = t => t.toUpperCase().replace(/[^0-9A-FX+ ]/g, ' ').trim().split(/\s+/).filter(Boolean)
    .map(b => b === '+' ? '+' : /^X+$/.test(b) ? 'xx' : b.replace(/X/g, '').padStart(2, '0').slice(-2)).join(' ');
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
    { id: 'Start', label: '▶ Start / Szünet / Folytatás', note: 'szöveges nézetben menet közben: következő szakasz', run: toggle },
    { id: 'Stop',  label: '■ Stop', note: 'a dal leáll (a ritmus is)', run: () => { if(!state || !state.startedAt) return 'nem megy semmi'; kRef.update({ startedAt: null, ...CLEAR }); return 'stop'; } },
    { id: 'Next',  label: '⏭ Következő dal', run: () => song(+1) },
    { id: 'Prev',  label: '⏮ Előző dal', run: () => song(-1) },
    { id: 'SzNext', label: '⬇ Következő szakasz', note: 'második gombhoz (szöveges nézet): csak lapoz, nem indít és nem fejez be — egy gombnál elég a Start', run: () => stanza(+1) },
    { id: 'SzPrev', label: '⬆ Előző szakasz', note: 'második gombhoz (szöveges nézet): visszalapoz, ha túlment', run: () => stanza(-1) },
  ];
  // régi egygombos beállítás átvétele: az lesz a Start
  if(ls('CmdStart', null) === null) put('CmdStart', ls('KbdMsg', 'F0 26 79 03 0F 7F F7'));
  // a régi külön lábpedál-sor (CC) megszűnt: ha be volt kapcsolva, a beállítása a Start sorba kerül (ha az üres)
  if(ls('', '0') === '1'){
    if(!ls('CmdStart', '')){ const ch = Math.min(16, Math.max(1, parseInt(ls('Ch', '1'), 10) || 1)), cc = parseInt(ls('Cc', '19'), 10) & 127;
      put('CmdStart', 'B' + (ch - 1).toString(16).toUpperCase() + ' ' + cc.toString(16).toUpperCase().padStart(2, '0') + ' xx'); }
    put('Kbd', '1'); put('', '0');
  }
  let learnCmd = null;
  // ---- a parancsok sora: Típus legördülő + csak a szükséges mezők (nem kell hexát tudni) ----
  const TYPES = [['', '— nincs —'], ['cc', 'CC (vezérlő)'], ['note', 'Hang leütése'], ['pc', 'Programváltás'],
                 ['start', 'MIDI Start'], ['stop', 'MIDI Stop'], ['cont', 'MIDI Continue'], ['hex', 'Egyéb / SysEx (hexa)']];
  function splitCode(p){                                       // minta → mezők
    const f = { t: '', n: '', v: '', ch: 1, hex: '' };
    if(!p) return f;
    const b = p.split(' '), st = parseInt(b[0], 16), ty = st & 0xF0;
    if(p === 'FA') f.t = 'start'; else if(p === 'FC') f.t = 'stop'; else if(p === 'FB') f.t = 'cont';
    else if(ty === 0xB0 && b.length === 3 && b[1] !== 'xx'){ f.t = 'cc'; f.n = parseInt(b[1], 16); f.v = b[2] === 'xx' ? '' : parseInt(b[2], 16); f.ch = (st & 15) + 1; }
    else if(ty === 0x90 && b.length === 3 && b[2] === '+'){ f.t = 'note'; f.n = parseInt(b[1], 16); f.ch = (st & 15) + 1; }
    else if(ty === 0xC0 && b.length === 2 && b[1] !== 'xx'){ f.t = 'pc'; f.n = parseInt(b[1], 16); f.ch = (st & 15) + 1; }
    else { f.t = 'hex'; f.hex = p; }
    return f;
  }
  function joinCode(f){                                        // mezők → minta ('' = nincs; null = hiányzik valami)
    const num = (x, a, b) => { const n = parseInt(x, 10); return n >= a && n <= b ? n : null; };
    const ch = (num(f.ch, 1, 16) || 1) - 1, c = H2(ch).slice(1);
    switch(f.t){
      case '': return '';
      case 'start': return 'FA'; case 'stop': return 'FC'; case 'cont': return 'FB';
      case 'cc': { const n = num(f.n, 0, 127); if(n === null) return null; const v = f.v === '' ? null : num(f.v, 0, 127);
                   return 'B' + c + ' ' + H2(n) + ' ' + (v === null ? 'xx' : H2(v)); }
      case 'note': { const n = num(f.n, 0, 127); return n === null ? null : '9' + c + ' ' + H2(n) + ' +'; }
      case 'pc': { const n = num(f.n, 0, 127); return n === null ? null : 'C' + c + ' ' + H2(n); }
      case 'hex': { const h = hexNorm(f.hex || ''); return h || null; }
    }
    return null;
  }
  if(ui.cmdBox){
    const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const opts = TYPES.map(([v, t]) => '<option value="' + v + '">' + esc(t) + '</option>').join('');
    ui.cmdBox.innerHTML = '<table class="mpCmd">' + CMDS.map(c =>
      '<tr data-r="' + c.id + '"><td>' + esc(c.label) + (c.note ? '<div class="mpNote">' + esc(c.note) + '</div>' : '') + '</td>' +
      '<td><div class="mpF"><select class="mpT">' + opts + '</select>' +
        '<label class="mpW mpN">szám <input type="number" class="mpNum" min="0" max="127"></label>' +
        '<label class="mpW mpV">érték <input type="number" class="mpVal" min="0" max="127" placeholder="bármi"></label>' +
        '<label class="mpW mpC">csatorna <input type="number" class="mpCh" min="1" max="16"></label>' +
        '<label class="mpW mpH"><input type="text" class="mpHex" spellcheck="false" placeholder="pl. F0 26 79 03 0F 7F F7"></label></div>' +
        '<div class="mpNote mpDesc"></div></td>' +
      '<td><button type="button" data-l="' + c.id + '">🎓 Tanítás</button> <button type="button" data-x="' + c.id + '" title="törlés">✖</button></td></tr>').join('') + '</table>' +
      '<label class="mpFav"><input type="checkbox" class="mpFavChk"> ⏮ ⏭ csak a kedvencek között (K1, K2, … sorrendben), ha vannak kedvencek</label>' +
      '<label class="mpFav">Dupla jel szűrése: <input type="number" class="mpGap" min="0" max="5000" step="50" style="width:80px; padding:4px;"> ms — ' +
      'ha egy nyomás kétszer jön meg, ennyi időn belül a második nem számít (pl. nem lép két szakaszt). Minden parancsra érvényes.</label>';
    CMDS.forEach(c => {
      const row = ui.cmdBox.querySelector('[data-r="' + c.id + '"]'), q = x => row.querySelector(x);
      c.el = { t: q('.mpT'), n: q('.mpNum'), v: q('.mpVal'), ch: q('.mpCh'), hex: q('.mpHex') };
      c.desc = q('.mpDesc');
      c.code = ls('Cmd' + c.id, '').trim(); fill(c);
      const upd = () => {
        const f = { t: c.el.t.value, n: c.el.n.value, v: c.el.v.value, ch: c.el.ch.value, hex: c.el.hex.value };
        layout(c, f.t);
        const p = joinCode(f);
        if(p === null){ c.desc.textContent = f.t === 'hex' ? 'írd be a hexa bájtokat, ahogy a MIDI-monitor mutatja' : 'add meg a számot (0–127)'; c.desc.style.color = '#f59e0b'; c.code = ''; put('Cmd' + c.id, ''); return; }
        c.code = p; put('Cmd' + c.id, p); describe(c);
      };
      Object.values(c.el).forEach(e => e.addEventListener(e.tagName === 'SELECT' ? 'change' : 'input', upd));
      c.btn = q('[data-l="' + c.id + '"]');
      c.btn.addEventListener('click', () => learn(c));
      q('[data-x="' + c.id + '"]').addEventListener('click', () => { c.code = ''; put('Cmd' + c.id, ''); fill(c); });
    });
    const fv = ui.cmdBox.querySelector('.mpFavChk');
    fv.checked = ls('FavOnly', '1') === '1'; fv.addEventListener('change', () => put('FavOnly', fv.checked ? '1' : '0'));
    const gp = ui.cmdBox.querySelector('.mpGap');
    gp.value = gapMs(); gp.addEventListener('change', () => { put('Gap', String(Math.max(0, Math.min(5000, parseInt(gp.value, 10) || 0)))); gp.value = gapMs(); });
  }
  // a Firebase-ből jövő (más gépen beállított) értékek → helyi tár + felület; az első alkalommal a helyi beállítás feltöltése
  pRef.on('value', snap => {
    const v = snap.val();
    if(!v){
      const up = {}; CMDS.forEach(c => { up['Cmd' + c.id] = ls('Cmd' + c.id, ''); }); up.FavOnly = ls('FavOnly', '1'); up.Gap = String(gapMs());
      pRef.set(up).catch(() => {}); return;
    }
    Object.keys(v).forEach(k => { if(SHARED.test(k) && typeof v[k] === 'string') putLocal(k, v[k]); });
    if(!ui.cmdBox) return;
    const act = document.activeElement;
    CMDS.forEach(c => { const row = c.el && c.el.t.closest('tr'); if(row && row.contains(act)) return;
      const nc = ls('Cmd' + c.id, '').trim(); if(nc !== c.code){ c.code = nc; fill(c); } });
    const fv = ui.cmdBox.querySelector('.mpFavChk'), gp = ui.cmdBox.querySelector('.mpGap');
    fv.checked = ls('FavOnly', '1') === '1'; if(act !== gp) gp.value = gapMs();
  });
  function layout(c, t){                                       // csak a típushoz kellő mezők látszanak
    const show = (k, on) => { const l = c.el[k].parentNode; if(on) l.style.removeProperty('display'); else l.style.setProperty('display', 'none', 'important'); };
    show('n', t === 'cc' || t === 'note' || t === 'pc'); show('v', t === 'cc'); show('ch', t === 'cc' || t === 'note' || t === 'pc'); show('hex', t === 'hex');
    c.el.n.parentNode.firstChild.textContent = t === 'note' ? 'hang ' : t === 'pc' ? 'program ' : 'szám ';
  }
  function fill(c){                                            // minta → mezők kitöltése
    if(!c.el) return;
    const f = splitCode(c.code);
    c.el.t.value = f.t; c.el.n.value = f.n; c.el.v.value = f.v; c.el.ch.value = f.ch; c.el.hex.value = f.hex;
    layout(c, f.t); describe(c);
  }
  function describe(c){                                        // a sor alatt: mit jelent
    if(!c.desc) return;
    const f = splitCode(c.code || ''); let t = '';
    if(f.t === 'cc') t = f.v === '' ? 'a ' + f.n + '-es vezérlő bármilyen értékkel jön → parancs' : 'csak ha az érték ' + f.v + ' — ha a pedál felváltva 127-et és 0-t küld, hagyd üresen az értéket';
    else if(f.t === 'note') t = 'a ' + f.n + '-as hang leütése (bármilyen erővel); 60 = középső C';
    else if(f.t === 'pc') t = 'programváltás ' + f.n + '-re';
    else if(f.t === 'hex') t = 'pontosan ez az üzenet (pl. a Ketron SysEx-e)';
    else if(f.t) t = 'a szabványos MIDI ' + (f.t === 'start' ? 'Start' : f.t === 'stop' ? 'Stop' : 'Continue') + ' üzenet';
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
      const lp = learnPattern(d); c.code = lp; put('Cmd' + c.id, lp); fill(c);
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

  function bind(){
    if(!access) return;
    access.inputs.forEach(i => { if(!i._mp){ i._mp = true; i.addEventListener('midimessage', e => { onKbd(e.data); }); } });
    const n = access.inputs.size;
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
  if(ui.kChk){
    ui.kChk.addEventListener('change', () => {
      put('Kbd', ui.kChk.checked ? '1' : '0');
      if(!ui.kChk.checked){ kmsg(''); return; }
      ensureAccess().then(bind).catch(() => { kmsg('— a MIDI nem érhető el (Chrome / Edge kell)', true); ui.kChk.checked = false; });
    });
    if(ls('Kbd', '0') === '1'){ ui.kChk.checked = true; ui.kChk.dispatchEvent(new Event('change')); }
  }
} };
