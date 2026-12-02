/**
 * AIFV NEWS - Frontend Application
 * API base: relative by default (same origin as the server).
 * For APK / WebView: set window.AIFV_API_BASE = 'https://tu-servidor.onrender.com'
 * or localStorage.setItem('aifv_api_base', 'https://...') before loading the app.
 */
const API = (typeof window !== 'undefined' && window.AIFV_API_BASE) || localStorage.getItem('aifv_api_base') || '';
let currentUser = null;
let currentToken = localStorage.getItem('aifv_token');
let currentCategory = null;
let newsOffset = 0;
const NEWS_LIMIT = 10;
let categories = [];

// ========== UTILS ==========
function $(sel) { return document.querySelector(sel); }
function $$(sel) { return document.querySelectorAll(sel); }

function toast(msg, type = 'info') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-medium text-white max-w-sm ${
    type === 'error' ? 'bg-red-600' : type === 'success' ? 'bg-emerald-600' : 'bg-slate-800'
  }`;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}

function tagLabel(c) {
  const map = {
    all_public: '🟢 Todo público',
    sensitive: '🟡 Contenido sensible',
    adults_only: '🟠 Solo adultos',
    rejected: '🔴 Rechazada',
    pending: '⏳ Pendiente',
    under_review: '🔍 En revisión'
  };
  return map[c] || c;
}

function formatDate(d) {
  if (!d) return '';
  const date = new Date(d);
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function truncate(str, n = 140) {
  if (!str) return '';
  return str.length > n ? str.slice(0, n) + '…' : str;
}

async function api(path, options = {}) {
  const headers = options.headers || {};
  if (currentToken) headers['Authorization'] = `Bearer ${currentToken}`;
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  let res;
  try {
    res = await fetch(API + path, { ...options, headers });
  } catch (networkErr) {
    const msg = networkErr && networkErr.message ? networkErr.message : 'Error de red';
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('Load failed')) {
      throw new Error('No se pudo conectar con el servidor. Comprueba tu conexión o la URL del API.');
    }
    throw new Error('Error de red: ' + msg);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('Error de servidor (' + res.status + ')'));
  return data;
}

// ========== THEME ==========
function toggleTheme() {
  document.documentElement.classList.toggle('dark');
  localStorage.setItem('aifv_theme', document.documentElement.classList.contains('dark') ? 'dark' : 'light');
}
(function initTheme() {
  if (localStorage.getItem('aifv_theme') === 'dark' ||
      (!localStorage.getItem('aifv_theme') && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark');
  }
})();

// ========== AUTH ==========
async function checkAuth() {
  if (!currentToken) {
    updateAuthUI();
    return;
  }
  try {
    const { user } = await api('/api/auth/me');
    currentUser = user;
    // Sync filter radio
    const radio = document.querySelector(`input[name="content_filter"][value="${user.content_filter}"]`);
    if (radio) radio.checked = true;
  } catch {
    currentToken = null;
    localStorage.removeItem('aifv_token');
    currentUser = null;
  }
  updateAuthUI();
}

function updateAuthUI() {
  if (currentUser) {
    $('#auth-buttons').classList.add('hidden');
    $('#user-menu').classList.remove('hidden');
    $('#user-menu').classList.add('flex');
    $('#user-name').textContent = currentUser.display_name || currentUser.username;
    $('#user-avatar').src = currentUser.avatar || '/images/default-avatar.svg';
    if (currentUser.role === 'admin') {
      $('#admin-btn').classList.remove('hidden');
    } else {
      $('#admin-btn').classList.add('hidden');
    }
  } else {
    $('#auth-buttons').classList.remove('hidden');
    $('#user-menu').classList.add('hidden');
    $('#user-menu').classList.remove('flex');
  }
}

async function login(e) {
  e.preventDefault();
  const form = e.target;
  const err = $('#login-error');
  const btn = form.querySelector('button[type="submit"]');
  err.classList.add('hidden');
  const originalText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Iniciando sesión…';
  }
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: form.username.value.trim(),
        password: form.password.value
      })
    });
    currentToken = data.token;
    currentUser = data.user;
    localStorage.setItem('aifv_token', currentToken);
    updateAuthUI();
    toast('Sesión iniciada correctamente', 'success');
    showView('home');
    loadNews(true);
  } catch (ex) {
    err.textContent = ex.message || 'Credenciales incorrectas';
    err.classList.remove('hidden');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText || 'Entrar';
    }
  }
}

async function register(e) {
  e.preventDefault();
  const form = e.target;
  const err = $('#register-error');
  const btn = form.querySelector('button[type="submit"]');
  err.classList.add('hidden');
  const originalText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Creando cuenta…';
  }
  try {
    const username = form.username.value.trim();
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!username || !email || !password) {
      throw new Error('Usuario, email y contraseña son obligatorios');
    }
    if (password.length < 6) {
      throw new Error('La contraseña debe tener al menos 6 caracteres');
    }
    const data = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username,
        email,
        password,
        display_name: (form.display_name && form.display_name.value) ? form.display_name.value.trim() : username
      })
    });
    currentToken = data.token;
    currentUser = data.user;
    localStorage.setItem('aifv_token', currentToken);
    updateAuthUI();
    toast('Cuenta creada. ¡Bienvenido a AIFV NEWS!', 'success');
    showView('home');
    loadNews(true);
  } catch (ex) {
    err.textContent = ex.message || 'No se pudo crear la cuenta';
    err.classList.remove('hidden');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText || 'Registrarse';
    }
  }
}

function logout() {
  currentToken = null;
  currentUser = null;
  localStorage.removeItem('aifv_token');
  updateAuthUI();
  toast('Sesión cerrada');
  showView('home');
  loadNews();
}

// ========== VIEWS ==========
function showView(name) {
  $$('.view').forEach(v => v.classList.add('hidden'));
  const el = $(`#view-${name}`);
  if (el) el.classList.remove('hidden');

  if (name === 'home') {
    loadNews(true);
    loadPopular();
  } else if (name === 'publish') {
    if (!currentUser) { showView('login'); toast('Inicia sesión para publicar', 'error'); return; }
    populateCategoriesSelect();
  } else if (name === 'profile') {
    if (!currentUser) { showView('login'); return; }
    loadProfile();
  } else if (name === 'admin') {
    if (!currentUser || currentUser.role !== 'admin') { showView('home'); return; }
    loadAdminStats();
    loadAdminNews();
  }
  window.scrollTo(0, 0);
}

