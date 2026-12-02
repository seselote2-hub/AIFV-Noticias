const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const dbModule = require('./db');
const { moderateNews } = require('./moderation');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'aifv-news-secret-key-change-in-production-2026';

const uploadsDir = path.join(__dirname, '..', 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(uploadsDir));
app.use('/images', express.static(path.join(__dirname, '..', 'public', 'images')));
app.use(express.static(path.join(__dirname, '..', 'public')));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|gif|webp|mp4|webm|mov/;
    if (allowed.test(path.extname(file.originalname).toLowerCase()) && allowed.test(file.mimetype)) {
      return cb(null, true);
    }
    cb(new Error('Solo imágenes (jpg,png,gif,webp) y videos (mp4,webm,mov)'));
  }
});

function auth(required = true) {
  return (req, res, next) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      if (required) return res.status(401).json({ error: 'No autorizado' });
      req.user = null;
      return next();
    }
    try {
      const payload = jwt.verify(header.split(' ')[1], JWT_SECRET);
      const db = dbModule.get();
      const user = db.users.find(u => u.id === payload.id);
      if (!user || user.status !== 'active') {
        return res.status(401).json({ error: 'Usuario no válido o suspendido' });
      }
      req.user = {
        id: user.id,
        username: user.username,
        email: user.email,
        display_name: user.display_name,
        avatar: user.avatar,
        role: user.role,
        content_filter: user.content_filter
      };
      next();
    } catch (e) {
      if (required) return res.status(401).json({ error: 'Token inválido' });
      req.user = null;
      next();
    }
  };
}

function adminOnly(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Acceso solo para administradores' });
  }
  next();
}

// AUTH
app.post('/api/auth/register', (req, res) => {
  try {
    const { username, email, password, display_name } = req.body;
    if (!username || !email || !password) return res.status(400).json({ error: 'Usuario, email y contraseña obligatorios' });
    if (password.length < 6) return res.status(400).json({ error: 'Contraseña mínimo 6 caracteres' });
    const db = dbModule.get();
    if (db.users.some(u => u.username === username.trim() || u.email === email.trim().toLowerCase())) {
      return res.status(409).json({ error: 'El usuario o email ya existe' });
    }
    const user = {
      id: db.nextIds.users++,
      username: username.trim(),
      email: email.trim().toLowerCase(),
      password_hash: bcrypt.hashSync(password, 10),
      display_name: display_name || username,
      avatar: '/images/default-avatar.svg',
      role: 'user',
      status: 'active',
      content_filter: 'all_public',
      created_at: new Date().toISOString(),
      last_login: null
    };
    db.users.push(user);
    dbModule.save();
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      user: { id: user.id, username: user.username, email: user.email, display_name: user.display_name, avatar: user.avatar, role: user.role, content_filter: user.content_filter },
      token
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al registrar' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body;
    const db = dbModule.get();
    const user = db.users.find(u => u.username === username || u.email === username);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }
    if (user.status !== 'active') return res.status(403).json({ error: 'Cuenta suspendida o baneada' });
    user.last_login = new Date().toISOString();
    dbModule.save();
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      user: { id: user.id, username: user.username, email: user.email, display_name: user.display_name, avatar: user.avatar, role: user.role, content_filter: user.content_filter },
      token
    });
  } catch (e) {
    res.status(500).json({ error: 'Error al iniciar sesión' });
  }
});

app.get('/api/auth/me', auth(true), (req, res) => {
  res.json({ user: req.user });
});

// USERS
app.get('/api/users/:id', auth(false), (req, res) => {
  const db = dbModule.get();
  const user = db.users.find(u => u.id === parseInt(req.params.id) && u.status === 'active');
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  const news = db.news
    .filter(n => n.user_id === user.id && n.status === 'published')
    .sort((a, b) => new Date(b.published_at) - new Date(a.published_at))
    .slice(0, 20)
    .map(n => ({ id: n.id, title: n.title, category: n.category, classification: n.classification, published_at: n.published_at, views: n.views, media: n.media }));
  res.json({
    user: { id: user.id, username: user.username, display_name: user.display_name, avatar: user.avatar, role: user.role, created_at: user.created_at },
    news
  });
});

app.put('/api/users/me/filter', auth(true), (req, res) => {
  const { content_filter } = req.body;
  if (!['all', 'all_public', 'sensitive', 'adults'].includes(content_filter)) {
    return res.status(400).json({ error: 'Filtro no válido' });
  }
  const db = dbModule.get();
  const user = db.users.find(u => u.id === req.user.id);
  user.content_filter = content_filter;
  dbModule.save();
  res.json({ content_filter });
});

