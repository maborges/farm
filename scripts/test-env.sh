#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_DIR="${ROOT_DIR}/.runtime/test-env"
LOG_DIR="${RUNTIME_DIR}/logs"
PID_DIR="${RUNTIME_DIR}/pids"

usage() {
  cat <<'EOF'
Uso: pnpm test:env <comando> [opções]

Comandos:
  start [--worker] [--build] Inicia API, Web, Campo e Agro.
  stop                       Encerra somente os processos iniciados pelo script.
  status                     Mostra o estado dos serviços.
  restart <seleção>          Reinicia serviços selecionados ou todos.

Build e API:
  --build compila Web, Campo e Agro. A API Python não tem etapa de build:
  com --build, ela reinicia sem --reload; sem --build, roda com --reload.

Exemplos:
  pnpm test:env start --build
  pnpm test:env restart --web --build
  pnpm test:env restart --api --build
  pnpm test:env restart --api

Use "pnpm test:env <comando> --help" para ver as opções.
EOF
}

command_help() {
  case "$1" in
    start)
      cat <<'EOF'
Uso: pnpm test:env start [--worker] [--build]

Inicia API (8000), Web (3000), Campo (3002) e Agro (3004).
--worker inicia também o worker de automações (sem porta HTTP).
--build compila Web, Campo e Agro antes de iniciar e executa Next.js em modo start.
Para a API Python, --build não compila código: inicia o Uvicorn sem --reload.
Sem --build, a API roda com --reload e os frontends em modo dev.

Requer services/api/.venv, services/api/.env.local e dependências Node instaladas.
PostgreSQL e Redis devem estar configurados e disponíveis conforme .env.local.
EOF
      ;;
    stop)
      echo 'Uso: pnpm test:env stop'
      ;;
    status)
      echo 'Uso: pnpm test:env status'
      ;;
    restart)
      cat <<'EOF'
Uso: pnpm test:env restart <seleção>

Opções: --api --web --campo --agro --worker --all --build
--build compila apenas os frontends selecionados (Web, Campo e/ou Agro) e os
inicia em modo start. Para a API, apenas reinicia o Uvicorn sem --reload.
Exemplos:
  pnpm test:env restart --api --web
  pnpm test:env restart --web --build
  pnpm test:env restart --api --build
  pnpm test:env restart --api
  pnpm test:env restart --all
EOF
      ;;
    *) usage ;;
  esac
}

is_running() {
  local pid_file="$1" name="${1##*/}"
  name="${name%.pid}"
  [[ -f "$pid_file" ]] || return 1
  python3 "$ROOT_DIR/scripts/test-env-process.py" check "$name" "$ROOT_DIR" "$pid_file" >/dev/null 2>&1
}

pid_for() {
  local pid
  if is_running "$1"; then
    IFS= read -r pid <"$1"
    printf '%s' "$pid"
  fi
}

port_in_use() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
  elif command -v ss >/dev/null 2>&1; then
    ss -H -ltn "sport = :$port" 2>/dev/null | rg -q .
  else
    echo 'Aviso: lsof/ss ausentes; não foi possível verificar portas.' >&2
    return 1
  fi
}

service_port() {
  case "$1" in
    api) echo 8000 ;;
    web) echo 3000 ;;
    campo) echo 3002 ;;
    agro) echo 3004 ;;
    *) return 1 ;;
  esac
}

adopt_service_process() {
  local name="$1" port="$2" pid_file="${PID_DIR}/${1}.pid"
  command -v python3 >/dev/null 2>&1 || return 1
  python3 "$ROOT_DIR/scripts/test-env-process.py" adopt "$name" "$ROOT_DIR" "$pid_file" "$port"
}

adopt_service_session() {
  local name="$1" pid_file="${PID_DIR}/${1}.pid"
  command -v python3 >/dev/null 2>&1 || return 1
  python3 "$ROOT_DIR/scripts/test-env-process.py" adopt-session "$name" "$ROOT_DIR" "$pid_file"
}

check_port() {
  local name="$1" port="$2" pid_file="${PID_DIR}/${1}.pid"
  is_running "$pid_file" && return 0
  adopt_service_process "$name" "$port" >/dev/null && return 0
  rm -f "$pid_file"
  if port_in_use "$port"; then
    echo "A porta ${port} já está ocupada; ${name} não foi iniciado." >&2
    return 1
  fi
}

launch() {
  local name="$1" workdir="$2" pid_file="${PID_DIR}/${1}.pid"
  shift 2
  is_running "$pid_file" && return 0
  command -v python3 >/dev/null 2>&1 || { echo 'Python 3 não encontrado no PATH.' >&2; return 1; }
  python3 "$ROOT_DIR/scripts/test-env-process.py" launch "$name" "$ROOT_DIR" "$workdir" "${LOG_DIR}/${name}.log" "$pid_file" "$@"
}

