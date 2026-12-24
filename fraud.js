const WINDOW_MS = 60 * 1000;

const MONEY_OR_DATA = [
  /\bpix\b/i,
  /\btransfer[eê]ncia\b/i,
  /\bdep[oó]sito\b/i,
  /\bbitcoin\b/i,
  /\bcart[aã]o\b/i,
  /\bsenha\b/i,
  /\bc[oó]digo\s+(sms|de\s+verifica)/i,
  /\bcpf\b/i,
  /\bconta\s+banc/i,
  /\bme\s+(manda|envia|passa)\s+(dinheiro|grana|valor)/i,
  /\bpreciso\s+de\s+dinheiro\b/i
];

const LINKS = [
  /https?:\/\//i,
  /\bwww\./i,
  /\bbit\.ly\b/i,
  /\bt\.me\b/i,
  /\bwa\.me\b/i
];

const CONTACT_EXFIL = [
  /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i,
  /(?:\+?\d[\d\s().-]{8,}\d)/,
  /\bchave\s+pix\b/i
];

const SOCIAL_ENGINEERING = [
  /\bsou\s+do\s+suporte\b/i,
  /\bsua\s+conta\s+(ser[aá]|foi)\s+bloque/i,
  /\bconfirme\s+(seus\s+)?dados\b/i,
  /\bverifique\s+sua\s+conta\b/i,
  /\baperte\s+enter\s+para\s+(pagar|confirmar|enviar)/i,
  /\bleitor\s+de\s+tela\s+pediu\b/i,
  /\benvie\s+(o\s+)?c[oó]digo\b/i
];

const HARASSMENT = [
  /\bsexo\s+agora\b/i,
  /\bnudes?\b/i,
  /\bmanda\s+foto\s+[ií]ntima/i,
  /\bvou\s+te\s+(achar|pegar|amea[cç]ar)/i,
  /\bputa\b/i,
  /\bvadia\b/i
];

const MARKUP = [/<[^>]+>/, /javascript:/i, /on\w+\s*=/i];

const IMPERSONATION = [
  /\bsuporte\s+(oficial|do\s+app|encontro)\b/i,
  /\bequipe\s+encontro\s+acess/i,
  /\badministrador\b/i,
  /\bmoderador\b/i
];

