const state = {
  user: null,
  token: null,
  people: [],
  index: 0,
  matches: [],
  conversaCom: null,
  mensagens: [],
  listening: false,
  recognition: null,
  somAtivo: false
};

const els = {
  anuncio: document.getElementById("anuncio"),
  status: document.getElementById("status"),
  form: document.getElementById("form-perfil"),
  erro: document.getElementById("erro-form"),
  inicio: document.getElementById("inicio"),
  descobrir: document.getElementById("descobrir"),
  matches: document.getElementById("matches"),
  conversa: document.getElementById("conversa"),
  linkDescobrir: document.getElementById("link-descobrir"),
  linkMatches: document.getElementById("link-matches"),
  linkConversa: document.getElementById("link-conversa"),
  saudacao: document.getElementById("saudacao"),
  cartao: document.getElementById("cartao"),
  nomePessoa: document.getElementById("nome-pessoa"),
  dadosPessoa: document.getElementById("dados-pessoa"),
  bioPessoa: document.getElementById("bio-pessoa"),
  interessesPessoa: document.getElementById("interesses-pessoa"),
  fila: document.getElementById("fila"),
  listaMatches: document.getElementById("lista-matches"),
  resumoMatches: document.getElementById("resumo-matches"),
  comando: document.getElementById("comando"),
  btnVoz: document.getElementById("btn-voz"),
  conversaCom: document.getElementById("conversa-com"),
  listaMensagens: document.getElementById("lista-mensagens"),
  textoMensagem: document.getElementById("texto-mensagem")
};

let vozBrasileira = null;
let falaPendente = 0;
let audioAtual = null;
const player = new Audio();
player.preload = "auto";
player.setAttribute("playsinline", "true");
player.setAttribute("webkit-playsinline", "true");

function langNormalizado(lang) {
  return String(lang || "").toLowerCase().replace(/_/g, "-");
}

function pontuarVoz(voz) {
  const lang = langNormalizado(voz.lang);
  const nome = String(voz.name || "").toLowerCase();
  if (!lang.startsWith("pt") && !/portugu/.test(nome)) return -1;
  let pontos = 0;
  if (lang === "pt-br") pontos += 120;
  else if (lang.startsWith("pt-br")) pontos += 110;
  else if (lang.startsWith("pt")) pontos += 40;
  if (/brasil|brazil|brazilian|pt-br/.test(nome)) pontos += 35;
  if (/maria|francisca|ant[oô]nio|antonio|luciana|vit[oó]ria|daniel|heloisa|heloísa/.test(nome)) pontos += 18;
  if (/google português do brasil|microsoft maria|microsoft daniel/.test(nome)) pontos += 25;
  if (lang === "pt-pt" || /portugal|europeu/.test(nome)) pontos -= 40;
  if (voz.localService) pontos += 4;
  return pontos;
}

function escolherVozBrasileira() {
  if (!("speechSynthesis" in window)) return null;
  const vozes = window.speechSynthesis.getVoices() || [];
  const escolhida = vozes
    .map((voz) => ({ voz, pontos: pontuarVoz(voz) }))
    .filter((item) => item.pontos >= 0)
    .sort((a, b) => b.pontos - a.pontos)[0];
  vozBrasileira = escolhida ? escolhida.voz : null;
  return vozBrasileira;
}

function emitirFala(frase) {
  const fala = new SpeechSynthesisUtterance(frase);
  const voz = vozBrasileira || escolherVozBrasileira();
  fala.lang = "pt-BR";
  fala.rate = 1;
  fala.pitch = 1;
  if (voz) {
    fala.voice = voz;
    fala.lang = langNormalizado(voz.lang).startsWith("pt-br") ? "pt-BR" : (voz.lang || "pt-BR");
  }
  window.speechSynthesis.speak(fala);
}

function prepararVozFalada() {
  if (!("speechSynthesis" in window)) return;
  escolherVozBrasileira();
  window.speechSynthesis.addEventListener("voiceschanged", () => {
    escolherVozBrasileira();
  });
  window.speechSynthesis.getVoices();
}

