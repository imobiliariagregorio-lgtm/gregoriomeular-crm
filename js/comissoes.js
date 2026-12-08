// =====================================================================
// COMISSÕES — extrato do corretor (cada um vê só o seu; RLS no banco)
// Gestão (admin/gerente) vê todos e faz os lançamentos.
// =====================================================================
const COMISSAO_STATUS = { aguardando: '⏳ Aguardando condição', liberado: '🟠 Liberado p/ pagamento', pago: '✅ Pago', cancelado: '✖ Cancelado' };
// Teto do salário de contribuição do INSS (2026) — atualizar a cada ano.
const INSS_TETO = 8475.55;
let extratoCache = [];
// Imposto descontado no saldo de 70%: 6% sobre a parte total do corretor.
const IMPOSTO_SALDO = (honorario, parte, pct) => cent(parte * pct / 100);

const brlC = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const escC = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dataC = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '—';
const cent = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const linhaC = (rotulo, valor, forte) => `<div class="comissao-linha${forte ? ' forte' : ''}"><span>${rotulo}</span><span>${valor}</span></div>`;

async function loadComissoes() {
  const gestao = podeVerFinanceiro;
  $('#comissoesTitulo').textContent = gestao ? '💵 Comissões dos corretores' : '💵 Minhas comissões';
  $('#novoExtratoBtn').hidden = !gestao;
  if ($('#novaAngariacaoBtn')) $('#novaAngariacaoBtn').hidden = !gestao;
  $('#comissoesRegras').innerHTML = $('#regrasComissaoTexto')?.innerHTML || '';
  $('#comissoesRegras').className = 'regras-comissao';
  const wrap = $('#comissoesExtrato');
  wrap.innerHTML = '<p class="empty-state">Carregando...</p>';
  $('#comissoesResumo').innerHTML = '';
  $('#comissoesContratos').innerHTML = '';

  let consulta = supabase.from('comissao_extrato').select('*, usuarios(nome)').order('referencia').order('ordem');
  // Corretor: o banco já restringe; o filtro aqui só reforça.
  if (!gestao) consulta = consulta.eq('corretor_id', currentUsuario?.id);
  const [{ data, error }, contratos] = await Promise.all([
    consulta,
    gestao ? Promise.resolve({ data: [] }) : supabase.rpc('minhas_comissoes_contratos'),
  ]);
  if (error || contratos.error) { wrap.innerHTML = '<p class="empty-state">Erro ao carregar comissões.</p>'; console.error(error || contratos.error); return; }
  extratoCache = data || [];
  let pagamentoHtml = '';
  if (!gestao) {
    const { data: pg } = await supabase.from('corretor_pagamento').select('*').eq('usuario_id', currentUsuario?.id).maybeSingle();
    if (pg && (pg.pix_chave || pg.banco)) {
      const tipos = { cpf: 'CPF', cnpj: 'CNPJ', celular: 'Celular', email: 'E-mail', aleatoria: 'Chave aleatória' };
      pagamentoHtml = `<article class="panel comissao-card"><h3>Seus dados para pagamento</h3>
        ${linhaC('Chave Pix' + (pg.pix_tipo ? ` (${tipos[pg.pix_tipo] || pg.pix_tipo})` : ''), escC(pg.pix_chave || '—'))}
        ${linhaC('Titular', escC(pg.titular_nome || '—'))}
        ${linhaC('Banco', escC(pg.banco || '—'))}
        <p class="comissao-obs">Os pagamentos de comissão são feitos nesta conta. Para alterar, fale com a gerência.</p></article>`;
    }
  }

  const soma = (f, campo = 'valor_liquido') => extratoCache.filter(f).reduce((s, l) => s + Number(l[campo] || 0), 0);
  const ativos = (l) => l.status !== 'cancelado';
  $('#comissoesResumo').innerHTML = [
    ['A receber (líquido)', soma((l) => ['aguardando', 'liberado'].includes(l.status))],
    ['Já pago (líquido)', soma((l) => l.status === 'pago')],
    ['Total bruto', soma(ativos, 'valor_bruto')],
    ['Impostos e retenções', soma(ativos, 'imposto_valor') + soma(ativos, 'inss') + soma(ativos, 'irrf') + soma(ativos, 'iss')],
  ].map(([r, v]) => `<div class="about-card"><strong>${brlC(v)}</strong><span>${r}</span></div>`).join('');

  wrap.innerHTML = pagamentoHtml + (extratoCache.length ? extratoCache.map((l) => {
    if (l.papel) {
      const rotulo = l.papel === 'parceiro' ? 'Parceiro de angariação' : 'Angariador';
      const baseTxt = l.referencia && /locação/.test(l.referencia) ? '1º aluguel (base)' : 'Honorários (base)';
      return `<article class="panel comissao-card">
      <p class="comissao-ref">${escC(l.referencia)}${gestao ? ' · ' + escC(l.usuarios?.nome) : ''}</p>
      <h3>🏷️ ${rotulo}: ${escC(l.etapa)}</h3>
      <p class="comissao-status">${COMISSAO_STATUS[l.status] || escC(l.status)}${l.data_pagamento ? ' em ' + dataC(l.data_pagamento) : ''}</p>
      ${linhaC(baseTxt, brlC(l.honorario_base))}
      ${linhaC(`Sua participação na angariação (${Number(l.percentual_corretor).toLocaleString('pt-BR')}% de 10%)`, brlC(l.valor_bruto), true)}
      ${linhaC('(−) Imposto', 'não há desconto na angariação')}
      ${linhaC('Líquido a receber', brlC(l.valor_liquido), true)}
      ${l.observacao ? `<p class="comissao-obs">${escC(l.observacao)}</p>` : ''}
      ${gestao ? `<button class="btn btn-ghost btn-sm" type="button" data-extrato-editar="${l.id}">Editar</button>` : ''}
    </article>`;
    }
    const parte = cent(l.honorario_base * l.percentual_corretor / 100);
    const imposto = Number(l.imposto_valor || 0);
    return `<article class="panel comissao-card">
      <p class="comissao-ref">${escC(l.referencia)}${gestao ? ' · ' + escC(l.usuarios?.nome) : ''}</p>
      <h3>${escC(l.etapa)}</h3>
      <p class="comissao-status">${COMISSAO_STATUS[l.status] || escC(l.status)}${l.data_pagamento ? ' em ' + dataC(l.data_pagamento) : ''}</p>
      ${linhaC('Honorários (base)', brlC(l.honorario_base))}
      ${linhaC(`Sua parte (${Number(l.percentual_corretor).toLocaleString('pt-BR')}%)`, brlC(parte))}
      ${linhaC('Valor desta parcela (bruto)', brlC(l.valor_bruto), true)}
      ${imposto ? linhaC(`(−) Imposto ${Number(l.imposto_percentual).toLocaleString('pt-BR')}% (descontado só no saldo de 70%)`, brlC(imposto)) : linhaC('(−) Imposto', 'só no saldo de 70%')}
      ${Number(l.inss) ? linhaC('(−) INSS', brlC(l.inss)) : ''}
      ${Number(l.irrf) ? linhaC('(−) IRRF', brlC(l.irrf)) : ''}
      ${Number(l.iss) ? linhaC('(−) ISS', brlC(l.iss)) : ''}
      ${linhaC('Líquido a receber', brlC(l.valor_liquido), true)}
      ${l.observacao ? `<p class="comissao-obs">${escC(l.observacao)}</p>` : ''}
      ${gestao ? `<button class="btn btn-ghost btn-sm" type="button" data-extrato-editar="${l.id}">Editar</button> <button class="btn btn-ghost btn-sm" type="button" data-extrato-recibo="${l.id}">🧾 Recibo</button>` : ''}
    </article>`;
  }).join('') + '<p class="comissao-obs">Regra: sua parte sai dos honorários totais. 30% dela é adiantado na assinatura do compromisso de compra e venda gerado no CRM, sempre só sobre o que já entrou; os 70% são pagos na conclusão da venda. A imobiliária paga 6% de imposto sobre o honorário total e você arca só com a parte proporcional à sua porcentagem, descontada no saldo de 70%. Você não precisa emitir nota fiscal.</p>'
    : '<p class="empty-state">Nenhum lançamento de comissão ainda.</p>');

  const lista = contratos.data || [];
  if (lista.length) {
    $('#comissoesContratos').innerHTML = '<h2 class="comissao-sub">Seus negócios</h2>' + lista.map((c) => `<article class="panel comissao-card">
      <p class="comissao-ref">${c.tipo === 'venda' ? 'Venda' : 'Locação'} · ${escC(c.imovel)}</p>
      ${linhaC('Valor do negócio', brlC(c.valor_negocio))}
      ${c.base_liquida != null ? linhaC('Honorários (base)', brlC(c.base_liquida)) : ''}
      ${linhaC(`Sua comissão${c.percentual != null ? ` (${Number(c.percentual).toLocaleString('pt-BR')}%)` : ''}, antes das retenções`, brlC(c.comissao), true)}
      ${linhaC('Situação', c.status === 'pago' ? '✅ Paga em ' + dataC(c.data_recebimento) : '⏳ Pendente')}
    </article>`).join('');
  }
}

