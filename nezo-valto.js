// ============================================================================
//  KÖZÖS NÉZŐI OLDAL — a PDF-es és a karaoke kijelző között magától vált
// ----------------------------------------------------------------------------
//  A nézőknek elég egy QR-kód (viewer.html). Amelyik vezérlőn utoljára dalt
//  választottak (Dal vezérlő = PDF, vagy Karaoke vezérlő), a nézők telefonja
//  arra az oldalra lép át magától:
//      Dal vezérlő   → viewer.html
//      Karaoke vezérlő → viewerKaraoke.html
//  Mindkét kijelző ugyanazt a szabályt követi, így nem ugrálnak oda-vissza.
//  A karaokén a Start / Szünet nem számít dalváltásnak, csak az új dal kiválasztása.
//
//  Kikapcsolás egy adott kijelzőn: az oldal címe után ?csak  (pl. viewerKaraoke.html?csak)
//  — ilyenkor az a kijelző mindig a saját fajtáját mutatja.
// ============================================================================
window.NezoValto = {
  start(db, me){                           // me: 'pdf' vagy 'karaoke'
    if(/[?&]csak\b/.test(location.search)) return;
    const PAGES = { pdf: 'viewer.html', karaoke: 'viewerKaraoke.html' };
    let p, k, lp = false, lk = false, timer = null;
    function decide(){
      clearTimeout(timer);
      timer = setTimeout(() => {           // rövid várakozás, ha egyszerre két változás jön
        if(!lp || !lk) return;
        const tp = p && p.updatedAt ? p.updatedAt : 0;
        const tk = k && k.url && k.updatedAt ? k.updatedAt : 0;
        if(!tp && !tk) return;
        const mode = tk > tp ? 'karaoke' : 'pdf';
        if(mode !== me) location.replace(location.pathname.replace(/[^/]*$/, PAGES[mode]) + location.hash);
      }, 400);
    }
    db.ref('currentSong/updatedAt').on('value', s => { p = { updatedAt: s.val() }; lp = true; decide(); });
    db.ref('karaoke').on('value', s => { const v = s.val(); k = v ? { url: v.url, updatedAt: v.updatedAt } : null; lk = true; decide(); });
  },
  // a közös nézői cím (QR-kódokhoz): mindig a viewer.html
  url(){ return location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, 'viewer.html'); }
};