wait_until_ready() {
  local name="$1" url="$2" pid_file="${PID_DIR}/${1}.pid" attempt status
  echo "${name}: iniciado; aguardando resposta em ${url}..."
  for ((attempt = 1; attempt <= 90; attempt++)); do
    status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 2 "$url" 2>/dev/null || true)"
    if [[ "$status" =~ ^[1-4][0-9][0-9]$ ]]; then
      echo "${name}: pronto (HTTP ${status})."
      return 0
    fi
    if ! is_running "$pid_file"; then
      break
    fi
    sleep 1
  done
  echo "${name}: não ficou pronto; veja ${LOG_DIR}/${name}.log" >&2
  return 1
}

launch_service() {
  local name="$1" workdir="$2" url="$3" port pid_file="${PID_DIR}/${1}.pid"
  shift 3
  port="$(service_port "$name")"
  if ! is_running "$pid_file" && adopt_service_session "$name" >/dev/null 2>&1; then
    if ! port_in_use "$port"; then
      echo "${name}: encerrando instância antiga fora da porta ${port}."
      stop_named "$name"
    fi
  fi
  check_port "$name" "$port"
  if [[ "$name" != api ]] && ! is_running "$pid_file"; then
    python3 "$ROOT_DIR/scripts/test-env-process.py" clear-next-lock "$name" "$ROOT_DIR" "$port" || {
      echo "${name}: há um lock Next.js com processo ativo; encerre essa instância antes de reiniciar." >&2
      return 1
    }
  fi
  launch "$name" "$workdir" "$@"
  wait_until_ready "$name" "$url"
}

launch_worker() {
  launch worker "$ROOT_DIR" "$ROOT_DIR/services/api/.venv/bin/python" "$ROOT_DIR/scripts/run_worker.py"
  sleep 2
  if ! is_running "${PID_DIR}/worker.pid"; then
    echo "worker: não permaneceu ativo; veja ${LOG_DIR}/worker.log" >&2
    return 1
  fi
  echo 'worker: ativo.'
}

check_frontend_dependencies() {
  command -v node >/dev/null 2>&1 || { echo 'Node.js não encontrado no PATH.' >&2; return 1; }
  command -v pnpm >/dev/null 2>&1 || { echo 'pnpm não encontrado no PATH.' >&2; return 1; }
  local app
  for app in web campo agro; do
    [[ -x "$ROOT_DIR/apps/$app/node_modules/.bin/next" ]] || {
      echo "Dependências de apps/${app} ausentes. Execute pnpm install na raiz." >&2
      return 1
    }
  done
}

check_api() {
  [[ -x "$ROOT_DIR/services/api/.venv/bin/python" ]] || {
    echo 'Ambiente Python ausente. Crie services/api/.venv e instale as dependências da API.' >&2
    return 1
  }
  [[ -f "$ROOT_DIR/services/api/.env.local" ]] || {
    echo 'Arquivo services/api/.env.local ausente; copie .env.example e configure banco e segredos.' >&2
    return 1
  }
  [[ -x "$ROOT_DIR/services/api/.venv/bin/uvicorn" ]] || {
    echo 'Uvicorn ausente no virtualenv da API.' >&2
    return 1
  }
}

check_services() {
  local api="$1" web="$2" campo="$3" agro="$4"
  [[ "$api" != true ]] || check_api
  [[ "$api$web$campo$agro" == *true* ]] || return 0
  command -v curl >/dev/null 2>&1 || { echo 'curl não encontrado no PATH; necessário para aguardar os serviços.' >&2; return 1; }
  [[ "$web$campo$agro" == *true* ]] || return 0
  check_frontend_dependencies
}

