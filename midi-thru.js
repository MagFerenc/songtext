// ============================================================================
//  MIDI TOVÁBBÍTÁS + ÁTALAKÍTÓ TÁBLÁZAT (MIDI híd)
// ----------------------------------------------------------------------------
//  1. Mindent továbbküld (ki-be kapcsolható): ami MIDI-parancs bejön (pedál, Turboboard, keyboard…),
//     változatlanul kimegy a kiválasztott kimenetekre — akár vissza ugyanarra az eszközre is
//     (pl. a Bluetooth-os Turboboard, amit több program is olvas). Az órajelet (MIDI Clock) és az
//     active sensinget NEM küldi tovább, csak a parancsokat.
//  2. Átalakító táblázat (15 sor, soronként ki-be kapcsolható): ha bejön egy üzenet (pl. CC 19),
//     kiküld egy másikat (pl. a Ketron SysEx-ét, CC-t, programváltást, hangot, Start/Stop-ot).
//     A továbbküldés mellett működik: az eredeti is továbbmegy, és a táblázat szerinti is kimegy.
//  A táblázat és a „mindent továbbküld” kapcsoló a Firebase-ben van (midiRitmus/tovabb) — minden gépen ugyanaz;
//  hogy MELYIK kimenetekre küldjön, az gépenként (az eszközök neve gépenként más).
//  A MIDI-parancsok (pedál → karaoke) és a ritmus-panel ettől függetlenül ugyanúgy működik.
//
//  MidiThru.init({ db, mount, key })
// ============================================================================
window.MidiThru = { init(o){
  const db = o.db, mount = o.mount, KEY = o.key || 'midiThru', ROWS = 15;
  const ref = db.ref('midiRitmus/tovabb');
  const H2 = n => n.toString(16).toUpperCase().padStart(2, '0');
  const HEX = d => Array.from(d).map(H2).join(' ');
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const lsGet = (k, d) => { try{ const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); }catch(e){ return d; } };
  const lsSet = (k, v) => { try{ localStorage.setItem(KEY + k, JSON.stringify(v)); }catch(e){} };

  let cfg = lsGet('Cfg', null) || { thru: false, rows: [] };
  let access = null, sysexOk = false;
  const sent = [];                                   // amit mi küldtünk ki (visszhang elleni védelem)

  // ---- felület ----
  const TIN  = [['', '— üres —'], ['cc', 'CC'], ['note', 'Hang'], ['pc', 'Program'], ['start', 'Start'], ['stop', 'Stop'], ['cont', 'Continue'], ['hex', 'SysEx / egyéb']];
  const TOUT = TIN;
  const sel = (cls, list) => '<select class="' + cls + '">' + list.map(([v, t]) => '<option value="' + v + '">' + esc(t) + '</option>').join('') + '</select>';
  const fields = (p, valPh) =>
    '<label class="mpW ' + p + '_N">szám <input type="number" class="' + p + 'n" min="0" max="127" style="width:62px"></label>' +
    '<label class="mpW ' + p + '_V">érték <input type="number" class="' + p + 'v" min="0" max="127" placeholder="' + valPh + '" style="width:70px"></label>' +
    '<label class="mpW ' + p + '_C">csat. <input type="number" class="' + p + 'c" min="1" max="16" style="width:52px"' + (p === 'i' ? ' placeholder="bármi"' : '') + '></label>' +
    '<label class="mpW ' + p + '_H"><input type="text" class="' + p + 'h" spellcheck="false" placeholder="F0 26 79 03 0F 7F F7" style="width:185px; font-family:monospace"></label>';
  mount.innerHTML =
    '<div class="ketron" id="thruBox">' +
      '<b>🔀 MIDI továbbítás</b> — a bejövő MIDI-parancsokat továbbküldi, és a táblázat szerint át is alakítja (az órajelet nem küldi tovább)' +
      '<label style="margin-top:8px"><input type="checkbox" class="thAll"> Mindent továbbküld (ami bejön, kimegy a kipipált kimenetekre is)</label>' +
      '<div class="kNote" style="margin-top:8px"><b>Hova küldje</b> (ezen a gépen): <span class="thOuts"></span> <button type="button" class="thOn" style="padding:4px 10px">🎹 MIDI bekapcsolása</button></div>' +
      '<div class="kNote">A táblázat: ha bejön a bal oldali üzenet, kimegy a jobb oldali is. Soronként ki-be kapcsolható. ' +
        'Bal oldalon az üres érték / csatorna = bármilyen; jobb oldalon az üres érték = ugyanaz, ami bejött. 🎓 = a következő bejövő üzenetet beírja.</div>' +
      '<table class="mpCmd thTab">' + Array.from({ length: ROWS }, (_, i) =>
        '<tr data-i="' + i + '"><td style="width:1%"><input type="checkbox" class="on" title="sor be/ki"></td>' +
        '<td><div class="mpF">' + sel('it', TIN) + fields('i', 'bármi') + ' <button type="button" class="lrn" title="a következő bejövő üzenet ide kerül">🎓</button></div></td>' +
        '<td style="width:1%">→</td>' +
        '<td><div class="mpF">' + sel('ot', TOUT) + fields('o', 'mint bejött') + '</div></td></tr>').join('') +
      '</table>' +
      '<div class="kNote thMsg" style="margin-top:6px"></div>' +
    '</div>';
  const q = s => mount.querySelector(s), qa = s => Array.from(mount.querySelectorAll(s));
  const msg = (t, warn) => { const m = q('.thMsg'); m.textContent = t; m.style.color = warn ? '#f59e0b' : ''; };
  const rowsEl = qa('.thTab tr');

  function layout(tr, p, t){
    const show = (c, on) => { const l = tr.querySelector('.' + p + '_' + c); if(on) l.style.removeProperty('display'); else l.style.setProperty('display', 'none', 'important'); };
    const num = t === 'cc' || t === 'note' || t === 'pc';
    show('N', num); show('V', t === 'cc' || t === 'note'); show('C', num); show('H', t === 'hex');
    tr.querySelector('.' + p + '_N').firstChild.textContent = t === 'note' ? 'hang ' : t === 'pc' ? 'program ' : 'szám ';
    tr.querySelector('.' + p + '_V').firstChild.textContent = t === 'note' ? 'erő ' : 'érték ';
  }
  const readSide = (tr, p) => ({ t: tr.querySelector('.' + p + 't').value, n: tr.querySelector('.' + p + 'n').value, v: tr.querySelector('.' + p + 'v').value,
                                 c: tr.querySelector('.' + p + 'c').value, h: tr.querySelector('.' + p + 'h').value.trim() });
  function writeSide(tr, p, s){
    s = s || {}; tr.querySelector('.' + p + 't').value = s.t || '';
    ['n', 'v', 'c', 'h'].forEach(k => { const e = tr.querySelector('.' + p + k); if(document.activeElement !== e) e.value = s[k] == null ? '' : s[k]; });
    layout(tr, p, s.t || '');
  }
  function fillAll(){
    q('.thAll').checked = !!cfg.thru;
    rowsEl.forEach((tr, i) => { const r = (cfg.rows || [])[i] || {}; tr.querySelector('.on').checked = !!r.on; writeSide(tr, 'i', r.in); writeSide(tr, 'o', r.out); });
  }
  function save(){
    cfg = { thru: q('.thAll').checked, rows: rowsEl.map(tr => ({ on: tr.querySelector('.on').checked, in: readSide(tr, 'i'), out: readSide(tr, 'o') })) };
    lsSet('Cfg', cfg);
    ref.set(cfg).catch(e => msg('A központi mentés nem sikerült — ezen a gépen megmaradt. (' + e.message + ')', true));
  }
  q('.thAll').addEventListener('change', save);
  rowsEl.forEach(tr => {
    tr.querySelectorAll('input, select').forEach(e => e.addEventListener('change', () => {
      layout(tr, 'i', tr.querySelector('.it').value); layout(tr, 'o', tr.querySelector('.ot').value); save();
    }));
    tr.querySelector('.lrn').addEventListener('click', () => {
      learnRow = learnRow === tr ? null : tr;
      qa('.lrn').forEach(b => b.textContent = '🎓'); if(learnRow) tr.querySelector('.lrn').textContent = '✖';
      msg(learnRow ? 'Nyomd meg a gombot / pedált — az első bejövő üzenet ide kerül.' : '');
      if(learnRow) ensureAccess();
    });
  });
  let learnRow = null;
  fillAll();
  ref.on('value', s => {
    const v = s.val();
    if(!v){ if((cfg.rows || []).length || cfg.thru) ref.set(cfg).catch(() => {}); return; }   // első alkalom: a helyi beállítás feltöltése
    cfg = { thru: !!v.thru, rows: Array.isArray(v.rows) ? v.rows : Object.values(v.rows || {}) };
    lsSet('Cfg', cfg);
    const a = document.activeElement; if(!(a && mount.contains(a) && a.tagName === 'INPUT' && a.type !== 'checkbox')) fillAll();
  });

  // ---- kimenetek (gépenként) ----
  const outSel = () => lsGet('Outs', []);
  function listOuts(){
    const box = q('.thOuts');
    if(!access){ box.textContent = '(a MIDI még nincs bekapcsolva)'; return; }
    const outs = []; access.outputs.forEach(x => outs.push(x));
    const want = outSel();
    box.innerHTML = outs.length ? outs.map(x => '<label class="mpW" style="margin-right:10px !important"><input type="checkbox" data-o="' + esc(x.name) + '"' + (want.includes(x.name) ? ' checked' : '') + '> ' + esc(x.name) + '</label>').join('') : 'nincs MIDI kimenet';
    box.querySelectorAll('input').forEach(c => c.addEventListener('change', () => {
      lsSet('Outs', Array.from(box.querySelectorAll('input:checked')).map(x => x.dataset.o));
    }));
    q('.thOn').style.display = 'none';
  }
  const targets = () => { if(!access) return []; const w = outSel(), r = []; access.outputs.forEach(x => { if(w.includes(x.name)) r.push(x); }); return r; };

  // ---- küldés ----
  function sendAll(d, why){
    const ts = targets();
    if(!ts.length) return 0;
    if(d[0] === 0xF0 && !sysexOk){ msg('SysEx-et nem küldhetek: a böngésző nem engedte (lakat ikon → MIDI-eszközök teljes vezérlése).', true); return 0; }
    const h = HEX(d), now = performance.now();
    sent.push({ h, t: now }); while(sent.length > 40) sent.shift();
    ts.forEach(x => { try{ x.send(d); }catch(e){ msg('Küldési hiba (' + x.name + '): ' + e.message, true); } });
    return ts.length;
  }
  const num = (x, a, b) => { const n = parseInt(x, 10); return n >= a && n <= b ? n : null; };
  const hexBytes = s => (s || '').replace(/[^0-9a-f]/gi, '').match(/../g)?.map(x => parseInt(x, 16)) || [];
  function matches(s, d){
    if(!s || !s.t) return false;
    const st = d[0], ty = st & 0xF0, ch = (st & 15) + 1, wc = num(s.c, 1, 16);
    const chOk = wc === null || wc === ch, n = num(s.n, 0, 127), v = num(s.v, 0, 127);
    switch(s.t){
      case 'cc':   return ty === 0xB0 && chOk && d[1] === n && (v === null || d[2] === v);
      case 'note': return ty === 0x90 && d[2] > 0 && chOk && d[1] === n && (v === null || d[2] === v);
      case 'pc':   return ty === 0xC0 && chOk && d[1] === n;
      case 'start': return st === 0xFA; case 'stop': return st === 0xFC; case 'cont': return st === 0xFB;
      case 'hex': { const want = (s.h || '').toUpperCase().trim().split(/\s+/).filter(Boolean), got = HEX(d).split(' ');
                    return want.length === got.length && want.every((x, i) => /^X+$/.test(x) || x.padStart(2, '0') === got[i]); }
    }
    return false;
  }
  function build(s, d){                              // a kimenő üzenet; az üres érték = ami bejött
    const ch = (num(s.c, 1, 16) || 1) - 1, n = num(s.n, 0, 127), v = num(s.v, 0, 127);
    const inVal = d && d.length === 3 ? d[2] : null;
    switch(s.t){
      case 'cc':   return n === null ? null : [[0xB0 | ch, n, v !== null ? v : inVal !== null ? inVal : 127]];
      case 'note': return n === null ? null : [[0x90 | ch, n, v !== null ? v : (inVal || 100)], [0x80 | ch, n, 0]];
      case 'pc':   return n === null ? null : [[0xC0 | ch, n]];
      case 'start': return [[0xFA]]; case 'stop': return [[0xFC]]; case 'cont': return [[0xFB]];
      case 'hex': { const b = hexBytes(s.h); return b.length ? [b] : null; }
    }
    return null;
  }

  // ---- bejövő üzenetek ----
  function onMsg(d){
    if(d[0] === 0xF8 || d[0] === 0xFE) return;       // órajel, active sensing: nem küldjük tovább
    const h = HEX(d), now = performance.now();
    if(learnRow){
      const tr = learnRow; learnRow = null; qa('.lrn').forEach(b => b.textContent = '🎓');
      const st = d[0], ty = st & 0xF0, s = { t: 'hex', h, n: '', v: '', c: '' };
      if(st === 0xFA) s.t = 'start'; else if(st === 0xFC) s.t = 'stop'; else if(st === 0xFB) s.t = 'cont';
      else if(ty === 0xB0){ s.t = 'cc'; s.n = d[1]; s.c = (st & 15) + 1; }              // az érték üres: bármilyen (pl. 127 / 0 felváltva)
      else if(ty === 0x90 && d[2] > 0){ s.t = 'note'; s.n = d[1]; s.c = (st & 15) + 1; }
      else if(ty === 0xC0){ s.t = 'pc'; s.n = d[1]; s.c = (st & 15) + 1; }
      writeSide(tr, 'i', s); tr.querySelector('.on').checked = true; save();
      msg('Megtanulva: ' + h + ' — most add meg jobb oldalt, mit küldjön.');
      return;
    }
    // visszhang: amit épp mi küldtünk ki, és ugyanúgy visszajött (pl. a Turboboard visszaküldi) — nem küldjük újra
    if(sent.some(x => x.h === h && now - x.t < 400)) return;
    // a többi figyelő (MIDI-parancsok, ritmus-panel) előbb dolgozza fel ezt az üzenetet, csak utána küldünk
    setTimeout(() => {
      let n = 0;
      if(cfg.thru) n += sendAll(d) ? 1 : 0;
      (cfg.rows || []).forEach((r, i) => {
        if(!r || !r.on || !matches(r.in, d)) return;
        const out = build(r.out || {}, d);
        if(out){ out.forEach((m, k) => k ? setTimeout(() => sendAll(m), 150) : sendAll(m)); n++; msg('← ' + h + '  →  ' + (i + 1) + '. sor: ' + out.map(HEX).join(' | ')); }
      });
      if(n && !targets().length) msg('Van mit küldeni, de nincs kipipálva kimenet („Hova küldje”).', true);
    }, 0);
  }

  // ---- MIDI-hozzáférés ----
  function bind(){
    if(!access) return;
    access.inputs.forEach(i => { if(!i._thru){ i._thru = true; i.addEventListener('midimessage', e => onMsg(e.data)); } });
    listOuts();
  }
  let asking = null;
  function ensureAccess(){
    if(access) return Promise.resolve(access);
    if(!navigator.requestMIDIAccess){ msg('Ez a böngésző nem tud MIDI-t (Chrome / Edge kell).', true); return Promise.reject(); }
    return asking || (asking = navigator.requestMIDIAccess({ sysex: true }).then(a => { sysexOk = true; return a; },
        () => navigator.requestMIDIAccess().then(a => { sysexOk = false; return a; }))
      .then(a => { access = a; lsSet('On', true); a.addEventListener('statechange', bind); bind(); return a; })
      .finally(() => { asking = null; }));
  }
  q('.thOn').addEventListener('click', () => ensureAccess().catch(() => {}));
  listOuts();
  if(lsGet('On', false)) ensureAccess().catch(() => {});
} };
