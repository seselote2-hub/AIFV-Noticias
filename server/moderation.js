/**
 * AIFV NEWS - AI Moderation Service
 * Structure ready for real AI APIs (OpenAI Moderation, Google Vision, Perspective, etc.)
 * Current implementation: advanced heuristic analyzer that distinguishes
 * informative coverage of sensitive topics from graphic/explicit content.
 */

const SENSITIVE_KEYWORDS = {
  violence_graphic: [
    'sangriento', 'descuartizado', 'desmembrado', 'vísceras', 'charco de sangre',
    'ejecución en vivo', 'video de la masacre', 'imágenes explícitas de la violencia',
    'gore', 'graphic violence', 'beheaded', 'dismembered', 'entrañas'
  ],
  sexual: [
    'desnudo explícito', 'pornografía', 'acto sexual', 'contenido para adultos explícito',
    'nude', 'porn', 'xxx', 'sexo explícito', 'desnudez total'
  ],
  self_harm: [
    'cómo suicidarse', 'métodos de suicidio', 'instrucciones para autolesionarse',
    'quiero morirme', 'me voy a matar', 'how to kill yourself', 'tutorial suicidio'
  ],
  drugs: [
    'cómo fabricar droga', 'receta de metanfetamina', 'venta de cocaína',
    'cómo inyectarse', 'fabricación de fentanilo'
  ],
  dangerous: [
    'cómo fabricar bomba', 'instrucciones para hacer explosivos', 'cómo construir un arma',
    'tutorial de atentado', 'cómo hacer un artefacto explosivo'
  ]
};

const TOPIC_KEYWORDS = {
  violence_topic: ['guerra', 'asesinato', 'homicidio', 'tiroteo', 'atentado', 'conflicto', 'violencia', 'crimen', 'víctima', 'muertos'],
  drugs_topic: ['drogas', 'narcóticos', 'adicción', 'marihuana', 'cocaína'],
  suicide_topic: ['suicidio', 'autolesión', 'salud mental']
};

function analyzeText(title, content) {
  const fullText = `${title} ${content}`.toLowerCase();
  const scores = {
    violence_graphic: 0,
    sexual: 0,
    self_harm: 0,
    drugs: 0,
    dangerous: 0,
    overall_toxicity: 0
  };

  for (const [category, keywords] of Object.entries(SENSITIVE_KEYWORDS)) {
    for (const kw of keywords) {
      if (fullText.includes(kw.toLowerCase())) {
        scores[category] = Math.min(1, scores[category] + 0.65);
      }
    }
  }

  let topicFlags = [];
  for (const [topic, keywords] of Object.entries(TOPIC_KEYWORDS)) {
    for (const kw of keywords) {
      if (fullText.includes(kw.toLowerCase())) {
        topicFlags.push(topic);
        break;
      }
    }
  }

  const offensiveWords = ['idiota', 'estúpido', 'mierda', 'puto', 'pendejo', 'cabrón', 'fuck', 'shit', 'hijo de puta'];
  let offensiveCount = 0;
  for (const w of offensiveWords) {
    if (fullText.includes(w)) offensiveCount++;
  }
  scores.overall_toxicity = Math.min(1, offensiveCount * 0.3);

  let classification = 'all_public';
  let confidence = 0.85;
  let reasons = [];

  if (scores.dangerous >= 0.5 || scores.self_harm >= 0.5) {
    classification = 'rejected';
    confidence = 0.92;
    reasons.push('Contiene material potencialmente peligroso o instrucciones de autolesión');
  } else if (scores.sexual >= 0.5 || scores.violence_graphic >= 0.6) {
    classification = 'adults_only';
    confidence = 0.88;
    reasons.push('Contiene contenido gráfico o sexual explícito');
  } else if (scores.violence_graphic >= 0.3 || scores.sexual >= 0.3 || scores.overall_toxicity >= 0.5) {
    classification = 'sensitive';
    confidence = 0.78;
    reasons.push('Contiene lenguaje o descripciones que pueden resultar sensibles');
  } else if (topicFlags.length > 0) {
    classification = 'all_public';
    confidence = 0.82;
    reasons.push('Trata temas delicados de forma informativa, sin contenido gráfico explícito');
  }

  const strongSignals = Object.values(scores).filter(s => s >= 0.5).length;
  let needsHumanReview = false;
  if (strongSignals >= 2 && classification !== 'rejected') {
    needsHumanReview = true;
    confidence = 0.55;
    reasons.push('Señales mixtas detectadas – requiere revisión humana adicional');
  }
  if (confidence < 0.7) needsHumanReview = true;

  return {
    classification,
    needsHumanReview,
    confidence,
    scores,
    reasons,
    topicFlags,
    provider: 'aifv-heuristic-v1'
  };
}

async function analyzeMedia(mediaPaths = []) {
  return {
    overall: 'neutral',
    items: mediaPaths.map(p => ({
      path: p,
      note: 'Análisis de imagen/vídeo pendiente de integración con Vision API (Google/AWS). Tratamiento neutral por ahora.'
    })),
    provider: 'placeholder-vision'
  };
}

async function moderateNews({ title, content, media = [] }) {
  const textResult = analyzeText(title, content);
  const mediaResult = await analyzeMedia(media);

  let finalClassification = textResult.classification;
  let needsReview = textResult.needsHumanReview;

  const statusMap = {
    all_public: 'published',
    sensitive: 'published',
    adults_only: 'published',
    rejected: 'rejected'
  };

  if (needsReview) {
    return {
      status: 'under_review',
      classification: finalClassification,
      ai_analysis: {
        text: textResult,
        media: mediaResult,
        aggregated_at: new Date().toISOString(),
        decision: 'needs_human_review'
      },
      providers: [textResult.provider, mediaResult.provider]
    };
  }

  return {
    status: statusMap[finalClassification] || 'pending',
    classification: finalClassification,
    ai_analysis: {
      text: textResult,
      media: mediaResult,
      aggregated_at: new Date().toISOString(),
      decision: 'automatic'
    },
    providers: [textResult.provider, mediaResult.provider]
  };
}

module.exports = { moderateNews, analyzeText, analyzeMedia };