function pararAudio() {
  player.pause();
  if (audioAtual) {
    audioAtual.pause();
    audioAtual = null;
  }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

async function desbloquearAudio() {
  const silencio = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  player.src = silencio;
  player.volume = 1;
  await player.play();
  player.pause();
  state.somAtivo = true;
  const botao = document.getElementById("btn-ativar-som");
  if (botao) {
    botao.textContent = "Som ativado. Toque para ouvir de novo";
    botao.setAttribute("aria-pressed", "true");
  }
}

function partesDaFala(frase) {
  if (frase.length <= 280) return [frase];
  const partes = [];
  let atual = "";
  for (const pedaco of frase.split(/(?<=[.!?])\s+/)) {
    if ((atual + " " + pedaco).trim().length > 280 && atual) {
      partes.push(atual.trim());
      atual = pedaco;
    } else {
      atual = `${atual} ${pedaco}`.trim();
    }
  }
  if (atual) partes.push(atual.trim());
  return partes;
}

async function tocarParte(texto, pedido) {
  const resposta = await fetch("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: texto, lang: "pt-BR", voice: "pt-BR-FranciscaNeural" })
  });
  if (!resposta.ok) throw new Error("voz do servidor indisponível");
  const blob = await resposta.blob();
  if (pedido !== falaPendente) return;
  const url = URL.createObjectURL(blob);
  player.src = url;
  audioAtual = player;
  await player.play();
  await new Promise((resolve, reject) => {
    player.onended = resolve;
    player.onerror = reject;
  });
  URL.revokeObjectURL(url);
}

async function falarServidor(frase, pedido) {
  for (const parte of partesDaFala(frase)) {
    if (pedido !== falaPendente) return;
    await tocarParte(parte, pedido);
  }
}

function falarNavegador(frase) {
  const voz = escolherVozBrasileira();
  if (!voz || !langNormalizado(voz.lang).startsWith("pt")) return;
  emitirFala(frase);
}

function falar(texto, urgente) {
  const frase = String(texto || "").trim();
  if (!frase) return;
  els.anuncio.textContent = frase;
  els.status.textContent = frase;
  if (urgente) els.anuncio.setAttribute("aria-live", "assertive");
  if (!state.somAtivo) return;
  const pedido = ++falaPendente;
  pararAudio();
  falarServidor(frase, pedido).catch(() => {
    if (pedido !== falaPendente) return;
    falarNavegador(frase);
  });
}

function textoPerfil(pessoa) {
  if (!pessoa) return "Não há mais pessoas para conhecer agora.";
  const interesses = pessoa.interests && pessoa.interests.length
    ? `Interesses: ${pessoa.interests.join(", ")}.`
    : "Interesses não informados.";
  return `${pessoa.name}, ${pessoa.age} anos, ${pessoa.city}. ${pessoa.bio} ${interesses}`;
}

function pessoaAtual() {
  return state.people[state.index] || null;
}

function renderPessoa() {
  const pessoa = pessoaAtual();
  if (!pessoa) {
    els.nomePessoa.textContent = "Fim da lista";
    els.dadosPessoa.textContent = "";
    els.bioPessoa.textContent = "Você viu todas as pessoas disponíveis. Abra Meus matches ou atualize mais tarde.";
    els.interessesPessoa.textContent = "";
    els.fila.textContent = "Nenhuma pessoa restante.";
    return;
  }
  els.nomePessoa.textContent = pessoa.name;
  els.dadosPessoa.textContent = `${pessoa.age} anos, ${pessoa.city}`;
  els.bioPessoa.textContent = pessoa.bio;
  els.interessesPessoa.textContent = pessoa.interests && pessoa.interests.length
    ? `Interesses: ${pessoa.interests.join(", ")}`
    : "Interesses não informados";
  const restantes = state.people.length - state.index;
  els.fila.textContent = `${restantes} pessoa${restantes === 1 ? "" : "s"} restante${restantes === 1 ? "" : "s"} nesta lista.`;
}

function renderMatches() {
  els.listaMatches.innerHTML = "";
  if (!state.matches.length) {
    els.resumoMatches.textContent = "Você ainda não tem matches.";
    return;
  }
  els.resumoMatches.textContent = `Você tem ${state.matches.length} match${state.matches.length === 1 ? "" : "es"}.`;
  for (const pessoa of state.matches) {
    const item = document.createElement("li");
    const texto = document.createElement("p");
    texto.textContent = textoPerfil(pessoa);
    const botao = document.createElement("button");
    botao.type = "button";
    botao.textContent = `Conversar com ${pessoa.name}`;
    botao.addEventListener("click", () => abrirConversa(pessoa));
    item.appendChild(texto);
    item.appendChild(botao);
    els.listaMatches.appendChild(item);
  }
}

