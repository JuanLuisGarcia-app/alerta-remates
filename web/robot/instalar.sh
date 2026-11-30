#!/usr/bin/env bash
# Alerta Remates – instalador del robot de Perú
# Uso: curl -fsSL https://alerta-remates.inversionesgeneralesakg.workers.dev/robot/instalar.sh | sudo ROBOT_TOKEN=... bash
set -euo pipefail
APP_URL="${APP_URL:-https://alerta-remates.inversionesgeneralesakg.workers.dev}"
DIR=/opt/alerta-remates-robot
[ -n "${ROBOT_TOKEN:-}" ] || { echo "Falta ROBOT_TOKEN"; exit 1; }
[ "$(id -u)" = 0 ] || { echo "Ejecuta con sudo"; exit 1; }

echo "== 1/4 Revisando Node.js"
NECESITA_NODE=1
if command -v node >/dev/null 2>&1; then
  MAYOR=$(node -p 'process.versions.node.split(".")[0]')
  [ "$MAYOR" -ge 18 ] && NECESITA_NODE=0
fi
if [ "$NECESITA_NODE" = 1 ]; then
  if command -v apt-get >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
  elif command -v dnf >/dev/null 2>&1; then
    curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
    dnf install -y nodejs
  else
    echo "Instala Node.js 18 o superior y vuelve a correr este comando"; exit 1
  fi
fi
echo "Node $(node -v)"

echo "== 2/4 Creando $DIR"
mkdir -p "$DIR"
umask 077
cat > "$DIR/config" <<CONF
APP_URL=$APP_URL
ROBOT_TOKEN=$ROBOT_TOKEN
CONF
cat > "$DIR/correr.sh" <<'RUN'
#!/usr/bin/env bash
# Descarga la última versión del robot desde la app y lo corre
set -euo pipefail
cd /opt/alerta-remates-robot
set -a; . ./config; set +a
curl -fsSL "$APP_URL/robot/robot-peru.mjs" -o robot-peru.mjs.nuevo && mv robot-peru.mjs.nuevo robot-peru.mjs
exec node robot-peru.mjs
RUN
chmod 700 "$DIR/correr.sh"

echo "== 3/4 Programando: todos los días a las 5:40 a. m. y 5:40 p. m. (hora de Lima)"
if command -v systemctl >/dev/null 2>&1 && [ -d /etc/systemd/system ]; then
  cat > /etc/systemd/system/alerta-remates-robot.service <<UNIT
[Unit]
Description=Alerta Remates - robot de Peru
After=network-online.target
[Service]
Type=oneshot
ExecStart=$DIR/correr.sh
Nice=10
UNIT
  cat > /etc/systemd/system/alerta-remates-robot.timer <<UNIT
[Unit]
Description=Alerta Remates - robot de Peru (2 veces al dia)
[Timer]
OnCalendar=*-*-* 05,17:40:00 America/Lima
Persistent=true
[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now alerta-remates-robot.timer
else
  ( crontab -l 2>/dev/null | grep -v alerta-remates-robot; echo "40 5,17 * * * $DIR/correr.sh >> $DIR/robot.log 2>&1" ) | crontab -
fi

echo "== 4/4 Primera corrida de prueba"
"$DIR/correr.sh" && echo "LISTO: el robot de Perú quedó instalado y funcionando." || echo "El robot se instaló, pero la primera corrida falló: copia este mensaje y envíalo."