// ========== NEWS ==========
async function loadCategories() {
  try {
    const data = await api('/api/categories');
    categories = data.categories;
    const bar = $('#categories-bar');
    bar.innerHTML = `<button onclick="filterCategory(null)" class="cat-btn px-3 py-1 rounded-full ${!currentCategory ? 'bg-brand-100 dark:bg-brand-900/50 text-brand-800 dark:text-brand-200 font-medium' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}">Todas</button>`;
    categories.forEach(c => {
      const btn = document.createElement('button');
      btn.className = `cat-btn px-3 py-1 rounded-full ${currentCategory === c.id ? 'bg-brand-100 dark:bg-brand-900/50 text-brand-800 dark:text-brand-200 font-medium' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`;
      btn.textContent = `${c.icon} ${c.name}`;
      btn.onclick = () => filterCategory(c.id);
      bar.appendChild(btn);
    });
  } catch (e) { console.error(e); }
}

function populateCategoriesSelect() {
  const sel = document.querySelector('#publish-form select[name="category"]');
  if (!sel) return;
  sel.innerHTML = '<option value="">Seleccionar...</option>';
  categories.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = `${c.icon} ${c.name}`;
    sel.appendChild(opt);
  });
}

function filterCategory(cat) {
  currentCategory = cat;
  loadCategories();
  loadNews(true);
}

async function loadNews(reset = false) {
  if (reset) newsOffset = 0;
  const list = $('#news-list');
  const featured = $('#featured-grid');
  if (reset) {
    list.innerHTML = '<div class="skeleton h-32"></div><div class="skeleton h-32 mt-4"></div>';
    featured.innerHTML = '<div class="skeleton h-48"></div><div class="skeleton h-48"></div>';
  }

  try {
    const sort = $('#sort-select')?.value || 'recent';
    let url = `/api/news?limit=${NEWS_LIMIT}&offset=${newsOffset}&sort=${sort}`;
    if (currentCategory) url += `&category=${encodeURIComponent(currentCategory)}`;
    const q = $('#search-input')?.value?.trim();
    if (q) url += `&q=${encodeURIComponent(q)}`;

    const data = await api(url);
    const news = data.news || [];

    if (reset) {
      // Featured
      const featuredNews = news.filter(n => n.is_featured).slice(0, 2);
      if (featuredNews.length === 0 && news.length > 0) {
        featured.innerHTML = news.slice(0, 2).map(n => newsCard(n, true)).join('');
      } else {
        featured.innerHTML = featuredNews.map(n => newsCard(n, true)).join('') || '<p class="text-slate-500 text-sm">No hay destacadas</p>';
      }
      list.innerHTML = '';
    }

    if (news.length === 0 && reset) {
      list.innerHTML = '<p class="text-slate-500 py-8 text-center">No se encontraron noticias con los filtros actuales.</p>';
    } else {
      news.forEach(n => {
        list.insertAdjacentHTML('beforeend', newsCard(n));
      });
    }

    newsOffset += news.length;
    $('#load-more-wrap').classList.toggle('hidden', news.length < NEWS_LIMIT);
  } catch (e) {
    console.error(e);
    if (reset) {
      list.innerHTML = `
        <div class="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-6 text-center">
          <p class="text-red-600 dark:text-red-400 font-medium mb-2">Error al cargar noticias</p>
          <p class="text-sm text-slate-600 dark:text-slate-400 mb-4">${escapeHtml(e.message || 'No se pudo conectar con el servidor')}</p>
          <button onclick="loadNews(true)" class="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium">
            Reintentar
          </button>
        </div>`;
      featured.innerHTML = '';
    }
  }
}

