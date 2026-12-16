// =====================================================================
// CONVERSAS WHATSAPP — painel de atendimento + resposta pelo CRM
// Lê a tabela "interacoes" (canal whatsapp). Cada corretor vê só as dos seus leads; a gestão (admin/gerente) vê
// todas e pode filtrar por corretor (regra do banco, RLS: policy conversas_whatsapp_so_do_corretor). Enviar, assumir e devolver à IA passam pela função crm-whatsapp,
// que confere de novo se o usuário enxerga o lead.
// =====================================================================
let conversasDados = [];   // [{lead, msgs:[...]}] mais recentes primeiro
let conversaAtivaId = null;
let conversasUsuariosCarregados = false;
let conversasCartaoAtivo = ''; // '', 'total', 'aguardando', 'espera', 'hoje', 'sem' — cartão clicado no topo

function conversaAguardando(c) { return c.msgs[c.msgs.length - 1].direcao === 'recebida'; }
function conversaFalouHoje(c) {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  return c.msgs.some((m) => m.direcao === 'recebida' && new Date(m.criado_em) >= hoje);
}
function passaCartao(c) {
  switch (conversasCartaoAtivo) {
    case 'aguardando': case 'espera': return conversaAguardando(c);
    case 'hoje': return conversaFalouHoje(c);
    case 'sem': return !c.lead.corretor_id;
    default: return true;
  }
}

function conversasFiltradas() {
  const sel = $('#conversasCorretor');
  const f = sel && !sel.hidden ? sel.value : '';
  if (!f) return conversasDados;
  if (f === 'sem') return conversasDados.filter((c) => !c.lead.corretor_id);
  return conversasDados.filter((c) => c.lead.corretor_id === f);
}

async function prepararSeletorCorretor() {
  const sel = $('#conversasCorretor');
  if (!sel) return;
  const gestao = !!podeVerFinanceiro; // admin ou gerente
  sel.hidden = !gestao;
  if (!gestao || conversasUsuariosCarregados) return;
  const { data } = await supabase.from('usuarios').select('id, nome, nome_exibicao').eq('ativo', true).order('nome');
  sel.innerHTML = '<option value="">Todos os corretores</option>'
    + (data || []).map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.nome_exibicao || u.nome)}</option>`).join('')
    + '<option value="sem">Sem corretor</option>';
  conversasUsuariosCarregados = true;
}

function minutosDesde(iso) { return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); }
function textoTempo(min) {
  if (min < 60) return `${min} min`;
  if (min < 1440) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / 1440)} d`;
}

async function loadConversas() {
  const lista = $('#conversasLista');
  lista.innerHTML = '<p class="table-empty">Carregando...</p>';
  await prepararSeletorCorretor();
  // Busca em páginas de 1000 (o limite do Supabase) até acabar, para nenhuma conversa ficar de fora.
  const msgs = [];
  for (let de = 0; de < 30000; de += 1000) {
    const { data, error } = await supabase
      .from('interacoes')
      .select('id, lead_id, direcao, mensagem, automatica, criado_em')
      .eq('canal', 'whatsapp')
      .not('lead_id', 'is', null)
      .order('criado_em', { ascending: false })
      .order('id', { ascending: false })
      .range(de, de + 999);
    if (error) { lista.innerHTML = '<p class="table-empty">Erro ao carregar conversas.</p>'; return; }
    msgs.push(...data);
    if (data.length < 1000) break;
  }

  const porLead = new Map();
  (msgs || []).forEach((m) => {
    if (!m.lead_id) return;
    if (!porLead.has(m.lead_id)) porLead.set(m.lead_id, []);
    porLead.get(m.lead_id).push(m);
  });
  const ids = [...porLead.keys()];
  const leads = {};
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from('leads').select('id, nome, telefone, status, anuncio, corretor_id').in('id', ids.slice(i, i + 100));
    (data || []).forEach((l) => { leads[l.id] = l; });
  }
  conversasDados = ids.map((id) => ({
    lead: leads[id] || { id, nome: 'Lead', telefone: '' },
    msgs: porLead.get(id).slice().reverse(), // mais antigas primeiro
  })).sort((a, b) => new Date(b.msgs[b.msgs.length - 1].criado_em) - new Date(a.msgs[a.msgs.length - 1].criado_em));
  renderConversasPainel();
  renderConversasLista();
  if (conversaAtivaId) abrirConversa(conversaAtivaId);
}

