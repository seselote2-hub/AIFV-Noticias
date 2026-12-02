/**
 * Simple persistent JSON database for AIFV NEWS
 * (Easy to replace later with SQLite / Postgres)
 */
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'aifv.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const defaultData = {
  users: [],
  news: [],
  moderation_logs: [],
  review_requests: [],
  nextIds: { users: 1, news: 1, logs: 1, reviews: 1 }
};

function load() {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch (e) {
    console.error('DB load error', e.message);
  }
  return structuredClone(defaultData);
}

function save(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

let db = load();

// Seed if empty
if (db.users.length === 0) {
  const adminHash = bcrypt.hashSync('admin123', 10);
  const demoHash = bcrypt.hashSync('demo123', 10);
  db.users.push({
    id: db.nextIds.users++,
    username: 'admin',
    email: 'admin@aifv.news',
    password_hash: adminHash,
    display_name: 'Administrador AIFV',
    avatar: '/images/default-avatar.svg',
    role: 'admin',
    status: 'active',
    content_filter: 'all',
    created_at: new Date().toISOString(),
    last_login: null
  });
  db.users.push({
    id: db.nextIds.users++,
    username: 'demo',
    email: 'demo@aifv.news',
    password_hash: demoHash,
    display_name: 'Usuario Demo',
    avatar: '/images/default-avatar.svg',
    role: 'user',
    status: 'active',
    content_filter: 'all_public',
    created_at: new Date().toISOString(),
    last_login: null
  });

  const samples = [
    {
      title: 'Avance en inteligencia artificial genera nuevas oportunidades en salud',
      content: 'Investigadores de varias universidades han presentado un modelo de IA capaz de detectar enfermedades raras a partir de imágenes médicas con una precisión superior al 95%. El sistema, entrenado con datos anonimizados, promete reducir tiempos de diagnóstico en zonas rurales. Expertos destacan la transparencia del modelo y la posibilidad de auditoría humana en cada decisión.',
      category: 'tecnología',
      classification: 'all_public',
      status: 'published',
      is_featured: 1,
      views: 128
    },
    {
      title: 'Cumbre internacional busca acuerdos sobre cambio climático',
      content: 'Líderes de más de 100 países se reúnen esta semana para negociar reducciones de emisiones. Aunque existen desacuerdos sobre el financiamiento a naciones en desarrollo, se espera un documento final con metas actualizadas para 2030. Organizaciones ambientales han pedido mayor ambición y mecanismos de verificación independientes.',
      category: 'política',
      classification: 'all_public',
      status: 'published',
      is_featured: 1,
      views: 95
    },
    {
      title: 'Equipo local clasifica a la final del campeonato nacional',
      content: 'Con una victoria 3-1 en el partido de semifinales, el equipo de la ciudad aseguró su lugar en la gran final que se disputará el próximo domingo. El delantero estrella anotó un doblete y el portero realizó varias atajadas decisivas. Los aficionados ya preparan la celebración en las calles del centro.',
      category: 'deportes',
      classification: 'all_public',
      status: 'published',
      is_featured: 0,
      views: 210
    },
    {
      title: 'Nuevo descubrimiento astronómico: exoplaneta en zona habitable',
      content: 'Astrónomos utilizando el telescopio espacial James Webb han confirmado la existencia de un exoplaneta rocoso a 40 años luz de la Tierra, ubicado en la zona habitable de su estrella. Análisis preliminares de su atmósfera sugieren posibles indicios de vapor de agua. Se planean observaciones adicionales en los próximos meses.',
      category: 'ciencia',
      classification: 'all_public',
      status: 'published',
      is_featured: 0,
      views: 67
    }
  ];

  const adminId = 1;
  samples.forEach(s => {
    db.news.push({
      id: db.nextIds.news++,
      user_id: adminId,
      title: s.title,
      content: s.content,
      category: s.category,
      source_url: null,
      media: [],
      status: s.status,
      classification: s.classification,
      ai_analysis: { text: { classification: s.classification, provider: 'seed' }, decision: 'seed' },
      views: s.views,
      is_featured: s.is_featured,
      is_popular: 0,
      published_at: new Date(Date.now() - Math.random() * 86400000 * 3).toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
  });
  save(db);
  console.log('✅ Seeded admin (admin/admin123), demo (demo/demo123) and sample news');
}

module.exports = {
  get() { return db; },
  save() { save(db); },
  reload() { db = load(); return db; }
};
