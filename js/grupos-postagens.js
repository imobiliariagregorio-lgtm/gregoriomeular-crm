// =====================================================================
// GRUPOS E POSTAGENS — tela só de VISUALIZAÇÃO (gestão: admin/gerente)
// Mostra os grupos de parceiros lidos pelo bot do WhatsApp (tabela grupos_regras) e a fila de postagens
// (tabela grupos_postagens_fila). Não altera nada: aprovar rascunhos e ativar grupos continua pelo WhatsApp de gestão
// (comandos: grupos, rascunhos, OK n, relatório). A leitura é liberada só a admin/gerente por RLS
// (db/migracoes/2026-12-17_grupos_postagens_leitura_gestao.sql).
// =====================================================================
let gruposPostAba = 'grupos';
let gruposPostDados = { grupos: [], fila: [], codigos: {} };

function gpInicioHojeSP() {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return new Date(`${d}T00:00:00-03:00`);
}
const gpNome = (n) => escapeHtml(String(n || '').replace(/\s+/g, ' ').trim());
const gpHora = (t) => (t ? String(t).slice(0, 5) : '—');
const gpMoeda = (n) => 'R$ ' + Math.round(Number(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function gpRegraResumo(g) {
  const p = [];
  p.push(g.cidades_aceitas && g.cidades_aceitas.length ? 'Região: ' + g.cidades_aceitas.join(', ') : 'Sem limite de região');
  if (g.tipos_aceitos && g.tipos_aceitos.length) p.push('Tipos: ' + g.tipos_aceitos.join('/'));
  if (g.valor_min) p.push('a partir de ' + gpMoeda(g.valor_min));
  if (g.valor_max) p.push('até ' + gpMoeda(g.valor_max));
  if (g.so_abaixo_mercado) p.push('só abaixo do mercado');
  p.push(`${gpHora(g.hora_inicio)}–${gpHora(g.hora_fim)}`);
  if (g.proibicoes) p.push('Cuidado: ' + String(g.proibicoes).slice(0, 140));
  return p.join(' · ');
}

async function loadGruposPosts() {
  const corpo = $('#gruposPostCorpo');
  if (!podeVerFinanceiro) { corpo.innerHTML = '<p class="table-empty">Acesso restrito a gerente e administrador.</p>'; return; }
  corpo.innerHTML = '<p class="table-empty">Carregando...</p>';
  const [g, f] = await Promise.all([
    supabase.from('grupos_regras').select('ordem,grupo_id,nome,ativo,bloqueado,motivo_bloqueio,aceita_link,cidades_aceitas,tipos_aceitos,valor_min,valor_max,so_abaixo_mercado,hora_inicio,hora_fim,limite_dia,proibicoes').order('ordem'),
    supabase.from('grupos_postagens_fila').select('id,ordem,imovel_id,grupo_id,grupo_nome,status,enviado_em,simulado_em,erro,criado_em').order('criado_em', { ascending: false }).limit(1500),
  ]);
  if (g.error || f.error) { corpo.innerHTML = '<p class="table-empty">Erro ao carregar. Seu usuário precisa ser gerente ou administrador.</p>'; console.error(g.error || f.error); return; }
  gruposPostDados.grupos = g.data || [];
  gruposPostDados.fila = f.data || [];
  const ids = [...new Set(gruposPostDados.fila.map((x) => x.imovel_id).filter(Boolean))];
  gruposPostDados.codigos = {};
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from('imoveis').select('id,codigo').in('id', ids.slice(i, i + 100));
    (data || []).forEach((im) => { gruposPostDados.codigos[im.id] = im.codigo; });
  }
  renderGruposPosts();
}

function gpCartao(valor, rotulo, classe = '') { return `<div class="stat-card ${classe}"><div class="stat-value">${valor}</div><div class="stat-label">${rotulo}</div></div>`; }

function renderGruposPosts() {
  const hoje = gpInicioHojeSP();
  const fila = gruposPostDados.fila;
  const porGrupo = fila.filter((x) => x.grupo_id !== 'RASCUNHO-TESTE');
  const enviadosHoje = porGrupo.filter((x) => x.enviado_em && new Date(x.enviado_em) >= hoje);
  const rascunhos = fila.filter((x) => x.grupo_id === 'RASCUNHO-TESTE' && x.status === 'sugerido');
  const naFila = porGrupo.filter((x) => x.status === 'aprovado' && !x.enviado_em);
  const falhas = porGrupo.filter((x) => x.status === 'erro');
  const ativos = gruposPostDados.grupos.filter((g) => g.ativo && !g.bloqueado).length;
  const bloqueados = gruposPostDados.grupos.filter((g) => g.bloqueado).length;
  $('#gruposPostCartoes').innerHTML =
    gpCartao(ativos, 'Grupos ativos') + gpCartao(bloqueados, 'Grupos bloqueados') +
    gpCartao(enviadosHoje.length, 'Enviadas hoje', 'stat-success') + gpCartao(naFila.length, 'Na fila (aprovadas)') +
    gpCartao(rascunhos.length, 'Rascunhos aguardando', rascunhos.length ? 'stat-warning' : '') + gpCartao(falhas.length, 'Falhas', falhas.length ? 'stat-danger' : '');
  $('#abaGruposPostGrupos').classList.toggle('btn-ghost-ativo', gruposPostAba === 'grupos');
  $('#abaGruposPostPosts').classList.toggle('btn-ghost-ativo', gruposPostAba === 'posts');
  $('#gruposPostFiltroWrap').hidden = gruposPostAba !== 'posts';
  const corpo = $('#gruposPostCorpo');
  if (gruposPostAba === 'grupos') {
    const hojeCont = {};
    enviadosHoje.forEach((x) => { hojeCont[x.grupo_id] = (hojeCont[x.grupo_id] || 0) + 1; });
    const filaCont = {};
    naFila.forEach((x) => { filaCont[x.grupo_id] = (filaCont[x.grupo_id] || 0) + 1; });
    const rows = gruposPostDados.grupos.map((g) => {
      const estado = g.bloqueado ? `<span class="badge-mini badge-feed-bloqueia">Bloqueado</span>` : g.ativo ? `<span class="badge-mini badge-feed-ok">Ativo</span>` : `<span class="badge-mini">Inativo</span>`;
      const link = g.aceita_link === false ? 'Não' : 'Sim';
      return `<tr><td>${g.ordem}</td><td>${gpNome(g.nome)}</td><td>${estado}${g.bloqueado && g.motivo_bloqueio ? `<div class="stat-label">${escapeHtml(g.motivo_bloqueio)}</div>` : ''}</td>
        <td>${escapeHtml(gpRegraResumo(g))}</td><td>${link}</td><td>${hojeCont[g.grupo_id] || 0} / ${g.limite_dia || 3}</td><td>${filaCont[g.grupo_id] || 0}</td></tr>`;
    }).join('');
    corpo.innerHTML = `<div class="table-wrap"><table><thead><tr><th>#</th><th>Grupo</th><th>Situação</th><th>Regra lida pelo bot</th><th>Link</th><th>Enviadas hoje</th><th>Na fila</th></tr></thead><tbody>${rows || emptyRow(7, 'Nenhum grupo lido ainda.')}</tbody></table></div>`;
  } else {
    const filtro = $('#gruposPostFiltro').value;
    let lista;
    if (filtro === 'rascunhos') lista = rascunhos;
    else if (filtro === 'fila') lista = naFila;
    else if (filtro === 'enviadas') lista = porGrupo.filter((x) => x.enviado_em);
    else if (filtro === 'falhas') lista = falhas;
    else lista = fila.filter((x) => !(x.grupo_id === 'RASCUNHO-TESTE' && x.status === 'aprovado'));
    const rot = { sugerido: 'Rascunho', aprovado: 'Aprovada', enviado: 'Enviada', erro: 'Falha', recusado: 'Recusada' };
    const rows = lista.slice(0, 300).map((x) => {
      const quando = x.enviado_em ? 'Enviada ' + dateTime(x.enviado_em) : dateTime(x.criado_em);
      const grupo = x.grupo_id === 'RASCUNHO-TESTE' ? 'Rascunho (ainda sem grupo)' : gpNome(x.grupo_nome);
      return `<tr><td>${escapeHtml(gruposPostDados.codigos[x.imovel_id] || '—')}</td><td>${grupo}</td><td>${rot[x.status] || escapeHtml(x.status)}</td><td>${quando}</td><td>${x.erro ? escapeHtml(x.erro) : ''}</td></tr>`;
    }).join('');
    corpo.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Imóvel</th><th>Grupo</th><th>Situação</th><th>Quando</th><th>Observação</th></tr></thead><tbody>${rows || emptyRow(5, 'Nada nesta lista.')}</tbody></table></div>${lista.length > 300 ? `<p class="stat-label">Mostrando 300 de ${lista.length}.</p>` : ''}`;
  }
}

$('#abaGruposPostGrupos')?.addEventListener('click', () => { gruposPostAba = 'grupos'; renderGruposPosts(); });
$('#abaGruposPostPosts')?.addEventListener('click', () => { gruposPostAba = 'posts'; renderGruposPosts(); });
$('#gruposPostFiltro')?.addEventListener('change', renderGruposPosts);
$('#gruposPostAtualizar')?.addEventListener('click', loadGruposPosts);