async function renderConversasPainel() {
  const dados = conversasFiltradas();
  const aguardando = dados.filter((c) => c.msgs[c.msgs.length - 1].direcao === 'recebida');
  const maisAntiga = aguardando.length ? Math.max(...aguardando.map((c) => minutosDesde(c.msgs[c.msgs.length - 1].criado_em))) : 0;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const hojeN = dados.filter((c) => c.msgs.some((m) => m.direcao === 'recebida' && new Date(m.criado_em) >= hoje)).length;
  const semCorretor = dados.filter((c) => !c.lead.corretor_id).length;
  const cartao = (chave, n, titulo, ajuda) => `<div class="cartao cartao-clicavel${conversasCartaoAtivo === chave ? ' ativo' : ''}" data-cartao="${chave}" role="button" tabindex="0" title="Clique para ver a lista"><strong>${n}</strong><b>${titulo}</b><span>${ajuda}</span></div>`;
  $('#conversasPainel').innerHTML =
    cartao('total', dados.length, 'Total de conversas', 'Clientes com conversa de WhatsApp (no filtro escolhido).')
    + cartao('aguardando', aguardando.length, 'Aguardando resposta', 'A última mensagem foi do cliente e ainda ninguém respondeu.')
    + cartao('espera', aguardando.length ? textoTempo(maisAntiga) : '—', 'Espera mais longa', 'Há quanto tempo o cliente que mais espera está sem resposta.')
    + cartao('hoje', hojeN, 'Falaram hoje', 'Clientes que mandaram mensagem desde a meia-noite.')
    + cartao('sem', semCorretor, 'Sem corretor', 'Conversas de leads que ainda não têm corretor responsável.');
}

function nomeCartao() {
  const n = { aguardando: 'aguardando resposta', espera: 'quem espera há mais tempo primeiro', hoje: 'falaram hoje', sem: 'sem corretor' }[conversasCartaoAtivo];
  return n ? ` — ${n} (clique no cartão de novo para limpar)` : '';
}