// NEWS
app.get('/api/news', auth(false), (req, res) => {
  try {
    const { category, q, sort = 'recent', limit = 20, offset = 0 } = req.query;
    const filter = req.user ? req.user.content_filter : 'all_public';
    let allowed = ['all_public'];
    if (filter === 'sensitive') allowed = ['all_public', 'sensitive'];
    else if (filter === 'adults' || filter === 'all') allowed = ['all_public', 'sensitive', 'adults_only'];

    const db = dbModule.get();
    let list = db.news.filter(n => n.status === 'published' && allowed.includes(n.classification));

    if (category) list = list.filter(n => n.category === category);
    if (q) {
      const qq = q.toLowerCase();
      list = list.filter(n => n.title.toLowerCase().includes(qq) || n.content.toLowerCase().includes(qq));
    }

    if (sort === 'popular') list.sort((a, b) => b.views - a.views || new Date(b.published_at) - new Date(a.published_at));
    else if (sort === 'featured') list.sort((a, b) => b.is_featured - a.is_featured || new Date(b.published_at) - new Date(a.published_at));
    else list.sort((a, b) => new Date(b.published_at) - new Date(a.published_at));

    const total = list.length;
    list = list.slice(parseInt(offset) || 0, (parseInt(offset) || 0) + (parseInt(limit) || 20));

    const result = list.map(n => {
      const author = db.users.find(u => u.id === n.user_id) || {};
      return {
        id: n.id, title: n.title, content: n.content, category: n.category, source_url: n.source_url,
        media: n.media || [], classification: n.classification, views: n.views, is_featured: n.is_featured,
        published_at: n.published_at, created_at: n.created_at,
        author_id: author.id, author_username: author.username, author_name: author.display_name, author_avatar: author.avatar
      };
    });
    res.json({ news: result, filter, total });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al obtener noticias' });
  }
});

app.get('/api/news/:id', auth(false), (req, res) => {
  const db = dbModule.get();
  const news = db.news.find(n => n.id === parseInt(req.params.id));
  if (!news) return res.status(404).json({ error: 'Noticia no encontrada' });

  const filter = req.user ? req.user.content_filter : 'all_public';
  const visible = {
    all_public: news.classification === 'all_public',
    sensitive: ['all_public', 'sensitive'].includes(news.classification),
    adults: true,
    all: true
  };
  if (news.status !== 'published' || !visible[filter]) {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Contenido no disponible con tu configuración de filtro' });
    }
  }

  news.views = (news.views || 0) + 1;
  dbModule.save();

  const author = db.users.find(u => u.id === news.user_id) || {};
  res.json({
    news: {
      ...news,
      author_username: author.username,
      author_name: author.display_name,
      author_avatar: author.avatar
    }
  });
});

