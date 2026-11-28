# Integração com o Firebase ReposiMais

O identificador do projeto é `reposimais`. A CLI autenticada confirmou a instância padrão ativa `reposimais-default-rtdb`, região `us-central1`, com URL `https://reposimais-default-rtdb.firebaseio.com`. O pacote Android permanece `com.example.reposimais`.

## Android Studio

Use a variante **remotoDebug** para o ambiente remoto. Ela usa a URL confirmada do banco e exige a propriedade Gradle `reposicheckApiRemota` com a origem HTTPS do serviço. O login fica bloqueado enquanto o serviço estiver sem configuração. Use **localDebug** para demonstração e testes no Emulator Suite. As verificações que fazem cadastro e tentam gravar dados pertencem ao código de teste da variante local.

## Serviço e interface web

O painel e a API usam a mesma origem. O serviço remoto exige `REPOSICHECK_AMBIENTE=remoto`, `REPOSICHECK_RTDB_URL`, `REPOSICHECK_ORIGEM` e `REPOSICHECK_WEB_API_KEY`. O domínio público deve usar HTTPS. Use uma identidade de execução com credenciais padrão do Google, autorizada para o RTDB de ReposiMais. Mantenha o acesso administrativo no servidor. O Dockerfile empacota as fontes e a marca necessárias.

O serviço valida a sessão no Firebase Auth, confirma o projeto e relê o perfil da mesma versão do banco que usa para gravar cada operação. A escrita condicional por ETag preserva o saldo e seu histórico em uma única operação. Um servidor que rode apenas arquivos estáticos não executa essas validações. Use o serviço em uma infraestrutura HTTPS autorizada. Para usar Firebase Hosting com encaminhamento para Cloud Functions ou Cloud Run, confirme o plano e obtenha autorização para a infraestrutura antes de publicar.

A consulta de faturamento em 27/11/2026 retornou `billingEnabled: false` para ReposiMais. A arquitetura escolhida usa Firebase Spark para Auth, RTDB e Hosting e o plano Free do Render para o serviço HTTPS. O painel estático hospedado no Firebase chama a origem exata do Render. A API aceita requisições de navegador apenas dos domínios do projeto Firebase ou da própria origem HTTPS. O armazenamento permanece no RTDB.

## Publicar sem cadastrar pagamento

1. No [Render Dashboard](https://dashboard.render.com/), entre com o GitHub e autorize a integração apenas para o repositório do ReposiCheck. Use **New → Web Service**, selecione a branch autorizada, escolha **Docker** e **Free**. O arquivo `render.yaml` também pode ser usado como Blueprint. Se o painel pedir cartão ou sugerir plano pago, interrompa a configuração.
2. Configure `REPOSICHECK_AMBIENTE=remoto`, `REPOSICHECK_RTDB_URL=https://reposimais-default-rtdb.firebaseio.com`, `REPOSICHECK_WEB_API_KEY` com a chave de cliente do projeto e `GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/firebase-service-account.json`. O Render fornece a origem pública em `RENDER_EXTERNAL_URL`. A chave de cliente Firebase não é uma credencial administrativa.
3. Crie uma conta de serviço exclusiva do ReposiCheck no Google Cloud, com acesso somente ao Realtime Database do projeto. Cadastre a credencial em **Environment → Secret Files** no Render, com o nome `firebase-service-account.json`. Descarte a cópia temporária depois de validar a configuração. Não cole a chave em mensagens, configurações do Android, código ou Git.
4. Após a publicação, abra a origem HTTPS do Render e verifique `/health`. Informe a origem efetiva para gerar os arquivos do Hosting com `node scripts/preparar-hosting.mjs <origem-https>`. Publique exclusivamente Hosting com `firebase deploy --only hosting --project reposimais --config .firebase/firebase.hosting.json`.
5. Configure `reposicheckApiRemota` no Gradle e execute `remotoDebug`. A conta do primeiro gerente usa sua senha atual do Firebase Auth. O gerente poderá aprovar cadastros de demonstração conforme setor e atividade.

O plano gratuito do Render pode suspender a instância em inatividade ou ao atingir a cota. A página aguarda o servidor antes de enviar credenciais. O Android informa a demora na primeira conexão. O reenvio de uma movimentação mantém a identificação original para evitar duplicidade. Não adicione um monitor de disponibilidade só para manter o serviço acordado. [Limites do Render Free](https://render.com/docs/free)

O simulador remoto fica desabilitado por padrão. Apenas uma base explicitamente preparada para demonstração pode ter `configuracoes/modoDemonstracao: true`. Mesmo nessa base, o servidor exige um gerente ativo para registrar vendas ou entradas simuladas. Com dados operacionais reais, mantenha a opção desligada.

O painel reflete alterações em consultas periódicas de cinco segundos. As consultas atuais carregam a operação no servidor e filtram por perfil e setor. Não há consultas ordenadas ou filtradas diretamente no RTDB que precisem de `.indexOn` neste desenho. Um catálogo maior exige avaliar leituras na raiz, tráfego, contenção e paginação antes de expandir o uso.

## Backup e entrada em operação

Em 27/11/2026, a CLI confirmou a instância de destino. Os dados e as regras anteriores foram exportados e validados por SHA-256 em diretório privado fora do Git. As regras restritivas publicadas foram relidas e comparadas com `database.rules.json`. A leitura anônima recebeu HTTP 401. O inventário encontrou oito contas no Authentication e 15 perfis legados distintos no RTDB, com duas correspondências por UID. As outras seis contas do Auth poderão receber perfis pendentes, e os 13 perfis legados sem conta correspondente estão no backup.

O provedor de e-mail e senha foi confirmado pela configuração administrativa do Firebase Authentication. A carga remota foi aplicada após a indicação do primeiro gerente. Ela preserva os oito UIDs que têm contas válidas, usa três produtos fictícios e não converte os saldos antigos.

1. Confirmar o projeto, a instância e a conta administrativa pelo login oficial do Firebase. Conferir o provedor **E-mail/senha** e as restrições da chave web.
2. Escolher um diretório privado fora do repositório e executar `scripts/backup-remoto.ps1` com a instância confirmada. O script exporta a raiz com prioridades e as regras vigentes, analisa os dois JSONs e relê o manifesto SHA-256.
3. Cruzar os perfis legados com o Firebase Authentication por UID, manter como pendentes os perfis sem cargo e confirmar o UID do gerente indicado. Preservar todas as contas do Auth. Preparar a carga nova com catálogo fictício e o simulador habilitado exclusivamente para demonstração.
4. Confirmar o funcionamento do servidor HTTPS e testar as regras candidatas em ambiente local. Publicar regras restritivas antes da troca de dados. Aplicar a carga em uma janela controlada, revalidando que o banco ainda corresponde ao backup. Verificar novamente o bloqueio de acesso anônimo.
5. Executar os fluxos com contas fictícias específicas no Android e no painel, incluindo uma venda seguida de conferência e a negação de escrita direta no banco. Em caso de falha, manter as regras restritivas e usar o backup verificado para restaurar o estado dos dados na janela autorizada.

O script `scripts/preparar-carga-remota.mjs` cruza contas e backup sem converter os saldos antigos. O script `scripts/aplicar-carga-remota.mjs` tem modo de prévia por padrão. Ele compara os hashes, as regras publicadas e o conteúdo atual do RTDB antes de permitir uma gravação com `--aplicar`. A gravação usa o ETag para recusar alterações concorrentes.
