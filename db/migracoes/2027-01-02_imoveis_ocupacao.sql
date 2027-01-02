-- Já aplicada no Supabase em 02/01/2027. Situação de ocupação do imóvel (interno, só equipe; o site público não lê esta tabela).
create table if not exists public.imoveis_ocupacao (
  imovel_id uuid primary key references public.imoveis(id) on delete cascade,
  ocupacao text not null default 'desconhecido' check (ocupacao in ('livre','locado','proprietario','desconhecido')),
  fim_contrato date,
  obs_visita text,
  origem text not null default 'manual' check (origem in ('manual','contrato')),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid()
);
alter table public.imoveis_ocupacao enable row level security;
revoke all on public.imoveis_ocupacao from anon;
create policy staff_le_ocupacao on public.imoveis_ocupacao for select to authenticated using (is_staff());
create policy staff_insere_ocupacao on public.imoveis_ocupacao for insert to authenticated with check (is_staff());
create policy staff_atualiza_ocupacao on public.imoveis_ocupacao for update to authenticated using (is_staff()) with check (is_staff());
create policy gerente_exclui_ocupacao on public.imoveis_ocupacao for delete to authenticated using (is_gerente());

-- Deriva "locado" automaticamente quando há contrato de locação ativo para o imóvel.
create or replace function public.sync_ocupacao_contrato() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_imovel uuid; v_fim date;
begin
  v_imovel := coalesce(new.imovel_id, old.imovel_id);
  if v_imovel is null then return coalesce(new, old); end if;
  select data_fim into v_fim from contratos
   where imovel_id = v_imovel and tipo = 'locacao' and status = 'ativo'
   order by data_inicio desc nulls last limit 1;
  if found then
    insert into imoveis_ocupacao(imovel_id, ocupacao, fim_contrato, origem, atualizado_por)
    values (v_imovel, 'locado', v_fim, 'contrato', null)
    on conflict (imovel_id) do update set ocupacao='locado', fim_contrato=excluded.fim_contrato, origem='contrato', atualizado_em=now();
  else
    update imoveis_ocupacao set ocupacao='livre', fim_contrato=null, atualizado_em=now()
     where imovel_id = v_imovel and origem = 'contrato';
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_sync_ocupacao_contrato after insert or update of status, data_fim, imovel_id or delete on public.contratos
  for each row execute function public.sync_ocupacao_contrato();

-- Carga inicial: imóveis com locação ativa.
insert into public.imoveis_ocupacao(imovel_id, ocupacao, fim_contrato, origem, atualizado_por)
select distinct on (c.imovel_id) c.imovel_id, 'locado', c.data_fim, 'contrato', null
from public.contratos c where c.tipo='locacao' and c.status='ativo' and c.imovel_id is not null
order by c.imovel_id, c.data_inicio desc nulls last
on conflict (imovel_id) do nothing;
