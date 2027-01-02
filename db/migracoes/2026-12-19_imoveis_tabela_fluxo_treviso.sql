-- Tabela oficial de fluxo por faixa de renda (Consultor de Produto). Aplicada em 19/12/2026 no TRV-001 (Treviso Fase 3).
-- Rollback: update public.imoveis set tabela_fluxo=null, valor_venda=288452, valor_avaliacao=null where codigo='TRV-001';
--           (coluna pode ficar; para remover: alter table public.imoveis drop column tabela_fluxo;)
alter table public.imoveis add column if not exists tabela_fluxo jsonb;
-- Conteúdo gravado em TRV-001: ver colunas valor_venda=288452.81, valor_avaliacao=300139.50 e tabela_fluxo (18 linhas, validade 2027-01-31).
