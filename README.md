# agent-console

Web-Mission-Control für persistente Shells und Claude-Agents auf einem Linux-Host
(Proxmox VE, VM oder LXC). Jede Session ist eine **tmux**-Session mit eigenem Socket —
sie überlebt Browser-Reload, Server-Neustart und Netzwerkabbruch. Im Browser bekommst
du echte Terminals (xterm.js), kannst mehrere Agents parallel laufen lassen, Dateien
per Drag & Drop hochladen und den Verlauf kopieren.

```
 ▄▀█ █▀▀ █▀▀ █▄░█ ▀█▀   █▀▀ █▀█ █▄░█ █▀ █▀█ █░░ █▀▀
 █▀█ █▄█ ██▄ █░▀█ ░█░   █▄▄ █▄█ █░▀█ ▄█ █▄█ █▄▄ ██▄
```

## Funktionen

- **Persistente Terminals** — Shell- oder Claude-Agent-Sessions über tmux, laufen weiter, wenn du den Tab schliesst.
- **Multi-Window-Desktop** — mehrere Terminals nebeneinander, in der Taskbar gruppierbar.
- **Datei-Manager** — Ordner anlegen/löschen, Dateien hoch-/runterladen, Drag & Drop direkt aufs Terminal.
- **Copy/Paste** — kompletten Scrollback als Text herauskopieren.
- Keine Datenbank, keine Build-Schritte — ein Node-Prozess, ein paar statische Dateien.

## ⚠️ Sicherheit — bitte zuerst lesen

Diese Konsole hat **keine eigene Anmeldung**. Der einzige Schutz ist eine
**IP-Allowlist** (`ALLOW_PREFIXES`). Wer aus einem erlaubten Netz zugreift, kann
**Root-Shells auf dem Host starten** — also faktisch alles tun.

Deshalb:

- **Niemals ins offene Internet stellen.** Kein Port-Forwarding, kein öffentlicher Reverse-Proxy ohne eigene Auth davor.
- Nur über **LAN oder VPN** (z. B. WireGuard) erreichbar machen.
- `ALLOW_PREFIXES` so **eng wie möglich** setzen (nur dein LAN-/VPN-Subnetz).
- Wenn du es doch über einen Reverse-Proxy (Traefik/nginx/Caddy) exponierst, dann
  **nur mit vorgeschalteter Authentifizierung** (Basic-Auth, Authelia, o. ä.) **und** auf VPN beschränkt.

## Voraussetzungen

- Linux-Host mit **Node.js ≥ 18** und **tmux**
- Build-Tools für `node-pty` (native Kompilierung): `build-essential`, `python3`
- Optional: die [Claude Code CLI](https://claude.com/claude-code) als `claude` im `PATH`
  (für den Button „NEW CLAUDE AGENT“). Ohne sie funktionieren die normalen Shell-Sessions trotzdem.

## Installation (Proxmox / Debian / Ubuntu)

```bash
# 1) Abhängigkeiten
apt update && apt install -y nodejs npm tmux build-essential python3 git

# 2) Repo holen
git clone <URL-zu-diesem-Repo> /opt/agent-console
cd /opt/agent-console

# 3) NPM-Pakete (kompiliert node-pty nativ)
npm install --omit=dev

# 4) Konfig anlegen und anpassen (Netz einschränken!)
cp .env.example .env
$EDITOR .env      # mindestens ALLOW_PREFIXES auf dein Subnetz setzen

# 5) Testlauf
node server.js
# → "agent-console on :7700"  →  http://<host-ip>:7700 im Browser
```

## Als Dienst (systemd)

```bash
cp agent-console.service /etc/systemd/system/agent-console.service
# WorkingDirectory / EnvironmentFile im Unit an deinen Pfad anpassen
$EDITOR /etc/systemd/system/agent-console.service

systemctl daemon-reload
systemctl enable --now agent-console
systemctl status agent-console
```

Der Dienst startet mit `KillMode=process` neu — d. h. bei einem Code-/Service-Neustart
läuft node neu an und **hängt sich wieder an die bestehenden tmux-Sessions**. Deine
laufenden Agents überleben das.

## Konfiguration

Alles über Umgebungsvariablen, Defaults in Klammern (siehe `.env.example`):

| Variable         | Default        | Beschreibung                                                        |
|------------------|----------------|---------------------------------------------------------------------|
| `PORT`           | `7700`         | TCP-Port des Webservers.                                            |
| `UPLOAD_DIR`     | `/root/uploads`| Verzeichnis des Datei-Managers (wird angelegt).                    |
| `TMUX_SOCKET`    | `agentconsole` | Name des tmux-Sockets (`tmux -L`).                                  |
| `ALLOW_PREFIXES` | alle RFC-1918  | Kommaseparierte IP-Präfixe der Allowlist, z. B. `192.168.1.,10.8.0.`. localhost immer erlaubt. |

## Wie es funktioniert

- Sessions heissen `agent-1`, `agent-2`, … und leben auf dem tmux-Socket `agentconsole`
  (`tmux -L agentconsole`). Du kannst dich jederzeit auch per SSH mit
  `tmux -L agentconsole attach -t agent-1` anhängen.
- Der Browser verbindet sich per WebSocket, der Server macht ein `tmux attach` in einem
  PTY. Tab zu = nur *detach*, die Session läuft weiter.
- Statische Assets (xterm.js) werden aus `node_modules` ausgeliefert — kein Bundler nötig.

## Lizenz

MIT — siehe [LICENSE](LICENSE).