app.post('/api/news', auth(true), upload.array('media', 5), async (req, res) => {
  try {
    const { title, content, category, source_url } = req.body;
    if (!title || !content || !category) {
      return res.status(400).json({ error: 'Título, contenido y categoría son obligatorios' });
    }
    const media = (req.files || []).map(f => `/uploads/${f.filename}`);
    const moderation = await moderateNews({ title, content, media });

    const db = dbModule.get();
    const news = {
      id: db.nextIds.news++,
      user_id: req.user.id,
      title: title.trim(),
      content: content.trim(),
      category,
      source_url: source_url || null,
      media,
      status: moderation.status,
      classification: moderation.classification,
      ai_analysis: moderation.ai_analysis,
      views: 0,
      is_featured: 0,
      is_popular: 0,
      published_at: moderation.status === 'published' ? new Date().toISOString() : null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    db.news.push(news);

    for (const provider of moderation.providers) {
      db.moderation_logs.push({
        id: db.nextIds.logs++,
        news_id: news.id,
        provider,
        result: moderation.classification,
        scores: moderation.ai_analysis.text?.scores || {},
        details: moderation.ai_analysis,
        decided_by: 'ai',
        created_at: new Date().toISOString()
      });
    }
    dbModule.save();

    res.status(201).json({
      news,
      moderation: {
        classification: moderation.classification,
        status: moderation.status,
        needsReview: moderation.status === 'under_review',
        message: moderation.status === 'under_review'
          ? 'La noticia ha sido enviada a revisión humana adicional'
          : moderation.classification === 'rejected'
            ? 'La noticia ha sido rechazada por el sistema de moderación'
            : `Noticia clasificada como: ${moderation.classification}`
      }
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message || 'Error al publicar' });
  }
});

app.post('/api/news/:id/request-review', auth(true), (req, res) => {
  const db = dbModule.get();
  const news = db.news.find(n => n.id === parseInt(req.params.id) && n.user_id === req.user.id);
  if (!news) return res.status(404).json({ error: 'Noticia no encontrada' });
  db.review_requests.push({
    id: db.nextIds.reviews++,
    news_id: news.id,
    user_id: req.user.id,
    reason: req.body.reason || 'Solicitud de revisión de clasificación',
    status: 'pending',
    created_at: new Date().toISOString()
  });
  dbModule.save();
  res.json({ message: 'Solicitud de revisión enviada' });
});

app.delete('/api/news/:id', auth(true), (req, res) => {
  const db = dbModule.get();
  const news = db.news.find(n => n.id === parseInt(req.params.id));
  if (!news) return res.status(404).json({ error: 'Noticia no encontrada' });
  if (news.user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Solo puedes eliminar tus propias publicaciones' });
  }
  db.news = db.news.filter(n => n.id !== news.id);
  dbModule.save();
  res.json({ message: 'Publicación eliminada' });
});

// ADMIN
app.get('/api/admin/news', auth(true), adminOnly, (req, res) => {
  const { status, classification } = req.query;
  const db = dbModule.get();
  let list = [...db.news];
  if (status) list = list.filter(n => n.status === status);
  if (classification) list = list.filter(n => n.classification === classification);
  list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  list = list.slice(0, 100).map(n => {
    const author = db.users.find(u => u.id === n.user_id) || {};
    return { ...n, author_username: author.username, author_name: author.display_name };
  });
  res.json({ news: list });
});

app.put('/api/admin/news/:id', auth(true), adminOnly, (req, res) => {
  const { status, classification, is_featured } = req.body;
  const db = dbModule.get();
  const news = db.news.find(n => n.id === parseInt(req.params.id));
  if (!news) return res.status(404).json({ error: 'Noticia no encontrada' });
  if (status) {
    news.status = status;
    if (status === 'published' && !news.published_at) news.published_at = new Date().toISOString();
  }
  if (classification) news.classification = classification;
  if (typeof is_featured !== 'undefined') news.is_featured = is_featured ? 1 : 0;
  news.updated_at = new Date().toISOString();
  db.moderation_logs.push({
    id: db.nextIds.logs++,
    news_id: news.id,
    provider: 'admin',
    result: classification || status,
    details: req.body,
    decided_by: req.user.username,
    created_at: new Date().toISOString()
  });
  dbModule.save();
  res.json({ news });
});

app.get('/api/admin/stats', auth(true), adminOnly, (req, res) => {
  const db = dbModule.get();
  const byClass = {};
  db.news.forEach(n => { byClass[n.classification] = (byClass[n.classification] || 0) + 1; });
  res.json({
    total_news: db.news.length,
    published: db.news.filter(n => n.status === 'published').length,
    pending: db.news.filter(n => ['pending', 'under_review'].includes(n.status)).length,
    rejected: db.news.filter(n => n.status === 'rejected').length,
    users: db.users.length,
    by_classification: Object.entries(byClass).map(([classification, count]) => ({ classification, count }))
  });
});

app.get('/api/admin/users', auth(true), adminOnly, (req, res) => {
  const db = dbModule.get();
  res.json({
    users: db.users.map(u => ({
      id: u.id, username: u.username, email: u.email, display_name: u.display_name,
      role: u.role, status: u.status, created_at: u.created_at, last_login: u.last_login
    }))
  });
});

app.put('/api/admin/users/:id/status', auth(true), adminOnly, (req, res) => {
  const { status } = req.body;
  if (!['active', 'suspended', 'banned'].includes(status)) return res.status(400).json({ error: 'Estado no válido' });
  const db = dbModule.get();
  const user = db.users.find(u => u.id === parseInt(req.params.id));
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  user.status = status;
  dbModule.save();
  res.json({ message: 'Estado actualizado' });
});

app.get('/api/categories', (req, res) => {
  res.json({
    categories: [
      { id: 'deportes', name: 'Deportes', icon: '⚽' },
      { id: 'política', name: 'Política', icon: '🏛️' },
      { id: 'tecnología', name: 'Tecnología', icon: '💻' },
      { id: 'entretenimiento', name: 'Entretenimiento', icon: '🎬' },
      { id: 'sucesos', name: 'Sucesos', icon: '🚨' },
      { id: 'ciencia', name: 'Ciencia', icon: '🔬' },
      { id: 'economía', name: 'Economía', icon: '📈' },
      { id: 'salud', name: 'Salud', icon: '🏥' },
      { id: 'cultura', name: 'Cultura', icon: '🎭' },
      { id: 'internacional', name: 'Internacional', icon: '🌍' }
    ]
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n🚀 AIFV NEWS running at http://localhost:${PORT}`);
  console.log(`   Admin: admin / admin123`);
  console.log(`   Demo:  demo / demo123\n`);
});