function renderMensagens() {
  els.listaMensagens.innerHTML = "";
  if (!state.conversaCom) {
    els.conversaCom.textContent = "Escolha um match para conversar.";
    return;
  }
  els.conversaCom.textContent = `Conversa com ${state.conversaCom.name}.`;
  if (!state.mensagens.length) {
    const vazio = document.createElement("li");
    vazio.textContent = "Ainda não há mensagens.";
    els.listaMensagens.appendChild(vazio);
    return;
  }
  for (const mensagem of state.mensagens) {
    const item = document.createElement("li");
    const quem = mensagem.fromId === state.user.id ? "Você" : state.conversaCom.name;
    item.textContent = `${quem}: ${mensagem.text}`;
    els.listaMensagens.appendChild(item);
  }
}

async function api(caminho, opcoes) {
  const headers = { "Content-Type": "application/json" };
  if (state.token) headers["X-Session-Token"] = state.token;
  const resposta = await fetch(caminho, { headers, ...opcoes });
  const dados = await resposta.json();
  if (!resposta.ok) {
    const extra = Array.isArray(dados.reasons) ? ` ${dados.reasons.join(". ")}.` : "";
    throw new Error((dados.error || "Não foi possível completar a ação.") + extra);
  }
  return dados;
}

function comSessao(caminho) {
  const junta = caminho.includes("?") ? "&" : "?";
  return `${caminho}${junta}userId=${encodeURIComponent(state.user.id)}&token=${encodeURIComponent(state.token)}`;
}

async function carregarPessoas() {
  const dados = await api(comSessao("/api/discover"));
  state.people = dados.people || [];
  state.index = 0;
  renderPessoa();
}

async function carregarMatches() {
  const dados = await api(comSessao("/api/matches"));
  state.matches = dados.matches || [];
  renderMatches();
}

async function carregarMensagens() {
  if (!state.conversaCom) return;
  const dados = await api(comSessao(`/api/messages?withId=${encodeURIComponent(state.conversaCom.id)}`));
  state.mensagens = dados.messages || [];
  renderMensagens();
}

function mostrarApp() {
  els.inicio.hidden = true;
  els.descobrir.hidden = false;
  els.matches.hidden = false;
  els.conversa.hidden = false;
  els.linkDescobrir.hidden = false;
  els.linkMatches.hidden = false;
  els.linkConversa.hidden = false;
  els.saudacao.textContent = `Olá, ${state.user.name}. Use L para curtir, D para passar e Espaço para ouvir o perfil. No celular, use os botões grandes.`;
}

async function abrirConversa(pessoa) {
  state.conversaCom = pessoa;
  await carregarMensagens();
  document.getElementById("titulo-conversa").focus();
  falar(`Conversa com ${pessoa.name} aberta. ${state.mensagens.length ? "Há mensagens na lista." : "Ainda não há mensagens."}`);
}

async function agir(acao) {
  const pessoa = pessoaAtual();
  if (!pessoa) {
    falar("Não há mais pessoas para curtir ou passar.");
    return;
  }
  try {
    const dados = await api("/api/swipe", {
      method: "POST",
      body: JSON.stringify({
        userId: state.user.id,
        token: state.token,
        targetId: pessoa.id,
        action: acao
      })
    });
    state.index += 1;
    renderPessoa();
    if (dados.matched && dados.matchUser) {
      await carregarMatches();
      falar(`Deu match com ${dados.matchUser.name}. ${textoPerfil(dados.matchUser)} Próximo perfil: ${textoPerfil(pessoaAtual())}`, true);
    } else if (acao === "like") {
      falar(`Você curtiu ${pessoa.name}. ${textoPerfil(pessoaAtual())}`);
    } else {
      falar(`Você passou de ${pessoa.name}. ${textoPerfil(pessoaAtual())}`);
    }
    els.cartao.focus();
  } catch (error) {
    falar(error.message, true);
  }
}

function ouvirPerfil() {
  falar(textoPerfil(pessoaAtual()));
}

function ajuda() {
  falar("Ajuda. Tab muda o foco. L ou seta direita curte. D ou seta esquerda passa. Espaço ouve o perfil. M abre matches. H ouve a ajuda. No celular, use os botões grandes ou diga curtir, passar, ouvir, matches, reportar, bloquear ou ajuda.");
}

async function reportar(pessoa) {
  if (!pessoa) {
    falar("Não há perfil para reportar.");
    return;
  }
  const dados = await api("/api/report", {
    method: "POST",
    body: JSON.stringify({
      userId: state.user.id,
      token: state.token,
      targetId: pessoa.id,
      reason: "comportamento inadequado ou suspeita de golpe"
    })
  });
  falar(dados.blocked
    ? `${pessoa.name} foi reportado e bloqueado.`
    : `${pessoa.name} foi reportado. A proteção vai analisar.`);
}

