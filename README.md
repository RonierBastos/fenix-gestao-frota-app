# Fênix Auto Socorro — Sistema de Gestão de Frota (V7)

Este repositório é separado do site institucional da empresa. **Crie-o como PRIVATE no GitHub.**
Não altere o repositório, o domínio nem a publicação do site institucional.

## Execução local
1. Instale o Node.js (versão compatível com o Vite do projeto).
2. `npm install`
3. Copie `.env.example` para `.env.local` e informe a URL e a chave **publicável/anon** do Supabase.
4. `npm run dev`

## Publicação separada (futura)
- Importe este repositório no Vercel como **outro projeto**.
- Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` nas variáveis de ambiente
  (somente URL e chave publicável/anon; **nunca** service_role, senha de banco ou sb_secret).
- Build: `npm run build`; Output: `dist`.
- Mantenha o domínio institucional existente sem alterações.
- Repositório privado **não torna a URL publicada privada**. Antes de liberar a aplicação,
  confirme autenticação no app, políticas RLS no Supabase e controles de acesso ao deploy.
- Não coloque arquivos `.env.local`, senhas, backups do banco, imagens de notas ou planilhas
  financeiras neste repositório.

## Sobre as médias
- SQZ0G45: intervalos acima de 15 km/L não entram na média ajustada.
- Os outros veículos não são afetados por esse critério.
- Dados do sistema anterior usam classificação de tanque presumido, e não confirmado.

## Segurança
- `.env*` está ignorado pelo Git, exceto `.env.example`.
- Nenhum dado do banco de produção é armazenado neste ZIP.
- O projeto deve permanecer **privado**, mas a segurança do sistema também depende
  do Supabase Auth, RLS e da proteção da URL hospedada.
