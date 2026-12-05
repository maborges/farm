# Deploy local experimental do Farm

O comando `scripts/deploy_hostinger_preview.py` coordena o fluxo já existente. Ele não altera `scripts/deploy_hostinger`, o workflow de publicação nem o Compose. Executa somente o commit `HEAD` que já esteja em `origin/main`.

## Pré-requisitos

- Python 3 na máquina local; `ssh` e acesso à VPS.
- Na VPS, a CLI `deploy_hostinger` instalada e funcional, com login no GHCR.
- Para `--publish`, GitHub CLI `gh` autenticada com acesso ao workflow e `base_sha` da última publicação. O workflow pode solicitar aprovação do ambiente `ghcr-publish`.
- Informe o host com `--host` ou `DEEPFARMS_DEPLOY_HOST`. Opcionalmente use `--user`, `--port`, `--key` ou as variáveis `DEEPFARMS_DEPLOY_USER`, `DEEPFARMS_DEPLOY_PORT`, `DEEPFARMS_DEPLOY_SSH_KEY`.

## Teste sem alterações

```bash
python3 scripts/deploy_hostinger_preview.py --host IP_DA_VPS --dry-run backend web
```

O dry run é local: mostra o plano e valida argumentos; não se conecta ao GitHub ou à VPS.

## Deploy de imagens já publicadas

```bash
python3 scripts/deploy_hostinger_preview.py --host IP_DA_VPS backend web
```

## Publicação e deploy

```bash
python3 scripts/deploy_hostinger_preview.py --host IP_DA_VPS --publish --base-sha SHA_DA_ULTIMA_PUBLICACAO backend web
```

Omita os componentes para a detecção usada pela CLI da VPS. Use `--migrate` somente se a release incluir migration Alembic revisada. O comando aguarda o workflow, executa a CLI remota e testa os endpoints HTTP locais dos componentes selecionados. Falhas retornam código diferente de zero; a recuperação segue o runbook de produção. A publicação e o deploy alteram produção; comece pelo dry run.