function alternarCartao(chave) {
  conversasCartaoAtivo = (conversasCartaoAtivo === chave || chave === 'total') ? '' : chave;
  renderConversasPainel();
  renderConversasLista();
  $('#conversasLista')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function renderConversasLista() {
  const lista = $('#conversasLista');
  const termo = ($('#conversasBusca').value || '').toLowerCase().trim();
  const so = $('#conversasFiltro').value;
  const itens = conversasFiltradas().filter((c) => {
    if (so === 'aguardando' && !conversaAguardando(c)) return false;
    if (!passaCartao(c)) return false;
    return !termo || `${c.lead.nome || ''} ${c.lead.telefone || ''}`.toLowerCase().includes(termo);
  });
  if (conversasCartaoAtivo === 'espera') itens.sort((a, b) => new Date(a.msgs[a.msgs.length - 1].criado_em) - new Date(b.msgs[b.msgs.length - 1].criado_em)); // quem espera há mais tempo primeiro
  const cont = $('#conversasContagem');
  if (cont) cont.textContent = `${itens.length} ${itens.length === 1 ? 'conversa' : 'conversas'} na lista${nomeCartao()}`;
  if (!itens.length) { lista.innerHTML = '<p class="table-empty">Nenhuma conversa encontrada.</p>'; return; }
  lista.innerHTML = itens.map((c) => {
    const ult = c.msgs[c.msgs.length - 1];
    const aguardandoResp = ult.direcao === 'recebida';
    return `<div class="conversa-item${c.lead.id === conversaAtivaId ? ' ativa' : ''}" data-conversa="${escapeHtml(c.lead.id)}">
      <strong>${escapeHtml(c.lead.nome || 'Sem nome')}${aguardandoResp ? `<span class="conversa-tag">aguardando há ${textoTempo(minutosDesde(ult.criado_em))}</span>` : ''}</strong>
      <small>${escapeHtml(c.lead.telefone || '')} · ${dateTime(ult.criado_em)}</small>
      <small>${escapeHtml((ult.mensagem || '').slice(0, 80))}</small>
    </div>`;
  }).join('');
}

function abrirConversa(leadId) {
  const c = conversasDados.find((x) => x.lead.id === leadId);
  if (!c) return;
  conversaAtivaId = leadId;
  renderConversasLista();
  const l = c.lead;
  const rascunho = $('#conversaTexto')?.value || '';
  $('#conversasChat').innerHTML = `
    <div class="conversa-topo">
      <strong>${escapeHtml(l.nome || 'Sem nome')}</strong> · ${escapeHtml(l.telefone || '')}
      ${l.status ? `<span class="conversa-tag">${escapeHtml(l.status)}</span>` : ''}
      ${l.anuncio ? `<span class="conversa-tag">anúncio ${escapeHtml(l.anuncio)}</span>` : ''}
      <div style="margin-top:6px;"><button class="btn" data-action="lead-view" data-id="${escapeHtml(l.id)}">Abrir ficha do lead</button></div>
    </div>
    ${c.msgs.map((m) => `<div class="bolha ${m.direcao === 'enviada' ? 'enviada' : 'recebida'}${m.automatica ? ' auto' : ''}">${escapeHtml(m.mensagem)}<small>${m.direcao === 'enviada' ? (m.automatica ? 'assistente (IA)' : 'equipe') : 'cliente'} · ${dateTime(m.criado_em)}</small></div>`).join('')}
    <div class="conversa-resposta">
      <textarea id="conversaTexto" maxlength="1000" placeholder="Escreva a resposta ao cliente (sai pelo WhatsApp da imobiliária)...">${escapeHtml(rascunho)}</textarea>
      <div class="acoes">
        <button class="btn btn-primary" data-conv-acao="enviar">Enviar pelo WhatsApp</button>
        <button class="btn" data-conv-acao="assumir" title="Pausa a IA nesta conversa">Assumir (pausar IA)</button>
        <button class="btn" data-conv-acao="devolver_ia" title="A IA volta a responder este cliente">Devolver à IA</button>
      </div>
      <small style="color:var(--gray-text);">Ao enviar, a IA pausa nesta conversa. Ela só volta a responder quando você clicar em Devolver à IA.</small>
    </div>`;
  const chat = $('#conversasChat');
  chat.scrollTop = chat.scrollHeight;
}

async function acaoConversa(acao) {
  if (!conversaAtivaId) return;
  const body = { acao, lead_id: conversaAtivaId };
  if (acao === 'enviar') {
    const texto = ($('#conversaTexto').value || '').trim();
    if (!texto) { toast('Escreva a mensagem antes de enviar.', true); return; }
    body.texto = texto;
  }
  const botoes = $$('[data-conv-acao]'); botoes.forEach((b) => { b.disabled = true; });
  try {
    const { data, error } = await supabase.functions.invoke('crm-whatsapp', { body });
    if (error || data?.erro) {
      let msg = data?.erro;
      if (!msg && error?.context?.json) { try { msg = (await error.context.json())?.erro; } catch (_) { /* sem corpo */ } }
      toast(msg || 'Não foi possível concluir. Tente de novo.', true);
      return;
    }
    toast(acao === 'enviar' ? 'Mensagem enviada pelo WhatsApp.' : acao === 'assumir' ? 'Você assumiu a conversa. A IA está pausada.' : 'A IA voltou a atender este cliente.');
    if (acao === 'enviar') { $('#conversaTexto').value = ''; await loadConversas(); }
  } finally {
    $$('[data-conv-acao]').forEach((b) => { b.disabled = false; });
  }
}

document.addEventListener('click', (e) => {
  const cart = e.target.closest('[data-cartao]');
  if (cart) alternarCartao(cart.dataset.cartao);
  const item = e.target.closest('[data-conversa]');
  if (item) abrirConversa(item.dataset.conversa);
  const acao = e.target.closest('[data-conv-acao]');
  if (acao) acaoConversa(acao.dataset.convAcao);
});
$('#conversasBusca')?.addEventListener('input', renderConversasLista);
$('#conversasFiltro')?.addEventListener('change', renderConversasLista);
document.addEventListener('keydown', (e) => {
  const cart = e.target.closest?.('[data-cartao]');
  if (cart && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); alternarCartao(cart.dataset.cartao); }
});
$('#conversasCorretor')?.addEventListener('change', () => { renderConversasPainel(); renderConversasLista(); });
$('#conversasAtualizar')?.addEventListener('click', loadConversas);