start_selected() {
  local start_api=false start_web=false start_campo=false start_agro=false start_worker=false build=false arg
  if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
    command_help start
    return 0
  fi
  for arg in "$@"; do
    case "$arg" in
      --worker) start_worker=true ;;
      --build) build=true ;;
      *) echo "Opção desconhecida: $arg" >&2; command_help start >&2; return 2 ;;
    esac
  done
  start_api=true start_web=true start_campo=true start_agro=true
  mkdir -p "$LOG_DIR" "$PID_DIR"
  check_services "$start_api" "$start_web" "$start_campo" "$start_agro"
  [[ "$start_worker" != true || -f "$ROOT_DIR/scripts/run_worker.py" ]] || return 1
  $start_api && check_port api 8000
  $start_web && check_port web 3000
  $start_campo && check_port campo 3002
  $start_agro && check_port agro 3004
  if [[ "$build" == true ]]; then
    local app
    for app in web campo agro; do
      echo "Compilando apps/${app}..."
      pnpm --dir "$ROOT_DIR/apps/$app" build || return $?
    done
  fi

  if [[ "$start_api" == true ]]; then
    if [[ "$build" == true ]]; then
      launch_service api "$ROOT_DIR/services/api" 'http://127.0.0.1:8000/health/live' "$ROOT_DIR/services/api/.venv/bin/uvicorn" main:app --host 127.0.0.1 --port 8000
    else
      launch_service api "$ROOT_DIR/services/api" 'http://127.0.0.1:8000/health/live' "$ROOT_DIR/services/api/.venv/bin/uvicorn" main:app --reload --host 127.0.0.1 --port 8000
    fi
  fi
  if [[ "$start_web" == true ]]; then
    if [[ "$build" == true ]]; then launch_service web "$ROOT_DIR" 'http://127.0.0.1:3000/' pnpm --dir "$ROOT_DIR/apps/web" start --port 3000; else launch_service web "$ROOT_DIR" 'http://127.0.0.1:3000/' pnpm --dir "$ROOT_DIR/apps/web" dev --port 3000; fi
  fi
  if [[ "$start_campo" == true ]]; then
    if [[ "$build" == true ]]; then launch_service campo "$ROOT_DIR" 'http://127.0.0.1:3002/' pnpm --dir "$ROOT_DIR/apps/campo" start; else launch_service campo "$ROOT_DIR" 'http://127.0.0.1:3002/' pnpm --dir "$ROOT_DIR/apps/campo" dev; fi
  fi
  if [[ "$start_agro" == true ]]; then
    if [[ "$build" == true ]]; then launch_service agro "$ROOT_DIR" 'http://127.0.0.1:3004/' pnpm --dir "$ROOT_DIR/apps/agro" start; else launch_service agro "$ROOT_DIR" 'http://127.0.0.1:3004/' pnpm --dir "$ROOT_DIR/apps/agro" dev; fi
  fi
  if [[ "$start_worker" == true ]]; then launch_worker; fi

  printf 'Ambiente DeepFarms iniciado.\nAPI:    http://localhost:8000/docs\nWeb:    http://localhost:3000\nCampo:  http://localhost:3002\nAgro:   http://localhost:3004\nLogs:   %s\n' "$LOG_DIR"
  if [[ "$start_worker" == true ]]; then
    printf 'Worker: ativo (sem endpoint HTTP)\n'
  fi
  return 0
}

stop_named() {
  local name="$1" pid_file="${PID_DIR}/${1}.pid" pid port attempt
  if ! is_running "$pid_file" && port="$(service_port "$name" 2>/dev/null)"; then
    if ! adopt_service_process "$name" "$port" >/dev/null 2>&1; then
      if ! adopt_service_session "$name" >/dev/null 2>&1 && port_in_use "$port"; then
        printf '%s sem PID controlado; porta %s ocupada por processo não reconhecido (mantido ativo).\n' "$name" "$port"
        rm -f "$pid_file"
        return 0
      fi
    fi
  fi
  if is_running "$pid_file"; then
    pid="$(pid_for "$pid_file")"
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for ((attempt = 1; attempt <= 10; attempt++)); do
      is_running "$pid_file" || break
      sleep 1
    done
    if is_running "$pid_file"; then
      printf '%s não encerrou após SIGTERM (PID %s); enviando SIGKILL ao grupo controlado.\n' "$name" "$pid" >&2
      kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
      for ((attempt = 1; attempt <= 5; attempt++)); do
        is_running "$pid_file" || break
        sleep 1
      done
      if is_running "$pid_file"; then
        printf '%s continua ativo após SIGKILL (PID %s); PID mantido para diagnóstico.\n' "$name" "$pid" >&2
        return 1
      fi
    fi
    printf '%s encerrado (PID %s).\n' "$name" "$pid"
  else
    printf '%s não está ativo.\n' "$name"
  fi
  rm -f "$pid_file"
}

