const http = require("http");
const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const { MsEdgeTTS, OUTPUT_FORMAT } = require("msedge-tts");
const { createFraudEngine } = require("./fraud");

const PORT = Number(process.env.PORT) || 3847;
const PUBLIC_DIR = path.join(__dirname, "public");
const fraud = createFraudEngine();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

const seedProfiles = [
  {
    id: "seed-helena",
    name: "Helena",
    age: 29,
    city: "São Paulo",
    bio: "Professora de música. Gosto de rádio, conversas longas e caminhadas com descrição do caminho.",
    interests: ["música", "livros em áudio", "café"],
    likesBack: true,
    seed: true
  },
  {
    id: "seed-rafael",
    name: "Rafael",
    age: 34,
    city: "Campinas",
    bio: "Engenheiro de software. Curto podcasts, culinária e trilha sonora de filmes.",
    interests: ["tecnologia", "culinária", "cinema"],
    likesBack: false,
    seed: true
  },
  {
    id: "seed-lucia",
    name: "Lúcia",
    age: 31,
    city: "Belo Horizonte",
    bio: "Jornalista. Gosto de teatro com audiodescrição, viagens e conversa boa.",
    interests: ["teatro", "viagem", "notícias"],
    likesBack: true,
    seed: true
  },
  {
    id: "seed-marina",
    name: "Marina",
    age: 27,
    city: "Curitiba",
    bio: "Fisioterapeuta. Adoro dança, natureza e histórias de pessoas.",
    interests: ["dança", "natureza", "amizade"],
    likesBack: false,
    seed: true
  },
  {
    id: "seed-paulo",
    name: "Paulo",
    age: 36,
    city: "Recife",
    bio: "Músico. Toco violão, gosto de praia e de conhecer gente nova sem pressa.",
    interests: ["música", "praia", "conversa"],
    likesBack: true,
    seed: true
  }
];

const users = new Map();
const swipes = new Map();
const matches = [];
const messages = [];
const ttsHits = new Map();
const TTS_VOICE = "pt-BR-FranciscaNeural";

for (const profile of seedProfiles) {
  users.set(profile.id, {
    ...profile,
    token: randomUUID(),
    violations: 0,
    risk: 0,
    blocked: false,
    createdAt: Date.now()
  });
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, X-Session-Token",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    age: user.age,
    city: user.city,
    bio: user.bio,
    interests: user.interests,
    seed: Boolean(user.seed)
  };
}

function getSwipes(userId) {
  if (!swipes.has(userId)) swipes.set(userId, new Map());
  return swipes.get(userId);
}

function alreadyMatched(a, b) {
  return matches.some(
    (item) =>
      (item.a === a && item.b === b) || (item.a === b && item.b === a)
  );
}

function createMatch(a, b) {
  if (alreadyMatched(a, b)) return;
  matches.push({ a, b, createdAt: Date.now() });
}

function maybeAutoLike(fromId, toId) {
  const target = users.get(toId);
  if (!target || !target.seed || !target.likesBack || target.blocked) return;
  const targetSwipes = getSwipes(toId);
  if (!targetSwipes.has(fromId)) {
    targetSwipes.set(fromId, "like");
  }
}

function tokenFrom(req, url, body) {
  return (
    (body && body.token) ||
    url.searchParams.get("token") ||
    req.headers["x-session-token"] ||
    ""
  );
}

function requireUser(userId, token) {
  const user = users.get(String(userId || ""));
  if (!user || user.seed || !token || user.token !== token) return null;
  return user;
}