async function bloquear(pessoa) {
  if (!pessoa) {
    falar("Não há perfil para bloquear.");
    return;
  }
  await api("/api/block", {
    method: "POST",
    body: JSON.stringify({
      userId: state.user.id,
      token: state.token,
      targetId: pessoa.id
    })
  });
  if (pessoaAtual() && pessoaAtual().id === pessoa.id) {
    state.index += 1;
    renderPessoa();
  }
  await carregarMatches();
  if (state.conversaCom && state.conversaCom.id === pessoa.id) {
    state.conversaCom = null;
    state.mensagens = [];
    renderMensagens();
  }
  falar(`${pessoa.name} foi bloqueado. ${textoPerfil(pessoaAtual())}`);
}

async function executarComando(texto) {
  const comando = String(texto || "").trim().toLowerCase();
  if (!comando) return;
  if (!state.user) {
    falar("Primeiro crie seu perfil.");
    return;
  }
  if (["curtir", "like", "sim", "gostei"].includes(comando)) {
    await agir("like");
    return;
  }
  if (["passar", "nao", "não", "dislike", "pular"].includes(comando)) {
    await agir("pass");
    return;
  }
  if (["ouvir", "perfil", "ler"].includes(comando)) {
    ouvirPerfil();
    return;
  }
  if (["matches", "match", "lista"].includes(comando)) {
    await carregarMatches();
    document.getElementById("titulo-matches").focus();
    falar(`${els.resumoMatches.textContent} ${state.matches.map(textoPerfil).join(" ")}`.trim());
    return;
  }
  if (["reportar", "denunciar"].includes(comando)) {
    await reportar(pessoaAtual() || state.conversaCom);
    return;
  }
  if (["bloquear"].includes(comando)) {
    await bloquear(pessoaAtual() || state.conversaCom);
    return;
  }
  if (["ajuda", "help"].includes(comando)) {
    ajuda();
    return;
  }
  falar("Comando não reconhecido. Diga curtir, passar, ouvir, matches, reportar, bloquear ou ajuda.");
}

function prepararVoz() {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) {
    els.btnVoz.disabled = true;
    els.btnVoz.textContent = "Comando de voz indisponível neste navegador";
    return;
  }
  const recognition = new Speech();
  recognition.lang = "pt-BR";
  recognition.interimResults = false;
  recognition.continuous = true;
  recognition.onresult = (evento) => {
    const ultimo = evento.results[evento.results.length - 1];
    if (ultimo && ultimo[0]) executarComando(ultimo[0].transcript);
  };
  recognition.onerror = () => {
    state.listening = false;
    els.btnVoz.setAttribute("aria-pressed", "false");
    els.btnVoz.textContent = "Ativar comando de voz";
    falar("O comando de voz parou. Você pode continuar pelo teclado ou pelos botões.");
  };
  recognition.onend = () => {
    if (state.listening) {
      try { recognition.start(); } catch (error) {}
    }
  };
  state.recognition = recognition;
}

els.form.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  els.erro.hidden = true;
  const payload = {
    name: document.getElementById("nome").value,
    age: Number(document.getElementById("idade").value),
    city: document.getElementById("cidade").value,
    bio: document.getElementById("bio").value,
    interests: document.getElementById("interesses").value
  };
  try {
    const dados = await api("/api/users", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    state.user = dados.user;
    state.token = dados.token;
    mostrarApp();
    await carregarPessoas();
    await carregarMatches();
    document.getElementById("titulo-descobrir").focus();
    falar(`Perfil criado, ${state.user.name}. ${textoPerfil(pessoaAtual())} Use L para curtir e D para passar.`);
  } catch (error) {
    els.erro.hidden = false;
    els.erro.textContent = error.message;
    falar(error.message, true);
    document.getElementById("nome").focus();
  }
});

document.getElementById("form-mensagem").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (!state.conversaCom) {
    falar("Escolha um match antes de enviar mensagem.");
    return;
  }
  try {
    await api("/api/messages", {
      method: "POST",
      body: JSON.stringify({
        userId: state.user.id,
        token: state.token,
        toId: state.conversaCom.id,
        text: els.textoMensagem.value
      })
    });
    els.textoMensagem.value = "";
    await carregarMensagens();
    falar("Mensagem enviada.");
  } catch (error) {
    falar(error.message, true);
  }
});

