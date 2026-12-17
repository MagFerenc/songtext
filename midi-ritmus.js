// ============================================================================
//  RITMUS VÁLTÁS A KEYBOARDON — MIDI (ugyanúgy, mint a BandHelper)
// ----------------------------------------------------------------------------
//  Dalonként megadható: csatorna, Bank MSB, Bank LSB, Program.
//  Dalváltáskor a vezérlő ezt küldi a keyboardnak (USB-n csatlakoztatva):
//      Bank Select MSB  (CC 0)
//      Bank Select LSB  (CC 32)
//      Program Change
//  Üres mezőt nem küld (mint a BandHelper). A számokat ugyanúgy kell beírni,
//  mint a BandHelperben (0–127).
//
//  A beállítások a Firebase-ben vannak ('midiRitmus'), így minden gépen ugyanazok.
//  Ha a Firebase nem engedi, ezen a gépen akkor is megmaradnak (böngésző tároló).
//  Melyik MIDI kimenetre menjen, és az automatikus küldés be/ki: gépenként külön.
//
//  Csak Chrome / Edge böngészőben működik (Windows, Android). iPhone/iPad: nem.
//
//  Használat egy oldalon:
//      const mr = MidiRitmus.init({ mount: elem, db: firebase.database() });
//      mr.setSong(kulcs, 'dal címe');   // dalváltáskor
// ============================================================================
(function(){
  const LS_DATA = 'midiRitmus', LS_OUT = 'midiRitmusKimenet', LS_AUTO = 'midiRitmusAuto', LS_ON = 'midiRitmusBe', LS_SS = 'midiRitmusStartStop';
  const DEF_CH = 16;
  const DEF_HEX = 'F0 26 79 03 0F 7F F7';   // Ketron: Intro/Ending 1 gomb (Ferenc „intro/ending1” makrójából) — áll: intróval indul, megy: befejezéssel leáll
  //  (a sima Start/Stop gomb kódja: F0 26 79 03 12 7F F7 — a MIDI-lapon átírható)

  const css = `
  .mrBox{margin-top:14px; border:1px solid #374151; border-radius:10px; background:#111827;}
  .mrBox summary{cursor:pointer; padding:10px 12px; font-size:.95rem; font-weight:600; list-style:none;}
  .mrBox summary::-webkit-details-marker{display:none;}
  .mrBox summary .mrSum{font-weight:400; color:var(--muted,#9ca3af); font-size:.85rem; margin-left:6px;}
  .mrBox summary .mrSum.on{color:var(--accent,#22c55e);}
  .mrBody{padding:0 12px 12px;}
  .mrRow{display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-top:8px;}
  .mrRow label{margin:0; font-size:.85rem; color:var(--muted,#9ca3af); display:flex; align-items:center; gap:4px;}
  .mrRow input[type=number]{width:70px; padding:6px; margin:0; font-size:1rem;}
  .mrRow select{width:auto; flex:1; min-width:150px; padding:6px; margin:0; font-size:.9rem;}
  .mrRow button{padding:8px 12px; font-size:.9rem;}
  .mrMsg{margin-top:8px; font-size:.82rem; color:var(--muted,#9ca3af);}
  .mrMsg b{color:var(--text,#f9fafb);}
  .mrWarn{color:#f59e0b;}
  .mrOk{color:var(--accent,#22c55e);}
  `;

  const html = `
  <details class="mrBox">
    <summary>🎹 Ritmus a keyboardon (MIDI)<span class="mrSum"></span></summary>
    <div class="mrBody">
      <div class="mrRow">
        <button type="button" class="mrEnable primary">🎹 MIDI bekapcsolása</button>
        <select class="mrOut" title="Melyik MIDI kimenetre (keyboardra) küldje"></select>
      </div>
      <div class="mrMsg mrState"></div>
      <div class="mrMsg">Ehhez a dalhoz: <b class="mrSong">—</b></div>
      <div class="mrRow">
        <label>Csatorna <input type="number" class="mrCh" min="1" max="16" placeholder="${DEF_CH}"></label>
        <label>MSB <input type="number" class="mrMsb" min="0" max="127"></label>
        <label>LSB <input type="number" class="mrLsb" min="0" max="127"></label>
        <label>Program <input type="number" class="mrPc" min="0" max="127"></label>
      </div>
      <div class="mrRow">
        <label>Intro <input type="number" class="mrIntro" min="0" max="16" step="1" style="width:64px;"> ütem</label>
        <span class="mrMsg mrIntroInfo" style="margin:0;"></span>
      </div>
      <div class="mrMsg">Indításkor 5 mp visszaszámlálás van; a ritmus úgy indul, hogy a keyboard intrója pontosan a visszaszámlálás végén érjen véget
        (hosszabb intrónál azonnal indul, és az ének az intró végén kezdődik). Üresen: a ritmus azonnal indul.</div>
      <div class="mrRow">
        <button type="button" class="mrSave primary">💾 Mentés ehhez a dalhoz</button>
        <button type="button" class="mrSend">▶ Küldés most</button>
        <button type="button" class="mrDel" title="A dal ritmus-beállításának törlése">🗑 Törlés</button>
      </div>
      <div class="mrRow">
        <label><input type="checkbox" class="mrAuto"> Dalváltáskor magától küldje a keyboardnak</label>
      </div>
      <div class="mrRow">
        <label><input type="checkbox" class="mrSS"> A karaoke Start / Szünet / Stop gombja (pedál) indítsa és állítsa le a keyboard ritmusát is — csak a ritmus-beállítással rendelkező daloknál</label>
      </div>
      <div class="mrRow">
        <label style="flex:1; min-width:0;">Start/Stop parancs
          <select class="mrSsMod" style="min-width:0; max-width:100%; flex:1;">
            <option value="sysex">Keyboard gomb (SysEx)</option>
            <option value="midi">Szabványos MIDI Start / Stop</option>
            <option value="none">Nincs (csak a lenti CC)</option>
          </select></label>
        <button type="button" class="mrSsTest" title="Egyszer elküldi az indító (ha áll) / megállító (ha megy) parancsot">▶■ Start/Stop próba</button>
      </div>
      <div class="mrRow mrHexL">
        <label>Indításkor (SysEx) <input type="text" class="mrHex" style="width:190px; padding:6px; margin:0; font-family:monospace;" spellcheck="false"></label>
        <label>Szünet / Stop / dal vége (SysEx) <input type="text" class="mrHex2" style="width:190px; padding:6px; margin:0; font-family:monospace;" spellcheck="false"></label>
      </div>
      <div class="mrRow">
        <label><input type="checkbox" class="mrCcOn"> Mellé CC is: csatorna</label>
        <label><input type="number" class="mrCcCh" min="1" max="16" style="width:60px;"></label>
        <label>CC <input type="number" class="mrCcNum" min="0" max="127" style="width:70px;"></label>
        <span class="mrMsg" style="margin:0;">indításkor 127, megállításkor 0 (pl. iPad ritmusgép-app)</span>
      </div>
      <div class="mrMsg mrHexL">Keyboard gomb: alapból a Ketron az Intro/Ending 1 — ha a ritmus áll, intróval indul; ha megy, befejezéssel leáll.
        (A sima Start/Stop gomb kódja: F0 26 79 03 12 7F F7.)</div>
      <div class="mrMsg mrInfo"></div>
      <div class="mrMsg">A számokat ugyanúgy kell beírni, mint a BandHelperben (0–127). Üres mezőt nem küld.
        A csatorna üresen = ${DEF_CH}. Csak Chrome / Edge böngészőben működik, a keyboard USB-n csatlakozzon ehhez a géphez.</div>
    </div>
  </details>`;

  function init(opts){
    const mount = opts.mount, db = opts.db;
    if(!document.getElementById('mrCss')){
      const st = document.createElement('style'); st.id = 'mrCss'; st.textContent = css; document.head.appendChild(st);
    }
    mount.innerHTML = html;
    const q = s => mount.querySelector(s);
    if(opts.open) q('.mrBox').open = true;
    const el = {
      box: q('.mrBox'), sum: q('.mrSum'), enable: q('.mrEnable'), out: q('.mrOut'), state: q('.mrState'),
      song: q('.mrSong'), ch: q('.mrCh'), msb: q('.mrMsb'), lsb: q('.mrLsb'), pc: q('.mrPc'),
      save: q('.mrSave'), send: q('.mrSend'), del: q('.mrDel'), auto: q('.mrAuto'), ss: q('.mrSS'), ssMod: q('.mrSsMod'), hex: q('.mrHex'), hex2: q('.mrHex2'), hexL: mount.querySelectorAll('.mrHexL'), ssTest: q('.mrSsTest'), intro: q('.mrIntro'), introInfo: q('.mrIntroInfo'), ccOn: q('.mrCcOn'), ccCh: q('.mrCcCh'), ccNum: q('.mrCcNum'), info: q('.mrInfo')
    };

    // ---- tároló ----
    const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch(e){ return d; } };
    const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} };
    let data = lsGet(LS_DATA, {}) || {};
    const ref = db ? db.ref('midiRitmus') : null;
    let fbOk = true;

    let curKey = null, curLabel = '', dirty = false;
    let access = null, out = null, sysexOk = false;

    el.auto.checked = lsGet(LS_AUTO, true) !== false;
    el.auto.addEventListener('change', () => lsSet(LS_AUTO, el.auto.checked));
    el.ss.checked = lsGet(LS_SS, true) !== false;            // alapból BE
    el.ss.addEventListener('change', () => lsSet(LS_SS, el.ss.checked));

    const setting = k => (k && data.dal && data.dal[k]) || null;
    const num = (v, lo, hi) => { if(v === '' || v === null || v === undefined) return null; const n = parseInt(v, 10); return isNaN(n) ? null : Math.min(hi, Math.max(lo, n)); };
    function describe(s){
      if(!s) return 'nincs beállítva';
      const p = [];
      if(s.msb != null) p.push('MSB ' + s.msb);
      if(s.lsb != null) p.push('LSB ' + s.lsb);
      if(s.pc  != null) p.push('Program ' + s.pc);
      if(s.intro != null) p.push('intro ' + s.intro + ' ütem');
      p.push('Csat. ' + (s.ch || DEF_CH));
      return p.join(' · ');
    }
    function info(txt, cls){ el.info.textContent = txt || ''; el.info.className = 'mrMsg mrInfo' + (cls ? ' ' + cls : ''); }

    function fillFields(){
      const s = setting(curKey);
      el.ch.value  = s && s.ch  ? s.ch  : '';
      el.msb.value = s && s.msb != null ? s.msb : '';
      el.lsb.value = s && s.lsb != null ? s.lsb : '';
      el.pc.value  = s && s.pc  != null ? s.pc  : '';
      el.intro.value = s && s.intro != null ? s.intro : '';
      dirty = false; showIntroInfo();
    }
    function updateSummary(){
      const s = setting(curKey);
      el.song.textContent = curKey ? (curLabel || '') + ' — ' + describe(s) : 'nincs kiválasztott dal';
      el.sum.textContent = curKey ? '— ' + describe(s) : '';
      el.sum.className = 'mrSum' + (s ? ' on' : '');
      [el.save, el.send, el.del].forEach(b => b.disabled = !curKey);
    }
    [el.ch, el.msb, el.lsb, el.pc, el.intro].forEach(i => i.addEventListener('input', () => { dirty = true; showIntroInfo(); }));
    // gombnyomás után a fókusz ne maradjon a gombon, különben a lapozópedál (Szóköz/Enter) újra megnyomná
    mount.addEventListener('click', e => { const b = e.target.closest('button, summary'); if(b) setTimeout(() => b.blur(), 0); });

    if(ref){
      ref.on('value', snap => {
        data = snap.val() || {}; lsSet(LS_DATA, data);
        if(!dirty) fillFields();
        updateSummary(); showSs();
      }, e => { fbOk = false; console.warn('MIDI ritmus: Firebase olvasás nem sikerült', e); });
    }

    function write(k, v){
      data.dal = Object.assign({}, data.dal);
      if(v) data.dal[k] = v; else delete data.dal[k];
      lsSet(LS_DATA, data);
      if(!ref) return Promise.resolve(false);
      return (v ? ref.child('dal/' + k).set(v) : ref.child('dal/' + k).remove())
        .then(() => true)
        .catch(e => { console.warn('MIDI ritmus: Firebase írás nem sikerült', e); return false; });
    }

    // ---- MIDI ----
    function stateText(){
      if(!navigator.requestMIDIAccess){ el.state.innerHTML = '<span class="mrWarn">Ez a böngésző nem tud MIDI-t küldeni (Chrome vagy Edge kell; iPhone/iPad nem jó).</span>'; return; }
      if(!access){ el.state.textContent = 'A MIDI még nincs bekapcsolva ezen a gépen.'; return; }
      el.state.innerHTML = out ? '<span class="mrOk">Kimenet: ' + escapeHtml(out.name) + '</span>' : '<span class="mrWarn">Nincs MIDI kimenet — csatlakoztasd a keyboardot USB-n.</span>';
    }
    function escapeHtml(s){ return String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c])); }
    function listOutputs(){
      if(!access){ el.out.style.display = 'none'; return; }
      const outs = []; access.outputs.forEach(o => outs.push(o));
      const want = lsGet(LS_OUT, null), had = out;
      el.out.innerHTML = '';
      outs.forEach(o => { const opt = document.createElement('option'); opt.value = o.id; opt.textContent = o.name; el.out.appendChild(opt); });
      out = outs.find(o => o.name === want) || outs.find(o => /ketron/i.test(o.name)) || outs[0] || null;
      if(out) el.out.value = out.id;
      el.out.style.display = outs.length ? '' : 'none';
      stateText();
      // ha most dugták be a keyboardot, az éppen kiválasztott dal ritmusát rögtön elküldi
      if(!had && out && el.auto.checked && setting(curKey)) sendSetting(setting(curKey), 'Keyboard csatlakoztatva, ritmus elküldve');
    }
    el.out.addEventListener('change', () => {
      if(!access) return;
      out = access.outputs.get(el.out.value) || null;
      if(out) lsSet(LS_OUT, out.name);
      stateText();
    });
    function enable(){
      if(!navigator.requestMIDIAccess){ stateText(); return; }
      // SysEx engedély is kell (a Ketron Start/Stop gombja SysEx üzenet); ha nem adják meg, SysEx nélkül
      navigator.requestMIDIAccess({ sysex: true }).then(a => { sysexOk = true; return a; },
        () => navigator.requestMIDIAccess({ sysex: false }).then(a => { sysexOk = false; return a; })).then(a => {
        access = a; lsSet(LS_ON, true); listenInputs();
        el.enable.style.display = 'none';
        a.onstatechange = () => { listOutputs(); listenInputs(); };
        listOutputs();
      }).catch(e => {
        el.state.innerHTML = '<span class="mrWarn">Nincs engedély a MIDI-hez. A címsor bal oldalán (lakat ikon) engedélyezd, majd próbáld újra.</span>';
        console.warn(e);
      });
    }
    el.enable.addEventListener('click', enable);
    el.out.style.display = 'none';
    stateText();
    // ha ezen a gépen már egyszer bekapcsolták, magától újra (a böngésző megjegyzi az engedélyt)
    if(navigator.requestMIDIAccess && lsGet(LS_ON, false)) enable();

    function sendSetting(s, why){
      if(!s) return false;
      if(!out){ info(access ? 'Nem küldtem el: nincs MIDI kimenet.' : 'Nem küldtem el: a MIDI nincs bekapcsolva ezen a gépen.', 'mrWarn'); return false; }
      const c = ((s.ch || DEF_CH) - 1) & 15;
      const t0 = performance.now();
      let n = 0;
      const at = () => t0 + (n++) * 15;           // kis szünet az üzenetek között (a hangszernek kell)
      try {
        if(s.msb != null) out.send([0xB0 | c, 0, s.msb], at());
        if(s.lsb != null) out.send([0xB0 | c, 32, s.lsb], at());
        if(s.pc  != null) out.send([0xC0 | c, s.pc], at());
      } catch(e){ info('Küldési hiba: ' + e.message, 'mrWarn'); return false; }
      info((why ? why + ': ' : 'Elküldve: ') + describe(s), 'mrOk');
      return true;
    }
    function fieldsSetting(){
      const s = { ch: num(el.ch.value, 1, 16), msb: num(el.msb.value, 0, 127), lsb: num(el.lsb.value, 0, 127), pc: num(el.pc.value, 0, 127), intro: num(el.intro.value, 0, 16) };
      if(s.msb == null && s.lsb == null && s.pc == null) return null;
      if(!s.ch) delete s.ch;
      Object.keys(s).forEach(k => s[k] == null && delete s[k]);
      if(curLabel) s.nev = curLabel;
      return s;
    }

    el.save.addEventListener('click', () => {
      if(!curKey) return;
      const s = fieldsSetting();
      if(!s){ info('Írj be legalább egy számot (MSB, LSB vagy Program).', 'mrWarn'); return; }
      write(curKey, s).then(ok => {
        dirty = false; fillFields(); updateSummary();
        info(ok ? 'Elmentve (minden gépen elérhető).' : 'Elmentve, de csak ezen a gépen — a központi mentés nem sikerült.', ok ? 'mrOk' : 'mrWarn');
      });
    });
    el.send.addEventListener('click', () => {
      const s = fieldsSetting();
      if(!s){ info('Nincs mit küldeni — írj be számokat.', 'mrWarn'); return; }
      sendSetting(s, 'Elküldve (próba)');
    });
    el.del.addEventListener('click', () => {
      if(!curKey || !setting(curKey)) { fillFields(); return; }
      if(!confirm('Törlöd ennek a dalnak a ritmus-beállítását?')) return;
      write(curKey, null).then(() => { fillFields(); updateSummary(); info('Törölve.'); });
    });

    fillFields(); updateSummary();

    // ---- Start/Stop parancs beállítása (központi, minden gépen ugyanaz) ----
    function ssMod(){ return (data.alap && data.alap.ssMod) || 'sysex'; }
    function ssHex(){ return (data.alap && data.alap.ssHex) || DEF_HEX; }                 // indításkor
    function ssHex2(){ return (data.alap && data.alap.ssHex2) || ssHex(); }                // megállításkor (alapból ugyanaz)
    function ccOn(){ return !!(data.alap && data.alap.ccOn); }
    function ccCh(){ const v = data.alap && parseInt(data.alap.ccCh, 10); return v >= 1 && v <= 16 ? v : 1; }
    function ccNum(){ const v = data.alap && parseInt(data.alap.ccNum, 10); return v >= 0 && v <= 127 ? v : 19; }
    // a dal intrójának hossza ütemben (a dal saját beállítása); null = nincs megadva
    function introBarsOf(k){ const s = setting(k); return s && s.intro != null ? s.intro : null; }
    // egy ütem hossza (mp) a dal elején, a dalhoz mentett tempóval — a vezérlő adja (élő tempóval), vagy magunk számoljuk ki
    const barCache = {};
    function barSecOf(k){
      const live = opts.barSec ? opts.barSec() : null;
      if(live) return live;
      if(!k) return null;
      if(!(k in barCache)){
        barCache[k] = null;
        const url = decodeURIComponent(k);
        if(typeof parseLrc === 'function' && typeof karaokeTiming === 'function')
          Promise.all([fetch(url, { cache: 'no-cache' }).then(r => r.ok ? r.text() : Promise.reject()),
                       ref ? db.ref('karaokeTempo/' + k).once('value').then(x => x.val()).catch(() => null) : null])
            .then(([txt, rate]) => { const l = parseLrc(txt), TM = l.timing || karaokeTiming(l.meta);
              barCache[k] = TM.barSec(l.lines.length ? Math.max(0, l.lines[0].t - 0.01) : 0) / (typeof rate === 'number' && rate > 0 ? rate : 1);
              if(k === curKey) showIntroInfo(); }).catch(() => {});
      }
      return barCache[k];
    }
    // mellé kiírja, hány másodperc ez a dal mostani tempóján (a vezérlő adja meg az ütem hosszát)
    function showIntroInfo(){
      const v = el.intro.value === '' ? null : parseInt(el.intro.value, 10), bs = barSecOf(curKey);
      el.introInfo.textContent = v == null || !(v >= 0) ? 'nincs megadva — a ritmus azonnal indul'
        : bs ? '= ' + (v * bs).toFixed(1).replace('.', ',') + ' mp (a dal tempóján)' : '';
    }
    setInterval(() => { if(mount.querySelector('.mrBox').open) showIntroInfo(); }, 1500);
    function hexBytes(h){ const b = (h || '').replace(/[^0-9a-f]/gi, '').match(/../g) || []; return b.map(x => parseInt(x, 16)); }
    function showSs(){
      el.ssMod.value = ssMod();
      if(document.activeElement !== el.hex) el.hex.value = ssHex();
      if(document.activeElement !== el.hex2) el.hex2.value = ssHex2();
      el.ccOn.checked = ccOn();
      if(document.activeElement !== el.ccCh) el.ccCh.value = ccCh();
      if(document.activeElement !== el.ccNum) el.ccNum.value = ccNum();
      showIntroInfo();
      el.hexL.forEach(x => x.style.display = ssMod() === 'sysex' ? '' : 'none');
    }
    function saveAlap(){
      const fmtHex = v => hexBytes(v).map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
      const a = { ssMod: el.ssMod.value, ssHex: fmtHex(el.hex.value) || DEF_HEX };
      a.ssHex2 = fmtHex(el.hex2.value) || a.ssHex;
      a.ccOn = el.ccOn.checked;
      a.ccCh = Math.min(16, Math.max(1, parseInt(el.ccCh.value, 10) || 1));
      a.ccNum = Math.min(127, Math.max(0, parseInt(el.ccNum.value, 10) >= 0 ? parseInt(el.ccNum.value, 10) : 19));

      data.alap = a; lsSet(LS_DATA, data); showSs();
      if(ref) ref.child('alap').set(a).catch(e => console.warn('MIDI ritmus: alapbeállítás mentése nem sikerült', e));
    }
    el.ssMod.addEventListener('change', saveAlap);
    el.hex.addEventListener('change', saveAlap);
    el.hex2.addEventListener('change', saveAlap);
    el.ccOn.addEventListener('change', saveAlap);
    el.ccCh.addEventListener('change', saveAlap);
    el.ccNum.addEventListener('change', saveAlap);

    showSs();

    // a keyboard ritmusa megy-e — a saját parancsainkból, és ha a keyboard küld Start/Stop jelet, abból javítva
    let kbRun = false;
    function listenInputs(){
      if(!access || !access.inputs) return;
      const h = m => { const b = m.data[0]; if(b === 0xFA || b === 0xFB) kbRun = true; else if(b === 0xFC) kbRun = false; };
      access.inputs.forEach(i => { if(!i._mrSS){ i._mrSS = true; i.addEventListener('midimessage', h); } });
    }
    // egy Start / Stop parancs kiküldése; want: true = induljon, false = álljon meg
    function startStop(want, resume){
      if(!out) return false;
      const mod = ssMod(), cc = ccOn();
      if(mod === 'none' && !cc) return false;
      if(mod !== 'midi' && want === kbRun) return false;        // már olyan állapotban van — a gombot nem nyomjuk meg (különben átváltana)
      if(mod === 'midi') out.send([want ? (resume ? 0xFB : 0xFA) : 0xFC]);
      else if(mod === 'sysex'){
        const b = hexBytes(want ? ssHex() : ssHex2());
        if(b[0] !== 0xF0 || b[b.length - 1] !== 0xF7) throw new Error('hibás SysEx (F0-val kezdődjön, F7-tel végződjön)');
        if(!sysexOk) throw new Error('a böngésző nem engedte a SysEx küldést — engedélyezd a címsor lakat ikonjánál (MIDI-eszközök teljes vezérlése), majd töltsd újra');
        out.send(b);
      }
      // mellé a CC (pl. iPad ritmusgép-app): indításkor 127, megállításkor 0 — mint a lábpedál
      if(cc) out.send([0xB0 | (ccCh() - 1), ccNum(), want ? 127 : 0]);
      kbRun = want; return true;
    }
    el.ssTest.addEventListener('click', () => {
      if(!out){ info('Nincs MIDI kimenet.', 'mrWarn'); return; }
      try {
        if(!startStop(!kbRun)){ info('Nincs mit küldeni (a Start/Stop parancs „Nincs”, és a CC sincs bekapcsolva).', 'mrWarn'); return; }
        info('Start/Stop elküldve (próba) — most: ' + (kbRun ? 'megy' : 'áll'), 'mrOk');
      } catch(e){ info('Küldési hiba: ' + e.message, 'mrWarn'); }
    });

    // ---- a keyboard ritmusának indítása / leállítása a karaokéval ----
    //  Karaoke Start (pedál) / Folytatás → indít, Szünet / Stop / dalváltás → megállít.
    //  Ketron (SysEx): ugyanaz a gombnyomás indít és állít meg, ezért figyeljük, épp megy-e.
    //  Elölről induláskor a karaoke indulását a Start kiküldésének pillanatához igazítja,
    //  hogy a szöveg és a ritmus együtt induljon (az internetes késés ne tolja el).
    //  Csak azon a gépen küld, amelyikre a keyboard rá van dugva (vezérlő vagy MIDI híd).
    if(db){
      let offs = 0, was = false, wasUrl = null, pend = null;
      db.ref('.info/serverTimeOffset').on('value', x => offs = x.val() || 0);
      const kRef = db.ref('karaoke');
      kRef.on('value', snap => {
        const st = snap.val() || {}, run = !!(st.startedAt && !st.pauseAt);
        const mine = st.url && setting(keyOfUrl(st.url));
        const wasMine = was && wasUrl && setting(keyOfUrl(wasUrl));
        // az előző állapot megjegyzése MOST (a lenti kRef.update újra meghívja ezt — akkor már ne induljon újra)
        const prevWas = was; was = run; wasUrl = st.url || null;
        // a keyboard saját Start gombjáról jött (MIDI híd → kbdAt): a ritmus ott már elindult / leállt — ne küldjünk rá semmit
        const fromKbd = typeof st.kbdAt === 'number' && Math.abs(Date.now() + offs - st.kbdAt) < 5000;
        if(fromKbd && run !== prevWas){ info(run ? 'A keyboardról indult' : 'A keyboardon leállt', 'mrOk'); return; }
        if(el.ss.checked && out && (mine || wasMine)){
          try {
            if(run && !prevWas && mine){
              const resume = typeof st.minT === 'number', now0 = Date.now() + offs;
              // a vezérlő megadja, mikor induljon a ritmus (ketronAt), hogy a Ketron intrója a visszaszámlálás végén érjen véget
              const at = !resume && typeof st.ketronAt === 'number' ? st.ketronAt : null, s0 = st.startedAt;
              const go = () => {
                pend = null;
                if(!startStop(true, resume)) return;
                info(resume ? 'Ritmus folytatva' : 'Ritmus elindítva', 'mrOk');
                if(resume) return;
                const now = Date.now() + offs;
                // ha a jel későn ért ide (hálózat), a szöveg is ennyivel később induljon, hogy együtt maradjanak
                if(at != null){ const late = Math.round(now - at); if(late > 80) kRef.update({ startedAt: s0 + late, ketronAt: at + late }); }
                else if(s0 !== Math.round(now)) kRef.update({ startedAt: Math.round(now) });   // régi működés: a ritmussal együtt
              };
              if(at != null && at - now0 > 30){ pend = setTimeout(go, at - now0); info('A ritmus ' + ((at - now0) / 1000).toFixed(1).replace('.', ',') + ' mp múlva indul (intro)…'); }
              else go();
            }
            else if(!run && prevWas){ if(pend){ clearTimeout(pend); pend = null; info('Leállítva, mielőtt a ritmus elindult volna'); } else if(startStop(false)) info('Ritmus leállítva', 'mrOk'); }
          } catch(e){ info('Küldési hiba: ' + e.message, 'mrWarn'); }
        }
      });
    }

    return {
      // van-e ehhez a dalhoz mentett ritmus (a vezérlő ebből tudja, hogy a dal a Ketronnal megy)
      has(key){ return !!setting(key); },
      // a dal Ketron-intrójának hossza ütemben (null = nincs megadva vagy nincs ritmus-beállítás)
      introBars(key){ return introBarsOf(key); },
      // dalváltáskor hívja a vezérlő; ugyanarra a dalra nem küld újra
      setSong(key, label){
        if(key === curKey){ curLabel = label || curLabel; updateSummary(); return; }
        curKey = key; curLabel = label || '';
        fillFields(); updateSummary(); info('');
        const s = setting(key);
        if(s && el.auto.checked && out) sendSetting(s, 'Ritmus elküldve');
      }
    };
  }

  // Firebase-kulcs egy URL-ből (ugyanaz a forma, mint a kedvenceknél)
  function keyOfUrl(url){ return encodeURIComponent(url).replace(/\./g, '%2E'); }

  window.MidiRitmus = { init, keyOfUrl };
})();
