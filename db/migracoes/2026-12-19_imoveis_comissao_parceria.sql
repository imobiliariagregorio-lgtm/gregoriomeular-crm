-- Já aplicada no Supabase em 19/12/2026. Comissão para corretor parceiro nos grupos (4 ou 6); vazio = não envia.
alter table public.imoveis add column if not exists comissao_parceria smallint;
alter table public.imoveis add constraint imoveis_comissao_parceria_chk check (comissao_parceria is null or comissao_parceria in (4,6));