function ttsAllowed(ip) {
  const now = Date.now();
  const recent = (ttsHits.get(ip) || []).filter((item) => now - item < 60000);
  if (recent.length >= 40) {
    ttsHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  ttsHits.set(ip, recent);
  return true;
}

async function synthesizePortuguese(text) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(TTS_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = await tts.toStream(text);
  const chunks = [];
  try {
    for await (const chunk of audioStream) chunks.push(chunk);
  } finally {
    tts.close();
  }
  return Buffer.concat(chunks);
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  const relative = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = path.normalize(path.join(PUBLIC_DIR, relative));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Acesso negado");
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Página não encontrada");
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, X-Session-Token",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
    });
    res.end();
    return;
  }

  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const ip = clientIp(req);

  try {
    if (url.pathname === "/api/health" && req.method === "GET") {
      json(res, 200, {
        ok: true,
        users: users.size,
        matches: matches.length,
        blocked: [...users.values()].filter((user) => user.blocked).length,
        voice: { lang: "pt-BR", name: TTS_VOICE }
      });
      return;
    }

    if (url.pathname === "/api/tts" && req.method === "POST") {
      const body = await readBody(req);
      const text = String(body.text || "").replace(/\s+/g, " ").trim();
      if (!text) {
        json(res, 400, { error: "Texto vazio." });
        return;
      }
      if (text.length > 1200) {
        json(res, 400, { error: "Texto longo demais para a voz." });
        return;
      }
      if (!ttsAllowed(ip)) {
        json(res, 429, { error: "Muitas falas seguidas. Espere um pouco." });
        return;
      }
      const audio = await synthesizePortuguese(text);
      res.writeHead(200, {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
        "X-Voice-Lang": "pt-BR",
        "X-Voice-Name": TTS_VOICE
      });
      res.end(audio);
      return;
    }

    if (url.pathname === "/api/safety" && req.method === "GET") {
      json(res, 200, fraud.summary());
      return;
    }

    if (url.pathname === "/api/users" && req.method === "POST") {
      const body = await readBody(req);
      const interests = Array.isArray(body.interests)
        ? body.interests.map((item) => String(item).trim()).filter(Boolean)
        : String(body.interests || "")
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean);

      const check = fraud.validateProfile(
        {
          name: body.name,
          age: body.age,
          city: body.city,
          bio: body.bio,
          interests
        },
        ip
      );

      if (!check.ok) {
        fraud.recordIncident({
          source: "profile",
          ip,
          reasons: check.reasons,
          blocked: true,
          auto: true,
          preview: String(body.name || "").slice(0, 40)
        });
        json(res, 400, {
          error: "Perfil recusado pela proteção do aplicativo.",
          reasons: check.reasons
        });
        return;
      }

      const user = {
        id: randomUUID(),
        token: randomUUID(),
        name: check.sanitized.name,
        age: Number(body.age),
        city: check.sanitized.city,
        bio: check.sanitized.bio,
        interests: check.sanitized.interests,
        seed: false,
        likesBack: false,
        violations: 0,
        risk: 0,
        blocked: false,
        createdAt: Date.now()
      };
      users.set(user.id, user);
      json(res, 201, { user: publicUser(user), token: user.token });
      return;
    }

    if (url.pathname.startsWith("/api/users/") && req.method === "GET") {
      const id = url.pathname.split("/")[3];
      const user = users.get(id);
      if (!user || user.blocked) {
        json(res, 404, { error: "Pessoa não encontrada." });
        return;
      }
      json(res, 200, { user: publicUser(user) });
      return;
    }

    if (url.pathname === "/api/discover" && req.method === "GET") {
      const user = requireUser(url.searchParams.get("userId"), tokenFrom(req, url));
      if (!user) {
        json(res, 401, { error: "Sessão inválida." });
        return;
      }
      if (user.blocked) {
        json(res, 403, { error: "Esta conta foi bloqueada por segurança." });
        return;
      }
      const seen = getSwipes(user.id);
      const people = [...users.values()]
        .filter(
          (other) =>
            other.id !== user.id &&
            !seen.has(other.id) &&
            !fraud.isHiddenFrom(user.id, other)
        )
        .sort((a, b) => Number(a.seed) - Number(b.seed) || a.createdAt - b.createdAt)
        .map(publicUser);
      json(res, 200, { people });
      return;
    }

    if (url.pathname === "/api/swipe" && req.method === "POST") {
      const body = await readBody(req);
      const user = requireUser(body.userId, tokenFrom(req, url, body));
      const target = users.get(String(body.targetId || ""));
      const action = body.action === "like" ? "like" : body.action === "pass" ? "pass" : "";
      if (!user || !target || user.id === target.id || !action) {
        json(res, 400, { error: "Ação inválida." });
        return;
      }
      if (user.blocked) {
        json(res, 403, { error: "Esta conta foi bloqueada por segurança." });
        return;
      }
      if (fraud.isHiddenFrom(user.id, target)) {
        json(res, 403, { error: "Este perfil não está disponível." });
        return;
      }

      const suspicious = fraud.noteAction(user, action === "like" ? "like" : "swipe", ip);
      if (suspicious.length) {
        fraud.addViolation(user, suspicious, ip, "behavior");
        if (user.blocked) {
          json(res, 403, {
            error: "Conta bloqueada por comportamento suspeito.",
            reasons: suspicious
          });
          return;
        }
      }

      getSwipes(user.id).set(target.id, action);
      let matched = false;
      let matchUser = null;

      if (action === "like") {
        maybeAutoLike(user.id, target.id);
        const theirAction = getSwipes(target.id).get(user.id);
        if (theirAction === "like") {
          createMatch(user.id, target.id);
          matched = true;
          matchUser = publicUser(target);
        }
      }

      json(res, 200, { ok: true, action, matched, matchUser });
      return;
    }

    if (url.pathname === "/api/matches" && req.method === "GET") {
      const user = requireUser(url.searchParams.get("userId"), tokenFrom(req, url));
      if (!user) {
        json(res, 401, { error: "Sessão inválida." });
        return;
      }
      const list = matches
        .filter((item) => item.a === user.id || item.b === user.id)
        .map((item) => users.get(item.a === user.id ? item.b : item.a))
        .filter((other) => other && !fraud.isHiddenFrom(user.id, other))
        .map(publicUser);
      json(res, 200, { matches: list });
      return;
    }

    if (url.pathname === "/api/messages" && req.method === "GET") {
      const user = requireUser(url.searchParams.get("userId"), tokenFrom(req, url));
      const withId = url.searchParams.get("withId");
      if (!user || !withId) {
        json(res, 401, { error: "Sessão inválida." });
        return;
      }
      if (!alreadyMatched(user.id, withId)) {
        json(res, 403, { error: "Só é possível conversar depois do match." });
        return;
      }
      const thread = messages
        .filter(
          (item) =>
            (item.fromId === user.id && item.toId === withId) ||
            (item.fromId === withId && item.toId === user.id)
        )
        .map((item) => ({
          id: item.id,
          fromId: item.fromId,
          toId: item.toId,
          text: item.text,
          at: item.at
        }));
      json(res, 200, { messages: thread });
      return;
    }

    if (url.pathname === "/api/messages" && req.method === "POST") {
      const body = await readBody(req);
      const user = requireUser(body.userId, tokenFrom(req, url, body));
      const target = users.get(String(body.toId || ""));
      if (!user || !target) {
        json(res, 400, { error: "Conversa inválida." });
        return;
      }
      if (user.blocked) {
        json(res, 403, { error: "Esta conta foi bloqueada por segurança." });
        return;
      }
      if (!alreadyMatched(user.id, target.id) || fraud.isHiddenFrom(user.id, target)) {
        json(res, 403, { error: "Só é possível conversar depois do match." });
        return;
      }

      const inspected = fraud.inspectMessage(body.text);
      const flood = fraud.noteAction(user, "message", ip);
      if (!inspected.ok || flood.length) {
        const reasons = [...inspected.reasons, ...flood];
        fraud.addViolation(user, reasons, ip, "message");
        json(res, 400, {
          error: "Mensagem bloqueada pela proteção do aplicativo.",
          reasons,
          blockedAccount: Boolean(user.blocked)
        });
        return;
      }

      const message = {
        id: randomUUID(),
        fromId: user.id,
        toId: target.id,
        text: inspected.text,
        at: new Date().toISOString()
      };
      messages.push(message);
      json(res, 201, { message });
      return;
    }

    if (url.pathname === "/api/report" && req.method === "POST") {
      const body = await readBody(req);
      const user = requireUser(body.userId, tokenFrom(req, url, body));
      const target = users.get(String(body.targetId || ""));
      if (!user || !target || user.id === target.id) {
        json(res, 400, { error: "Reporte inválido." });
        return;
      }
      const incident = fraud.reportUser({
        reporter: user,
        target,
        reason: body.reason,
        ip
      });
      json(res, 200, {
        ok: true,
        blocked: Boolean(target.blocked),
        incidentId: incident.id
      });
      return;
    }

    if (url.pathname === "/api/block" && req.method === "POST") {
      const body = await readBody(req);
      const user = requireUser(body.userId, tokenFrom(req, url, body));
      const target = users.get(String(body.targetId || ""));
      if (!user || !target || user.id === target.id) {
        json(res, 400, { error: "Bloqueio inválido." });
        return;
      }
      fraud.blockUser({ actor: user, target, ip });
      json(res, 200, { ok: true });
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      json(res, 404, { error: "Rota não encontrada." });
      return;
    }

    serveStatic(req, res);
  } catch (error) {
    json(res, 500, { error: "Erro interno. Tente de novo." });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Encontro Acessível em http://127.0.0.1:${PORT}`);
});