document.getElementById("btn-ativar-som").addEventListener("click", async () => {
  try {
    await desbloquearAudio();
    falar("Som ativado. Encontro Acessível fala em português do Brasil. Preencha o formulário para começar.");
  } catch (error) {
    state.somAtivo = false;
    falar("Não foi possível ativar o som. Toque de novo no botão Ativar som.", true);
  }
});
document.getElementById("btn-ouvir-inicio").addEventListener("click", async () => {
  if (!state.somAtivo) {
    try { await desbloquearAudio(); } catch (error) {}
  }
  falar("Bem-vindo ao Encontro Acessível. Preencha nome, idade, cidade, sobre você e interesses. Depois pressione Entrar e começar. Na próxima tela, L curte, D passa e Espaço ouve o perfil. No celular, toque nos botões grandes.");
});
document.getElementById("btn-ouvir-perfil").addEventListener("click", ouvirPerfil);
document.getElementById("btn-curtir").addEventListener("click", () => agir("like"));
document.getElementById("btn-passar").addEventListener("click", () => agir("pass"));
document.getElementById("btn-reportar-perfil").addEventListener("click", () => reportar(pessoaAtual()));
document.getElementById("btn-bloquear-perfil").addEventListener("click", () => bloquear(pessoaAtual()));
document.getElementById("btn-atualizar-matches").addEventListener("click", async () => {
  await carregarMatches();
  falar(els.resumoMatches.textContent);
});
document.getElementById("btn-ouvir-conversa").addEventListener("click", async () => {
  await carregarMensagens();
  if (!state.conversaCom) {
    falar("Nenhuma conversa aberta.");
    return;
  }
  const texto = state.mensagens.length
    ? state.mensagens.map((item) => `${item.fromId === state.user.id ? "Você" : state.conversaCom.name}: ${item.text}`).join(". ")
    : "Ainda não há mensagens.";
  falar(texto);
});
document.getElementById("btn-reportar-conversa").addEventListener("click", () => reportar(state.conversaCom));
document.getElementById("btn-bloquear-conversa").addEventListener("click", () => bloquear(state.conversaCom));
els.btnVoz.addEventListener("click", () => {
  if (!state.recognition) {
    falar("Este navegador não oferece comando de voz. Use o teclado ou os botões.");
    return;
  }
  if (state.listening) {
    state.listening = false;
    state.recognition.stop();
    els.btnVoz.setAttribute("aria-pressed", "false");
    els.btnVoz.textContent = "Ativar comando de voz";
    falar("Comando de voz desligado.");
    return;
  }
  try {
    state.recognition.start();
    state.listening = true;
    els.btnVoz.setAttribute("aria-pressed", "true");
    els.btnVoz.textContent = "Desligar comando de voz";
    falar("Comando de voz ligado. Diga curtir, passar, ouvir, matches, reportar, bloquear ou ajuda.");
  } catch (error) {
    falar("Não foi possível ligar o microfone. Use o teclado ou os botões.");
  }
});

els.comando.addEventListener("keydown", (evento) => {
  if (evento.key === "Enter") {
    evento.preventDefault();
    executarComando(els.comando.value);
    els.comando.value = "";
  }
});

document.addEventListener("keydown", (evento) => {
  const tag = (evento.target && evento.target.tagName) || "";
  const digitando = tag === "INPUT" || tag === "TEXTAREA";
  if (digitando) return;
  if (!state.user || els.descobrir.hidden) return;
  if (evento.key === "l" || evento.key === "L" || evento.key === "ArrowRight") {
    evento.preventDefault();
    agir("like");
  } else if (evento.key === "d" || evento.key === "D" || evento.key === "ArrowLeft") {
    evento.preventDefault();
    agir("pass");
  } else if (evento.key === " " || evento.code === "Space") {
    evento.preventDefault();
    ouvirPerfil();
  } else if (evento.key === "m" || evento.key === "M") {
    evento.preventDefault();
    document.getElementById("link-matches").click();
    carregarMatches().then(() => falar(els.resumoMatches.textContent));
  } else if (evento.key === "h" || evento.key === "H") {
    evento.preventDefault();
    ajuda();
  }
});

async function garantirSomNoPrimeiroToque() {
  if (state.somAtivo) return;
  try {
    await desbloquearAudio();
  } catch (error) {}
}

document.addEventListener("pointerdown", garantirSomNoPrimeiroToque, { once: true });
document.addEventListener("keydown", garantirSomNoPrimeiroToque, { once: true });

prepararVozFalada();
prepararVoz();
falar("Encontro Acessível carregado. Toque no botão Ativar som para ouvir em português. Depois preencha o formulário.");
