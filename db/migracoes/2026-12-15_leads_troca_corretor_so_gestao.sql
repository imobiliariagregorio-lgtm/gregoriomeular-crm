-- Regra do Gregório (15/12/2026): só Administração (admin) e Gerência (gerente)
-- podem alterar o corretor responsável (leads.corretor_id) de um lead.
-- (SECURITY INVOKER de propósito: em DEFINER o current_user vira o dono e nada bloqueia.)
-- Bloqueia apenas UPDATE feito direto pelo app (role 'authenticated').
-- NÃO bloqueia: INSERT (lead novo), service_role (bot WhatsApp / edge functions),
-- pg_cron / funções SECURITY DEFINER (roleta, reatribuir_leads_sem_interacao,
-- oferta ativa), pois nesses casos current_user não é 'authenticated'.
-- Rollback: drop trigger trg_leads_corretor_so_gestao on public.leads;
--           drop function public.leads_corretor_so_gestao();
create or replace function public.leads_corretor_so_gestao()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if new.corretor_id is distinct from old.corretor_id
     and current_user = 'authenticated'
     and auth.uid() is not null
     and not exists (select 1 from public.usuarios u
                     where u.auth_user_id = auth.uid() and u.ativo = true
                       and u.cargo in ('admin','gerente')) then
    raise exception 'Somente Administração e Gerência podem alterar o corretor responsável pelo lead.'
      using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_leads_corretor_so_gestao on public.leads;
create trigger trg_leads_corretor_so_gestao
  before update of corretor_id on public.leads
  for each row execute function public.leads_corretor_so_gestao();
