const STYLE = `<meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:0 auto;padding:24px 16px;color:#1f2933}
h1{font-size:24px;color:#0f766e;margin:0 0 8px}code{background:#f1f5f9;padding:2px 6px;border-radius:4px;word-break:break-all}
.btn{display:inline-block;background:#0f766e;color:#fff;border:0;border-radius:8px;padding:12px 18px;font-size:16px;cursor:pointer;text-decoration:none;margin:4px 8px 4px 0}
.btn.ghost{background:#fff;color:#0f766e;border:1px solid #0f766e}.muted{color:#64748b;font-size:14px}
li.ok{color:#166534}li.dup{color:#92400e}li.err{color:#b91c1c}.box{border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:16px 0}
</style>`

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function landingPage(mcpUrl: string, uploadUrl: string): string {
  return `<!DOCTYPE html><html lang="hu"><head><meta charset="utf-8"><title>Egészség-wiki</title>${STYLE}</head><body>
<h1>Egészség-wiki</h1>
<p>Saját leleteidből forráshivatkozásos egészségügyi wiki, a te Google Drive-odban tárolva.</p>
<div class="box"><b>1. Kösd be a Claude-ba</b><br>Claude → Beállítások → Connectors → Egyéni connector hozzáadása, és add meg ezt a címet:<br><code>${esc(mcpUrl)}</code></div>
<div class="box"><b>2. Töltsd fel a leleteidet</b><br><a class="btn" href="${esc(uploadUrl)}">Leletek feltöltése</a></div>
<div class="box"><b>3. Szólj a Claude-nak</b><br>„Dolgozd fel az új leleteimet, és építsd fel az egészség-wikimet.”</div>
<p class="muted">Nem orvosi eszköz, nem diagnosztizál. Az adataid a saját Google Drive-od „Egészség-wiki” mappájában vannak; a szerver nem tárolja őket.</p>
</body></html>`
}

export function errorPage(message: string): string {
  return `<!DOCTYPE html><html lang="hu"><head><meta charset="utf-8"><title>Egészség-wiki</title>${STYLE}</head><body>
<h1>Egészség-wiki</h1><p>${esc(message)}</p><p><a class="btn" href="/">Vissza</a></p></body></html>`
}

export function uploadPage(email: string, picker?: { apiKey: string; appId: string; clientId: string }): string {
  const pickerHtml = picker
    ? `<div class="box"><b>Már a Drive-odban vannak?</b><br><span class="muted">Válaszd ki őket (pl. a Bedobó mappából); az app csak a kiválasztott fájlokat látja.</span><br><button class="btn ghost" id="pick">Kiválasztás a Drive-ból</button></div>`
    : ''
  const pickerJs = picker
    ? `<script src="https://apis.google.com/js/api.js"></script><script>
const PICKER=${JSON.stringify(picker)};
document.getElementById('pick').onclick=async()=>{
  const t=await (await fetch('/feltoltes/token',{method:'POST',headers:{'X-HW':'1'}})).json();
  if(!t.token){log('Jelentkezz be újra.','err');return}
  gapi.load('picker',()=>{
    const view=new google.picker.DocsView(google.picker.ViewId.DOCS).setMimeTypes('application/pdf,image/png,image/jpeg,image/webp,text/plain').setIncludeFolders(true).setSelectFolderEnabled(false);
    new google.picker.PickerBuilder().addView(view).enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(t.token).setDeveloperKey(PICKER.apiKey).setAppId(PICKER.appId).setLocale('hu')
      .setCallback(async d=>{ if(d.action!==google.picker.Action.PICKED)return;
        const ids=d.docs.map(x=>x.id); log('Betöltés: '+ids.length+' fájl…');
        const r=await fetch('/feltoltes/drive',{method:'POST',headers:{'X-HW':'1','Content-Type':'application/json'},body:JSON.stringify({ids})});
        show(await r.json()); }).build().setVisible(true);
  });
};</script>`
    : ''
  return `<!DOCTYPE html><html lang="hu"><head><meta charset="utf-8"><title>Leletek feltöltése · Egészség-wiki</title>${STYLE}</head><body>
<h1>Leletek feltöltése</h1>
<p class="muted">Bejelentkezve: ${esc(email)} · <a href="/kijelentkezes">kijelentkezés</a></p>
<div class="box"><b>Fájlok a telefonról vagy a gépről</b><br><span class="muted">PDF (pl. Egészségablakból letöltött lelet) vagy fénykép. A fájlok a Drive-od „Egészség-wiki” mappájába kerülnek.</span><br>
<input type="file" id="files" multiple accept="application/pdf,image/*,.txt,.md" style="margin:12px 0"><br><button class="btn" id="up">Feltöltés</button></div>
${pickerHtml}
<ul id="log"></ul>
<p class="muted">Ha kész, írd a Claude-nak: „Dolgozd fel az új leleteimet.”</p>
<script>
const logEl=document.getElementById('log');
function log(t,c){const li=document.createElement('li');li.textContent=t;if(c)li.className=c;logEl.appendChild(li)}
function show(r){ if(r.error){log(r.error,'err');return}
  (r.imported||[]).forEach(x=>log('Betöltve: '+x.fileName+' ('+x.pages+' oldal'+(x.lowTextPages.length?', szkennelt oldalak: '+x.lowTextPages.join(', '):'')+')','ok'));
  (r.duplicates||[]).forEach(x=>log('Már bent volt: '+x.fileName,'dup'));
  (r.skipped||[]).forEach(x=>log('Kihagyva: '+x.fileName+' – '+x.reason,'err')); }
document.getElementById('up').onclick=async()=>{
  const files=[...document.getElementById('files').files]; if(!files.length){log('Válassz ki legalább egy fájlt.','err');return}
  for(const f of files){ log('Feltöltés: '+f.name+'…');
    try{const r=await fetch('/feltoltes/fajl?nev='+encodeURIComponent(f.name),{method:'POST',headers:{'X-HW':'1','Content-Type':'application/octet-stream'},body:f});
      show(await r.json());}catch(e){log('Hiba: '+f.name+' – '+e.message,'err')} }
};
</script>${pickerJs}
</body></html>`
}
