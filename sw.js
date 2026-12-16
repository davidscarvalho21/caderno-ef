const CACHE = 'caderno-ef-v28';
const FILES = ['./', './index.html', './app.js', './dados-fixos.js', './xlsx.full.min.js', './style.css', './manifest.webmanifest', './icon-192.png', './icon-512.png', './pdfjs/pdf.min.mjs', './pdfjs/pdf.worker.min.mjs'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

/* Android: ficheiros e links partilhados com a app instalada (share_target do manifesto).
   Ficam na loja 'docs' do IndexedDB (mesma base de dados e versão que app.js), pasta "Recebidos".
   Os links ficam marcados com link: true e a app passa-os para os dados (D.meusDocs) ao abrir. */
function abrirBD() {
  return new Promise((ok, erro) => {
    const r = indexedDB.open('caderno-ef', 4);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const loja of ['estado', 'copias', 'videos', 'docs']) if (!db.objectStoreNames.contains(loja)) db.createObjectStore(loja);
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
}
async function receberPartilha(pedido) {
  const fd = await pedido.formData();
  const ficheiros = fd.getAll('ficheiros').filter(f => f && typeof f !== 'string' && f.size);
  const titulo = String(fd.get('title') || '').trim();
  const url = ([fd.get('url'), fd.get('text')].filter(Boolean).join(' ').match(/https?:\/\/\S+/) || [])[0];
  const db = await abrirBD();
  await new Promise((ok, erro) => {
    const tx = db.transaction('docs', 'readwrite'), s = tx.objectStore('docs'), agora = Date.now();
    const id = i => 'x' + agora.toString(36) + i + Math.random().toString(36).slice(2, 6);
    ficheiros.forEach((f, i) => s.put({
      id: id(i), pasta: 'Recebidos', titulo: (ficheiros.length === 1 && titulo) || String(f.name || 'Documento').replace(/\.[^.]+$/, ''),
      nome: f.name, tipo: f.type || '', tam: f.size, blob: f, criado: new Date(agora + i).toISOString(),
    }, id(i)));
    if (url && !ficheiros.length) { const k = 'r' + id(0); s.put({ id: k, link: true, url, titulo, criado: new Date(agora).toISOString() }, k); }
    tx.oncomplete = ok; tx.onerror = () => erro(tx.error);
  });
  db.close();
  return Response.redirect(new URL('./index.html#/docs/Recebidos', self.registration.scope).href, 303);
}

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.origin === self.location.origin && u.pathname.endsWith('/partilhar')) {
    e.respondWith(receberPartilha(e.request).catch(() => Response.redirect(new URL('./index.html#/docs', self.registration.scope).href, 303)));
    return;
  }
  if (e.request.method !== 'GET') return;
  // vídeos e miniaturas do YouTube (outros domínios) passam direto, sem cache
  if (u.origin !== self.location.origin) return;
  // pedidos sem cache (botão "Procurar atualização") vão sempre ao servidor
  if (e.request.cache === 'no-store') return;
  e.respondWith(
    caches.match(e.request, {ignoreSearch: true}).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