async function abrirExtratoForm(l = {}) {
  const { data: contratos, error } = await supabase.from('contratos')
    .select('id, tipo, valor, corretor_id, imoveis(codigo, titulo), usuarios(nome)')
    .not('corretor_id', 'is', null).order('criado_em', { ascending: false });
  if (error) { toast('Não foi possível carregar os negócios.', true); return; }
  const campo = (id, rotulo, valor, tipo = 'number', extra = 'step="0.01" min="0"') =>
    `<div class="form-row"><label>${rotulo}</label><input type="${tipo}" id="${id}" value="${escC(valor ?? '')}" ${tipo === 'number' ? extra : ''}></div>`;
  openModal(`<h2>${l.id ? 'Editar' : 'Novo'} lançamento de comissão</h2>
    <form id="extratoForm" class="modal-form">
      <div class="form-row full"><label>Negócio</label><select id="ex-contrato" required ${l.id ? 'disabled' : ''}><option value="">Selecione...</option>
        ${(contratos || []).map((c) => `<option value="${c.id}" ${c.id === l.contrato_id ? 'selected' : ''}>${escC(c.imoveis?.codigo || c.imoveis?.titulo || c.tipo)} · ${brlC(c.valor)} · ${escC(c.usuarios?.nome)}</option>`).join('')}</select></div>
      <div class="form-row full"><label>Etapa</label><input id="ex-etapa" required value="${escC(l.etapa)}" placeholder="Ex.: Adiantamento 30% sobre o sinal"></div>
      ${campo('ex-base', 'Honorários (base desta parcela, R$)', l.honorario_base)}
      ${campo('ex-pct', 'Parte do corretor (%)', l.percentual_corretor ?? 30)}
      ${campo('ex-libera', 'Liberar desta parte (%) — 30 adiantamento / 70 saldo', l.id ? '' : 30)}
      ${campo('ex-bruto', 'Bruto desta parcela (R$)', l.valor_bruto)}
      ${campo('ex-imposto', 'Imposto (%) — só no saldo de 70%', l.imposto_percentual ?? 6)}
      ${campo('ex-impval', 'Imposto descontado nesta parcela (R$)', l.imposto_valor ?? 0)}
      ${campo('ex-inss', 'INSS (R$), só se a lei exigir', l.inss ?? 0)}
      ${campo('ex-irrf', 'IRRF (R$)', l.irrf ?? 0)}
      ${campo('ex-iss', 'ISS (R$)', l.iss ?? 0)}
      <div class="form-row"><label>Situação</label><select id="ex-status">${Object.entries(COMISSAO_STATUS).map(([k, v]) => `<option value="${k}" ${k === (l.status || 'aguardando') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      ${campo('ex-data', 'Data do pagamento', l.data_pagamento, 'date')}
      <div class="form-row full"><label>Observação (o corretor vê)</label><textarea id="ex-obs" rows="3">${escC(l.observacao)}</textarea></div>
      <div class="modal-actions"><button type="submit" class="btn btn-primary">Salvar</button></div>
    </form>`);

  const n = (id) => Number($('#' + id).value) || 0;
  // Regra: parte do corretor sobre honorários brutos; 30% adiantado, 70% no saldo.
  // O imposto é descontado só no saldo (parcela de 70%), sobre a parte total do corretor.
  const recalcular = (e) => {
    const parte = cent(n('ex-base') * n('ex-pct') / 100);
    if (e.target.id !== 'ex-bruto' && e.target.id !== 'ex-impval' && n('ex-libera')) {
      $('#ex-bruto').value = cent(parte * n('ex-libera') / 100).toFixed(2);
    }
    if (e.target.id !== 'ex-impval') {
      $('#ex-impval').value = (n('ex-libera') >= 70 ? IMPOSTO_SALDO(n('ex-base'), parte, n('ex-imposto')) : 0).toFixed(2);
    }
  };
  ['ex-base', 'ex-imposto', 'ex-pct', 'ex-libera', 'ex-bruto', 'ex-impval'].forEach((id) => $('#' + id).addEventListener('input', recalcular));

  $('#extratoForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const c = (contratos || []).find((x) => x.id === $('#ex-contrato').value);
    const status = $('#ex-status').value;
    if (status === 'pago' && !$('#ex-data').value) { toast('Informe a data do pagamento.', true); return; }
    const reg = {
      etapa: $('#ex-etapa').value.trim(), honorario_base: n('ex-base'), imposto_percentual: n('ex-imposto'), percentual_corretor: n('ex-pct'),
      valor_bruto: n('ex-bruto'), imposto_valor: n('ex-impval'), inss: n('ex-inss'), irrf: n('ex-irrf'), iss: n('ex-iss'), status,
      data_pagamento: status === 'pago' ? $('#ex-data').value : null, observacao: $('#ex-obs').value.trim() || null,
    };
    if (!l.id) {
      Object.assign(reg, {
        contrato_id: c.id, corretor_id: c.corretor_id,
        referencia: `${c.imoveis?.codigo || c.imoveis?.titulo || c.tipo} · ${c.tipo === 'venda' ? 'venda' : 'locação'} ${brlC(c.valor)}`,
        ordem: extratoCache.filter((x) => x.contrato_id === c.id).length + 1,
      });
    }
    const q = supabase.from('comissao_extrato');
    const { error: erro } = l.id ? await q.update(reg).eq('id', l.id) : await q.insert(reg);
    if (erro) { toast('Não foi possível salvar o lançamento.', true); console.error(erro); return; }
    closeModal(); toast('Lançamento salvo.'); loadComissoes();
  });
}

// Resumo do negócio para o recibo: honorário total, comissão total e o que ainda falta.
function observacaoRecibo(l) {
  const rs = extratoCache.filter((x) => x.contrato_id === l.contrato_id && x.status !== 'cancelado');
  const honorTotal = Math.max(...rs.map((x) => Number(x.honorario_base || 0)));
  const brutoTotal = rs.reduce((s, x) => s + Number(x.valor_bruto || 0), 0);
  const impostoTotal = rs.reduce((s, x) => s + Number(x.imposto_valor || 0), 0);
  const liqTotal = rs.reduce((s, x) => s + Number(x.valor_liquido || 0), 0);
  const pagos = rs.filter((x) => x.id !== l.id && x.status === 'pago');
  const faltam = rs.filter((x) => x.id !== l.id && x.status !== 'pago');
  const pct = Number(l.percentual_corretor).toLocaleString('pt-BR');
  let t = `Honorário total do negócio: ${brlC(honorTotal)}. Comissão total do corretor: ${brlC(brutoTotal)} (${pct}%)`;
  t += impostoTotal ? `. Imposto retido: ${brlC(impostoTotal)} (${pct}% × ${Number(l.imposto_percentual || 6).toLocaleString('pt-BR')}% de ${brlC(honorTotal)}), descontado somente do saldo final de 70%. Total líquido ao corretor: ${brlC(liqTotal)}.` : '.';
  if (pagos.length) t += ` Já pago anteriormente: ${brlC(pagos.reduce((s, x) => s + Number(x.valor_liquido || 0), 0))}.`;
  t += ` Pago neste recibo: ${brlC(l.valor_liquido)}.`;
  t += faltam.length ? ` Ainda a receber: ${faltam.map((x) => `${brlC(x.valor_liquido)} (${(x.etapa || '').toLowerCase()}${Number(x.imposto_valor) ? ', já descontado o imposto' : ''})`).join('; ')}.` : ' Nada mais a receber neste negócio.';
  return t;
}

$('#novoExtratoBtn').addEventListener('click', () => abrirExtratoForm());
$('#comissoesExtrato').addEventListener('click', async (e) => {
  const id = e.target.dataset?.extratoEditar;
  if (id) abrirExtratoForm(extratoCache.find((l) => l.id === id));
  const rid = e.target.dataset?.extratoRecibo;
  if (rid) {
    const l = extratoCache.find((x) => x.id === rid);
    if (!l) return;
    const { data: pg } = await supabase.from('corretor_pagamento').select('*').eq('usuario_id', l.corretor_id).maybeSingle();
    const tiposPix = { cpf: 'CPF', cnpj: 'CNPJ', celular: 'celular', email: 'e-mail', aleatoria: 'aleatória' };
    const formaPg = pg?.pix_chave ? `PIX — chave ${tiposPix[pg.pix_tipo] || ''} ${pg.pix_chave}${pg.titular_nome ? ' (' + pg.titular_nome + (pg.banco ? ', Banco ' + pg.banco : '') + ')' : ''}`.replace(/\s+/g, ' ') : 'PIX';
    const v = (x) => Number(x || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    window.abrirReciboComissao?.({
      corretor_nome: l.usuarios?.nome || '', referencia_negocio: l.referencia, etapa_comissao: (l.etapa || '').toLowerCase(),
      honorario_base: v(l.honorario_base), percentual_corretor: String(Number(l.percentual_corretor)), valor_bruto: v(l.valor_bruto),
      imposto_valor: v(l.imposto_valor), retencoes_valor: v(Number(l.inss || 0) + Number(l.irrf || 0) + Number(l.iss || 0)),
      data_pagamento: l.data_pagamento || new Date().toISOString().slice(0, 10),
      observacao_recibo: observacaoRecibo(l), forma_pagamento: formaPg,
    });
  }
});

// Gestão: gera/atualiza a comissão de angariação (10%; 70/30 com parceiro) de um negócio fechado.
async function abrirAngariacaoForm() {
  const { data: contratos, error } = await supabase.from('contratos')
    .select('id, tipo, valor, comissao_valor_liquido, imoveis(codigo, titulo)').in('tipo', ['venda', 'locacao']).order('criado_em', { ascending: false });
  if (error) { toast('Não foi possível carregar os negócios.', true); return; }
  openModal(`<h2>Gerar comissão de angariação</h2>
    <form id="angariacaoForm" class="modal-form">
      <div class="form-row full"><label>Negócio</label><select id="an-contrato" required><option value="">Selecione...</option>
        ${(contratos || []).map((c) => `<option value="${c.id}" data-tipo="${c.tipo}" data-hon="${c.comissao_valor_liquido || ''}">${escC(c.imoveis?.codigo || c.imoveis?.titulo || c.tipo)} · ${c.tipo === 'venda' ? 'venda' : 'locação'} · ${brlC(c.valor)}</option>`).join('')}</select></div>
      <div class="form-row full" id="an-recebido-wrap" hidden><label>Honorário da venda já recebido (R$)</label><input type="number" id="an-recebido" step="0.01" min="0"></div>
      <p class="comissao-obs">Venda: 10% do honorário, proporcional ao que já entrou. Locação: 10% do 1º aluguel, só depois de pago. Com parceiro cadastrado no imóvel: 70% angariador / 30% parceiro. Rodar de novo só lança a diferença.</p>
      <div class="modal-actions"><button type="submit" class="btn btn-primary">Gerar</button></div>
    </form>`);
  $('#an-contrato').addEventListener('change', (e) => { $('#an-recebido-wrap').hidden = e.target.selectedOptions[0]?.dataset.tipo !== 'venda'; });
  $('#angariacaoForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const opt = $('#an-contrato').selectedOptions[0];
    const rec = opt.dataset.tipo === 'venda' ? (Number($('#an-recebido').value) || 0) : null;
    const { data, error: err } = await supabase.rpc('gerar_comissao_angariacao', { p_contrato_id: $('#an-contrato').value, p_honorario_recebido: rec });
    if (err) { toast(err.message || 'Não foi possível gerar.', true); console.error(err); return; }
    const novo = (data || []).reduce((t, r) => t + Number(r.valor_novo || 0), 0);
    closeModal(); toast(novo > 0 ? `Angariação lançada: ${brlC(novo)}.` : 'Nada novo a lançar (ainda não liberado ou já lançado).'); loadComissoes();
  });
}
$('#novaAngariacaoBtn')?.addEventListener('click', () => abrirAngariacaoForm());