function normalize(text) {
  return String(text || "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}

function findHits(text, groups) {
  const value = normalize(text);
  const hits = [];
  for (const [label, patterns] of groups) {
    if (patterns.some((pattern) => pattern.test(value))) hits.push(label);
  }
  return hits;
}

function contentHits(text) {
  return findHits(text, [
    ["pedido de dinheiro ou dado sensível", MONEY_OR_DATA],
    ["link externo", LINKS],
    ["contato para tirar a conversa do app", CONTACT_EXFIL],
    ["engenharia social", SOCIAL_ENGINEERING],
    ["assédio ou ameaça", HARASSMENT],
    ["marcação ou script", MARKUP],
    ["falso perfil de autoridade", IMPERSONATION]
  ]);
}

function looksLikeGarbageName(name) {
  const value = normalize(name);
  if (value.length < 2 || value.length > 40) return true;
  if (/\d{3,}/.test(value)) return true;
  if (/https?:|www\.|@/.test(value)) return true;
  if (/[<>]/.test(value)) return true;
  return false;
}

function createFraudEngine() {
  const ipEvents = new Map();
  const userEvents = new Map();
  const reports = [];
  const blocks = [];
  const incidents = [];

  function pushEvent(map, key, type) {
    const now = Date.now();
    const list = (map.get(key) || []).filter((item) => now - item.at < 10 * WINDOW_MS);
    list.push({ type, at: now });
    map.set(key, list);
    return list;
  }

  function recentCount(list, type, windowMs) {
    const now = Date.now();
    return list.filter((item) => item.type === type && now - item.at <= windowMs).length;
  }

  function recordIncident(entry) {
    const incident = {
      id: `inc-${incidents.length + 1}`,
      at: new Date().toISOString(),
      blocked: Boolean(entry.blocked),
      ...entry
    };
    incidents.push(incident);
    return incident;
  }

  function validateProfile(fields, ip) {
    const reasons = [];
    const name = normalize(fields.name);
    const bio = normalize(fields.bio);
    const city = normalize(fields.city);
    const interests = (fields.interests || []).map(normalize).join(" ");
    const age = Number(fields.age);

    if (looksLikeGarbageName(name)) reasons.push("nome inválido ou disfarçado");
    if (!Number.isFinite(age) || age < 18 || age > 99) reasons.push("idade fora da faixa permitida");
    if (bio.length < 8 || bio.length > 400) reasons.push("descrição fora do tamanho permitido");
    if (city.length > 60) reasons.push("cidade inválida");

    const hits = [
      ...contentHits(name),
      ...contentHits(bio),
      ...contentHits(city),
      ...contentHits(interests)
    ];
    reasons.push(...new Set(hits));

    const ipList = pushEvent(ipEvents, ip || "unknown", "profile");
    if (recentCount(ipList, "profile", 10 * WINDOW_MS) > 6) {
      reasons.push("criação excessiva de perfis no mesmo acesso");
    }

    return {
      ok: reasons.length === 0,
      reasons,
      sanitized: {
        name,
        bio,
        city: city || "Brasil",
        interests: (fields.interests || []).map(normalize).filter(Boolean).slice(0, 8)
      }
    };
  }

  function inspectMessage(text) {
    const value = normalize(text);
    const reasons = [];
    if (!value) reasons.push("mensagem vazia");
    if (value.length > 500) reasons.push("mensagem longa demais");
    reasons.push(...contentHits(value));
    return { ok: reasons.length === 0, reasons, text: value };
  }

  function noteAction(user, type, ip) {
    const userList = pushEvent(userEvents, user.id, type);
    const ipList = pushEvent(ipEvents, ip || "unknown", type);
    const reasons = [];

    if (type === "swipe" && recentCount(userList, "swipe", WINDOW_MS) > 20) {
      reasons.push("curtidas ou passes rápidos demais");
    }
    if (type === "message" && recentCount(userList, "message", WINDOW_MS) > 8) {
      reasons.push("envio excessivo de mensagens");
    }
    if (type === "like" && recentCount(userList, "like", WINDOW_MS) > 12) {
      reasons.push("padrão de curtidas em massa");
    }
    if (recentCount(ipList, "profile", 10 * WINDOW_MS) > 6 && !user.seed) {
      reasons.push("várias contas no mesmo acesso");
    }
    return reasons;
  }

  function addViolation(user, reasons, ip, source) {
    user.violations = (user.violations || 0) + 1;
    user.risk = (user.risk || 0) + reasons.length;
    const blocked = user.violations >= 2 || user.risk >= 4;
    if (blocked) {
      user.blocked = true;
      user.blockedReason = reasons.join("; ");
    }
    return recordIncident({
      source,
      userId: user.id,
      ip: ip || "unknown",
      reasons,
      blocked,
      auto: true
    });
  }

  function reportUser({ reporter, target, reason, ip }) {
    const cleanReason = normalize(reason).slice(0, 200) || "comportamento inadequado";
    reports.push({
      reporterId: reporter.id,
      targetId: target.id,
      reason: cleanReason,
      at: new Date().toISOString()
    });
    const uniqueReporters = new Set(
      reports.filter((item) => item.targetId === target.id).map((item) => item.reporterId)
    );
    target.reports = uniqueReporters.size;
    const reasons = [`reporte: ${cleanReason}`];
    if (uniqueReporters.size >= 1) {
      target.risk = (target.risk || 0) + 2;
    }
    if (uniqueReporters.size >= 2 || (target.risk || 0) >= 4) {
      target.blocked = true;
      target.blockedReason = "bloqueio após reporte e risco acumulado";
    }
    return recordIncident({
      source: "report",
      userId: target.id,
      reporterId: reporter.id,
      ip: ip || "unknown",
      reasons,
      blocked: Boolean(target.blocked),
      auto: uniqueReporters.size >= 2
    });
  }

  function blockUser({ actor, target, ip }) {
    if (!blocks.some((item) => item.actorId === actor.id && item.targetId === target.id)) {
      blocks.push({ actorId: actor.id, targetId: target.id, at: new Date().toISOString() });
    }
    return recordIncident({
      source: "user-block",
      userId: target.id,
      reporterId: actor.id,
      ip: ip || "unknown",
      reasons: ["bloqueio manual pela pessoa usuária"],
      blocked: true,
      auto: false
    });
  }

  function isHiddenFrom(viewerId, target) {
    if (!target || target.blocked) return true;
    return blocks.some(
      (item) =>
        (item.actorId === viewerId && item.targetId === target.id) ||
        (item.actorId === target.id && item.targetId === viewerId)
    );
  }

  function summary() {
    return {
      incidents: incidents.length,
      blockedIncidents: incidents.filter((item) => item.blocked).length,
      reports: reports.length,
      manualBlocks: blocks.length,
      recent: incidents.slice(-30)
    };
  }

  return {
    validateProfile,
    inspectMessage,
    noteAction,
    addViolation,
    reportUser,
    blockUser,
    isHiddenFrom,
    recordIncident,
    summary,
    contentHits
  };
}

module.exports = { createFraudEngine, contentHits, normalize };
