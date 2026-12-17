-- Tela "Grupos e postagens" do CRM (só visualização). Libera LEITURA (select) das duas tabelas do bot de grupos
-- apenas para usuários ativos com cargo admin ou gerente. Corretores continuam sem acesso (RLS ligada, sem outra policy).
-- Não permite INSERT/UPDATE/DELETE pelo app; o bot (service_role) segue gravando normalmente.
-- Rollback: drop policy grupos_regras_leitura_gestao on public.grupos_regras;
--           drop policy grupos_fila_leitura_gestao on public.grupos_postagens_fila;
create policy grupos_regras_leitura_gestao on public.grupos_regras
  for select to authenticated
  using (exists (select 1 from public.usuarios u where u.auth_user_id = auth.uid() and u.ativo = true and u.cargo in ('admin','gerente')));
create policy grupos_fila_leitura_gestao on public.grupos_postagens_fila
  for select to authenticated
  using (exists (select 1 from public.usuarios u where u.auth_user_id = auth.uid() and u.ativo = true and u.cargo in ('admin','gerente')));