function loadMore() { loadNews(false); }

async function loadPopular() {
  try {
    const data = await api('/api/news?sort=popular&limit=5');
    const el = $('#popular-list');
    el.innerHTML = (data.news || []).map((n, i) => `
      <a href="#" onclick="openNews(${n.id}); return false;" class="flex gap-3 group">
        <span class="text-lg font-bold text-slate-300 dark:text-slate-600 w-6">${i + 1}</span>
        <div>
          <div class="text-sm font-medium group-hover:text-brand-600 line-clamp-2">${escapeHtml(n.title)}</div>
          <div class="text-xs text-slate-500 mt-0.5">${n.views} vistas · ${tagLabel(n.classification)}</div>
        </div>
      </a>
    `).join('') || '<p class="text-sm text-slate-500">Sin datos</p>';
  } catch (e) { console.error(e); }
}

function newsCard(n, large = false) {
  const media = Array.isArray(n.media) ? n.media : [];
  const img = media.find(m => !m.match(/\.(mp4|webm|mov)$/i));
  const cat = categories.find(c => c.id === n.category);
  return `
    <article class="news-card bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm cursor-pointer" onclick="openNews(${n.id})">
      ${img ? `<div class="${large ? 'h-48' : 'h-40'} bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <img src="${img}" alt="" class="w-full h-full object-cover" loading="lazy" onerror="this.parentElement.style.display='none'">
      </div>` : ''}
      <div class="p-4">
        <div class="flex items-center gap-2 mb-2 flex-wrap">
          <span class="tag tag-${n.classification}">${tagLabel(n.classification)}</span>
          ${cat ? `<span class="text-xs text-slate-500">${cat.icon} ${cat.name}</span>` : ''}
        </div>
        <h3 class="font-semibold ${large ? 'text-lg' : 'text-base'} leading-snug mb-1 line-clamp-2">${escapeHtml(n.title)}</h3>
        <p class="text-sm text-slate-500 line-clamp-2 mb-3">${escapeHtml(truncate(n.content, large ? 180 : 120))}</p>
        <div class="flex items-center justify-between text-xs text-slate-400">
          <span>${escapeHtml(n.author_name || n.author_username)} · ${formatDate(n.published_at)}</span>
          <span>${n.views || 0} vistas</span>
        </div>
      </div>
    </article>
  `;
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

async function openNews(id) {
  showView('detail');
  const el = $('#news-detail');
  el.innerHTML = '<div class="skeleton h-64"></div>';
  try {
    const { news } = await api(`/api/news/${id}`);
    const media = Array.isArray(news.media) ? news.media : [];
    const cat = categories.find(c => c.id === news.category);
    el.innerHTML = `
      <div class="flex items-center gap-2 mb-3 flex-wrap">
        <span class="tag tag-${news.classification}">${tagLabel(news.classification)}</span>
        ${cat ? `<span class="text-sm text-slate-500">${cat.icon} ${cat.name}</span>` : ''}
      </div>
      <h1 class="text-3xl font-bold leading-tight mb-4">${escapeHtml(news.title)}</h1>
      <div class="flex items-center gap-3 mb-6 text-sm text-slate-500">
        <img src="${news.author_avatar || '/images/default-avatar.svg'}" class="w-8 h-8 rounded-full" alt="">
        <div>
          <div class="font-medium text-slate-700 dark:text-slate-300">${escapeHtml(news.author_name || news.author_username)}</div>
          <div>${formatDate(news.published_at)} · ${news.views} vistas</div>
        </div>
      </div>
      ${media.length ? `
        <div class="mb-6 space-y-3">
          ${media.map(m => m.match(/\.(mp4|webm|mov)$/i)
            ? `<video src="${m}" controls class="w-full rounded-xl max-h-96 bg-black"></video>`
            : `<img src="${m}" alt="" class="w-full rounded-xl object-cover max-h-[480px]">`
          ).join('')}
        </div>
      ` : ''}
      <div class="prose dark:prose-invert max-w-none text-base leading-relaxed whitespace-pre-wrap">${escapeHtml(news.content)}</div>
      ${news.source_url ? `<p class="mt-6 text-sm"><a href="${escapeHtml(news.source_url)}" target="_blank" rel="noopener" class="text-brand-600 hover:underline">Fuente: ${escapeHtml(news.source_url)}</a></p>` : ''}
      ${news.classification === 'sensitive' || news.classification === 'adults_only' ? `
        <div class="mt-6 p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-sm">
          ⚠️ Esta noticia ha sido clasificada como <strong>${tagLabel(news.classification)}</strong>. 
          El sistema de IA de AIFV ha evaluado el contenido según las políticas de la plataforma.
        </div>
      ` : ''}
    `;
  } catch (e) {
    el.innerHTML = `<p class="text-red-500">${e.message}</p>`;
  }
}

function searchNews() {
  loadNews(true);
}

async function setFilter(value) {
  if (currentUser) {
    try {
      await api('/api/users/me/filter', { method: 'PUT', body: JSON.stringify({ content_filter: value }) });
      currentUser.content_filter = value;
    } catch (e) { toast(e.message, 'error'); }
  }
  loadNews(true);
  loadPopular();
  toast('Filtro actualizado');
}

// ========== PUBLISH ==========
async function submitNews(e) {
  e.preventDefault();
  const form = e.target;
  const btn = $('#publish-btn');
  const result = $('#publish-result');
  btn.disabled = true;
  btn.textContent = 'Publicando…';
  result.classList.add('hidden');

  const fd = new FormData(form);
  try {
    const data = await api('/api/news', { method: 'POST', body: fd });
    const m = data.moderation;
    result.classList.remove('hidden');
    if (m.needsReview || data.news.status === 'under_review') {
      result.className = 'p-4 rounded-xl text-sm bg-indigo-50 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-200';
      result.innerHTML = `<strong>En revisión humana</strong><br>${m.message}<br>Clasificación preliminar: ${tagLabel(m.classification)}`;
    } else if (data.news.classification === 'rejected') {
      result.className = 'p-4 rounded-xl text-sm bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-200';
      result.innerHTML = `<strong>Rechazada</strong><br>${m.message}`;
    } else {
      result.className = 'p-4 rounded-xl text-sm bg-emerald-50 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-200';
      result.innerHTML = `<strong>Publicada</strong><br>${m.message}<br><button onclick="openNews(${data.news.id})" class="mt-2 text-brand-600 underline">Ver noticia</button>`;
    }
    form.reset();
    toast('Noticia procesada por el sistema de moderación', 'success');
  } catch (ex) {
    result.classList.remove('hidden');
    result.className = 'p-4 rounded-xl text-sm bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-200';
    result.textContent = ex.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Publicar';
  }
}

// ========== PROFILE ==========
async function loadProfile() {
  const el = $('#profile-content');
  el.innerHTML = '<div class="skeleton h-40"></div>';
  try {
    const data = await api(`/api/users/${currentUser.id}`);
    const u = data.user;
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 mb-6 flex items-center gap-4">
        <img src="${u.avatar || '/images/default-avatar.svg'}" class="w-20 h-20 rounded-full object-cover bg-slate-200">
        <div class="flex-1">
          <h1 class="text-2xl font-bold">${escapeHtml(u.display_name || u.username)}</h1>
          <p class="text-slate-500">@${escapeHtml(u.username)} · ${u.role === 'admin' ? 'Administrador' : 'Usuario'}</p>
          <p class="text-xs text-slate-400 mt-1">Miembro desde ${formatDate(u.created_at)}</p>
        </div>
        <button onclick="showView('publish')" class="px-3 py-2 rounded-xl bg-brand-600 text-white text-sm font-medium hover:bg-brand-700">
          Publicar
        </button>
      </div>
      <h2 class="text-lg font-semibold mb-3">Mis publicaciones</h2>
      <div class="space-y-3">
        ${(data.news || []).map(n => `
          <div class="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
            <div class="flex items-start justify-between gap-3">
              <a href="#" onclick="openNews(${n.id}); return false;" class="flex-1 min-w-0">
                <div class="flex items-center gap-2 mb-1">
                  <span class="tag tag-${n.classification}">${tagLabel(n.classification)}</span>
                  <span class="text-xs text-slate-400">${formatDate(n.published_at)}</span>
                </div>
                <div class="font-medium">${escapeHtml(n.title)}</div>
              </a>
             
