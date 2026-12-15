// =====================================================================
// CONVERSAS WHATSAPP — tela somente leitura
// Mostra as mensagens da tabela "interacoes" (canal whatsapp). Cada corretor vê só as dos
// seus leads; a gestão vê todas (regra já aplicada pelo banco, RLS).
// =====================================================================
let conversasDados = [];   // [{lead, msgs:[...]}] mais recentes primeiro
let conversaAtivaId = null;

async function loadConversas() {
  const lista = $('#conversasLista');
  lista.innerHTML = '<p class="table-empty">Carregando...</p>';
  const { data: msgs, error } = await supabase
    .from('interacoes')
    .select('id, lead_id, direcao, mensagem, automatica, criado_em')
    .eq('canal', 'whatsapp')
    .order('criado_em', { ascending: false })
    .limit(1500);
  if (error) { lista.innerHTML = '<p class="table-empty">Erro ao carregar conversas.</p>'; return; }

  const porLead = new Map();
  (msgs || []).forEach((m) => {
    if (!m.lead_id) return;
    if (!porLead.has(m.lead_id)) porLead.set(m.lead_id, []);
    porLead.get(m.lead_id).push(m);
  });
  const ids = [...porLead.keys()];
  const leads = {};
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from('leads').select('id, nome, telefone, status, anuncio').in('id', ids.slice(i, i + 100));
    (data || []).forEach((l) => { leads[l.id] = l; });
  }
  conversasDados = ids.map((id) => ({
    lead: leads[id] || { id, nome: 'Lead', telefone: '' },
    msgs: porLead.get(id).slice().reverse(), // mais antigas primeiro
  })).sort((a, b) => new Date(b.msgs[b.msgs.length - 1].criado_em) - new Date(a.msgs[a.msgs.length - 1].criado_em));
  renderConversasLista();
  if (conversaAtivaId) abrirConversa(conversaAtivaId);
}

function renderConversasLista() {
  const lista = $('#conversasLista');
  const termo = ($('#conversasBusca').value || '').toLowerCase().trim();
  const itens = conversasDados.filter((c) => !termo || `${c.lead.nome || ''} ${c.lead.telefone || ''}`.toLowerCase().includes(termo));
  if (!itens.length) { lista.innerHTML = '<p class="table-empty">Nenhuma conversa encontrada.</p>'; return; }
  lista.innerHTML = itens.map((c) => {
    const ult = c.msgs[c.msgs.length - 1];
    const aguardando = ult.direcao === 'recebida';
    return `<div class="conversa-item${c.lead.id === conversaAtivaId ? ' ativa' : ''}" data-conversa="${escapeHtml(c.lead.id)}">
      <strong>${escapeHtml(c.lead.nome || 'Sem nome')}${aguardando ? '<span class="conversa-tag">aguardando resposta</span>' : ''}</strong>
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
  $('#conversasChat').innerHTML = `
    <div class="conversa-topo">
      <strong>${escapeHtml(l.nome || 'Sem nome')}</strong> · ${escapeHtml(l.telefone || '')}
      ${l.status ? `<span class="conversa-tag">${escapeHtml(l.status)}</span>` : ''}
      ${l.anuncio ? `<span class="conversa-tag">anúncio ${escapeHtml(l.anuncio)}</span>` : ''}
      <div style="margin-top:6px;"><button class="btn" data-action="lead-view" data-id="${escapeHtml(l.id)}">Abrir ficha do lead</button></div>
    </div>
    ${c.msgs.map((m) => `<div class="bolha ${m.direcao === 'enviada' ? 'enviada' : 'recebida'}${m.automatica ? ' auto' : ''}">${escapeHtml(m.mensagem)}<small>${m.direcao === 'enviada' ? (m.automatica ? 'assistente (IA)' : 'equipe') : 'cliente'} · ${dateTime(m.criado_em)}</small></div>`).join('')}`;
  const chat = $('#conversasChat');
  chat.scrollTop = chat.scrollHeight;
}

document.addEventListener('click', (e) => {
  const item = e.target.closest('[data-conversa]');
  if (item) abrirConversa(item.dataset.conversa);
});
$('#conversasBusca')?.addEventListener('input', renderConversasLista);
$('#conversasAtualizar')?.addEventListener('click', loadConversas);
