# Publicar Fênix Gestão de Frota no GitHub Pages

Este projeto é **separado** do site institucional e continua em repositório **privado**.
Não altere o repositório do site `RonierBastos.github.io`.

## Antes de publicar

- Para GitHub Pages **a partir de um repositório privado** a conta normalmente precisa
  de GitHub Pro/Team/Enterprise. O plano GitHub Free só permite Pages de repositórios públicos.
- **Repositório privado não significa página privada.** O endereço publicado geralmente pode
  ser aberto por qualquer pessoa; o sistema exige login do Supabase para proteger os dados.
- As políticas RLS do Supabase precisam permanecer ativadas.
- Não coloque credenciais secretas, `.env.local`, bancos de dados ou fotos de comprovantes no GitHub.

## Preparação (uma única vez)

1. No Supabase, abra o projeto `fenix-gestao-frota` e encontre a chave **publishable/anon**.
   Nunca use `service_role`, `sb_secret_...` ou a senha do banco.
2. Neste repositório, em **Settings → Secrets and variables → Actions → Secrets**,
   crie um secret de repositório chamado exatamente `VITE_SUPABASE_ANON_KEY`
   e cole a chave publishable/anon. Não envie a chave pelo chat.
3. Em **Settings → Pages**, escolha **GitHub Actions** como origem de publicação
   (Source). Se Pages não estiver disponível com o repositório privado,
   NÃO torne o repositório público: use outra hospedagem de projeto privado.
4. Em **Settings → Secrets and variables → Actions → Variables**, crie a variável
   `FENIX_PAGES_ENABLED` com valor `true`. Até esse passo, o workflow está bloqueado.
5. Em **Actions**, selecione `Fenix - Publicar no GitHub Pages` e execute **Run workflow**.
   Observe a execução e confira que todos os passos passaram.
6. Confirme o endereço em **Settings → Pages**. O endereço esperado é
   `https://ronierbastos.github.io/fenix-gestao-frota-app/`.
7. No Supabase, em **Authentication → URL Configuration**, adicione aos
   **Redirect URLs** o endereço de produção acima para que a recuperação de senha
   possa retornar ao aplicativo online. Confira o Site URL e teste uma recuperação.

## Atualizações futuras

Com a variável ativa, novas alterações na branch `main` deste repositório
disparam automaticamente o build e a publicação. A Fênix local no Windows não
é substituída. O site institucional também não é afetado.

## O que o pipeline faz

- Usa Node.js 22 para instalar as dependências e compilar `npm run build`.
- Ajusta automaticamente o `base` do Vite para `/fenix-gestao-frota-app/`.
- Exige uma chave pública/anon antes de compilar. Não publica modo demonstração
  por falta de credenciais.
- Publica **somente** a pasta `dist`, sem dados financeiros, `.env.local` ou arquivos locais.

## Segurança após a publicação

Confira login, telas bloqueadas sem autenticação e RLS das tabelas; não use
um link privado como substituto das permissões do Supabase.