stop_all() {
  if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then command_help stop; return 0; fi
  [[ $# -eq 0 ]] || { usage >&2; return 2; }
  local name
  for name in worker agro campo web api; do stop_named "$name"; done
}

show_status() {
  if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then command_help status; return 0; fi
  [[ $# -eq 0 ]] || { usage >&2; return 2; }
  local name pid_file
  for name in api web campo agro worker; do
    pid_file="${PID_DIR}/${name}.pid"
    if ! is_running "$pid_file" && port="$(service_port "$name" 2>/dev/null)"; then
      adopt_service_process "$name" "$port" >/dev/null 2>&1 || adopt_service_session "$name" >/dev/null 2>&1 || true
    fi
    if is_running "$pid_file"; then printf '%s ativo (PID %s)\n' "$name" "$(pid_for "$pid_file")"; else printf '%s parado\n' "$name"; fi
  done
}

restart_selected() {
  if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then command_help restart; return 0; fi
  [[ $# -gt 0 ]] || { echo 'Informe serviços ou --all para restart.' >&2; command_help restart >&2; return 2; }
  local -A selected=([api]=false [web]=false [campo]=false [agro]=false [worker]=false)
  local arg name port build=false
  for arg in "$@"; do
    case "$arg" in
      --build) build=true ;;
      --all) for name in api web campo agro worker; do selected[$name]=true; done ;;
      --api) selected[api]=true ;;
      --web) selected[web]=true ;;
      --campo) selected[campo]=true ;;
      --agro) selected[agro]=true ;;
      --worker) selected[worker]=true ;;
      *) echo "Opção desconhecida: $arg" >&2; return 2 ;;
    esac
  done
  mkdir -p "$LOG_DIR" "$PID_DIR"
  if [[ "${selected[worker]}" == true ]]; then check_api; fi
  check_services "${selected[api]}" "${selected[web]}" "${selected[campo]}" "${selected[agro]}"
  [[ "${selected[worker]}" != true || -x "$ROOT_DIR/services/api/.venv/bin/python" ]] || { echo 'Ambiente Python ausente para o worker.' >&2; return 1; }
  for name in api web campo agro worker; do [[ "${selected[$name]}" != true ]] || stop_named "$name"; done
  if [[ "$build" == true ]]; then
    for name in web campo agro; do
      [[ "${selected[$name]}" == true ]] || continue
      echo "Compilando apps/${name}..."
      pnpm --dir "$ROOT_DIR/apps/$name" build || return $?
    done
  fi
  for name in api web campo agro; do
    [[ "${selected[$name]}" == true ]] || continue
    case "$name" in api) port=8000 ;; web) port=3000 ;; campo) port=3002 ;; agro) port=3004 ;; esac
    check_port "$name" "$port"
  done
  if [[ "${selected[api]}" == true ]]; then
    if [[ "$build" == true ]]; then launch_service api "$ROOT_DIR/services/api" 'http://127.0.0.1:8000/health/live' "$ROOT_DIR/services/api/.venv/bin/uvicorn" main:app --host 127.0.0.1 --port 8000; else launch_service api "$ROOT_DIR/services/api" 'http://127.0.0.1:8000/health/live' "$ROOT_DIR/services/api/.venv/bin/uvicorn" main:app --reload --host 127.0.0.1 --port 8000; fi
  fi
  if [[ "${selected[web]}" == true ]]; then
    if [[ "$build" == true ]]; then launch_service web "$ROOT_DIR" 'http://127.0.0.1:3000/' pnpm --dir "$ROOT_DIR/apps/web" start --port 3000; else launch_service web "$ROOT_DIR" 'http://127.0.0.1:3000/' pnpm --dir "$ROOT_DIR/apps/web" dev; fi
  fi
  if [[ "${selected[campo]}" == true ]]; then
    if [[ "$build" == true ]]; then launch_service campo "$ROOT_DIR" 'http://127.0.0.1:3002/' pnpm --dir "$ROOT_DIR/apps/campo" start; else launch_service campo "$ROOT_DIR" 'http://127.0.0.1:3002/' pnpm --dir "$ROOT_DIR/apps/campo" dev; fi
  fi
  if [[ "${selected[agro]}" == true ]]; then
    if [[ "$build" == true ]]; then launch_service agro "$ROOT_DIR" 'http://127.0.0.1:3004/' pnpm --dir "$ROOT_DIR/apps/agro" start; else launch_service agro "$ROOT_DIR" 'http://127.0.0.1:3004/' pnpm --dir "$ROOT_DIR/apps/agro" dev; fi
  fi
  if [[ "${selected[worker]}" == true ]]; then launch_worker; fi
  echo 'Serviços selecionados reiniciados.'
}

case "${1:-start}" in
  start)
    shift || true
    start_selected "$@"
    ;;
  stop)
    shift
    stop_all "$@"
    ;;
  status)
    shift
    show_status "$@"
    ;;
  restart)
    shift
    restart_selected "$@"
    ;;
  -h|--help|help) usage ;;
  *) usage >&2; exit 2 ;;
esac
