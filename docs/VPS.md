# OKHockey auf einem Ubuntu-VPS

Das Ziel ist `https://api.okhockey.de`. Der VPS lädt geprüfte Backend-Images aus der GitHub Container Registry (GHCR). Caddy übernimmt Zertifikate und HTTPS. API und Worker verwenden eine gemeinsame SQLite-Datenbank. Für den Start genügen ein dedizierter Ubuntu-Server, Zugriff auf DNS und das GitHub-Repository sowie die Zugangsdaten für die gewünschten externen Dienste.

Für Windows, Android im WLAN und den sicheren Transfer von Sportdaten gibt es eine eigene [Anleitung für den lokalen Betrieb](LOKAL.md).

## 1. GitHub einmalig vorbereiten

Das Backend-Repository ist `DariusTee/okhockeyapp`. Änderungen an den Release-Dateien auf `main` starten den Workflow. Vor der Erstinstallation muss ein erfolgreicher Lauf das Image `ghcr.io/dariustee/okhockeyapp:production` freigegeben haben. Der Workflow verwendet das von GitHub bereitgestellte `GITHUB_TOKEN` mit Schreibrecht für Packages. [Backend-Releases auf GitHub](https://github.com/DariusTee/okhockeyapp/actions/workflows/backend-release.yml)

Der Workflow testet den Server und einen verschlüsselten Restore, baut Linux-Images für AMD64 und ARM64 und prüft den gebauten Kandidaten auf einem AMD64-Runner mit Compose, Caddy, Test-CA und echtem Worker. Erst danach erhält der Digest den Tag `production`. Das Actions-Artefakt **okhockey-vps** enthält das Installationspaket. Alternativ kannst du direkt den lokalen Ordner `deploy/vps` verwenden. [GitHub Container Registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

## 2. Server und DNS bereitstellen

1. Einen dedizierten VPS mit Ubuntu Server **24.04 LTS** oder **22.04 LTS**, systemd und SSH-Schlüsselzugang bereitstellen. Zwei vCPU, 2 GB RAM und etwa 20 GB SSD sind ein Startwert für kleine Installationen. Die Images werden auf GitHub gebaut.
2. Den DNS-Eintrag **A** von `api.okhockey.de` auf die öffentliche IPv4-Adresse setzen. Einen **AAAA**-Eintrag nur für eine tatsächlich erreichbare IPv6-Adresse setzen. Den DNS-Eintrag direkt zum VPS führen. Ein vorgeschalteter CDN-Proxy würde bei dieser Konfiguration das IP-Limit für mehrere Besucher zusammenfassen.
3. In der Provider-Firewall den tatsächlich verwendeten SSH-Port und TCP 80/443, optional UDP 443 für HTTP/3, zulassen. SSH kann dort auf deine Verwaltungs-IP beschränkt werden. Die bisherige Website auf der Hauptdomain benötigt keine Änderung. Caddy braucht erreichbares DNS und öffentlich erreichbare Ports für seine Zertifikatsprüfung. [Automatisches HTTPS mit Caddy](https://caddyserver.com/docs/automatic-https)

## 3. Installation starten

Vom eigenen Rechner das fertige Installationspaket übertragen. Im Workspace liegt es unter `runtime/okhockey-vps.tar.gz`. Für spätere Releases kannst du das gleichnamige Archiv aus dem Actions-Artefakt verwenden. `ubuntu` und `VPS-IP` durch die tatsächlichen Werte ersetzen. Bei abweichendem SSH-Port `scp -P PORT` und `ssh -p PORT` verwenden.

```powershell
scp runtime/okhockey-vps.tar.gz ubuntu@VPS-IP:~/
ssh ubuntu@VPS-IP
```

Auf dem VPS den Installer starten. Für ein privates GHCR-Paket bei der Abfrage den GitHub-Benutzernamen und einen klassischen Token mit `read:packages` eingeben. Das Konto braucht Lesezugriff auf das Paket. Docker speichert die Anmeldung für spätere Updates des VPS. Ein öffentliches Paket kann der Installer direkt abrufen.

```bash
mkdir -p ~/okhockey-vps
tar -xzf ~/okhockey-vps.tar.gz --strip-components=1 -C ~/okhockey-vps
sudo env SSH_CONNECTION="$SSH_CONNECTION" bash ~/okhockey-vps/install.sh
```

Der Image-Name muss kleingeschrieben sein. Bei SSH-Socket-Aktivierung mit einem speziellen Port kannst du zusätzlich `SSH_PORT=2222` hinter `env` setzen. Der Installer ermittelt die konfigurierten SSH-Ports und die aktive Verbindung, bevor UFW aktiviert wird. Er richtet Docker Engine, das Compose-Plugin, Caddy, die drei Container und systemd-Timer ein. Er erstellt starke, zufällige Schlüssel, startet die Dienste, legt das erste verschlüsselte Backup an und prüft HTTPS. Vorhandene Geheimnisse bleiben bei einem erneuten Aufruf erhalten.

**Direkt nach der Installation prüfen**

```bash
curl -fsS https://api.okhockey.de/ready
sudo okhockeyctl status
systemctl list-timers 'okhockey-*'
sudo ufw status verbose
sudo cat /etc/okhockey/admin-password
```

Die Bereitschaftsantwort lautet `{"ok":true,"api":true,"worker":true}`. Unter `https://api.okhockey.de/admin` mit Benutzer **admin** und dem angezeigten Passwort anmelden. Die Seite aktualisiert sich jede Minute. Bei einem Zertifikatsfehler zuerst A/AAAA, die Provider-Firewall und `sudo okhockeyctl logs caddy` prüfen. Auch eine externe Verbindung, etwa über Mobilfunk, testen. Der Installer prüft den lokalen Caddy mit öffentlichem Zertifikat.

## 4. Zugangsdaten eintragen

| Ort auf dem VPS | Werte |
| --- | --- |
| `/etc/okhockey/api.env` | `SMTP_URL` und verifizierter `MAIL_FROM` für Passwort-E-Mails. Optional `ALLOWED_ORIGINS` für eine separat gehostete Weboberfläche. |
| `/etc/okhockey/worker.env` | Android benötigt `FCM_PROJECT_ID` und `FCM_SERVICE_ACCOUNT_JSON` mit Sendeberechtigung. iOS benötigt `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` und `APNS_TOPIC=de.okhockey.app`. |
| `/etc/okhockey/backup.env` | Standard ist ein verschlüsseltes lokales Restic-Repository. Für Schutz vor Verlust des VPS ein separates Backup-Ziel eintragen, siehe unten. |
| `/etc/okhockey/monitor.env` | Optional eine persönliche HTTPS-Ping-URL für einen externen Ausfallalarm in `MONITOR_PING_URL` eintragen. |

Mit `sudoedit` bearbeiten. API- und Worker-Dateien verwenden das Compose-`env_file`-Format. Firebase-JSON einzeilig und in einfachen Anführungszeichen setzen. Den Apple-Schlüssel ebenfalls einfach quotieren und Zeilenumbrüche im PEM als literales `\n` eintragen. Die Native Clients benötigen eine eigene, signierte Build-Konfiguration. `google-services.json` gehört in `mobile/android/app/`, der private APNs-Schlüssel ausschließlich auf den Server. Produktive iOS-Builds verwenden `APNS_SANDBOX=0`. Entwicklungsprofile benötigen eine separat betriebene Sandbox-Konfiguration. Für den nativen Build `VITE_API_URL=https://api.okhockey.de` setzen.

```bash
sudo okhockeyctl start
```

Der Befehl übernimmt geänderte Compose-Umgebungswerte. Die laufenden Timer lesen Backup- und Monitor-Einstellungen beim nächsten Durchlauf. Schlüssel, Sicherungspasswort und Provider-Konfiguration zusätzlich außerhalb des VPS in einem geschützten Passwortmanager hinterlegen.

## 5. Backups außerhalb des Servers und Wiederherstellung

Täglich ab **03:15 UTC** erstellt SQLite einen konsistenten Online-Snapshot einschließlich WAL. Vor der Verschlüsselung werden Datenbankstruktur, Integrität und Fremdschlüssel geprüft. Restic verschlüsselt den Snapshot und prüft das Repository. Die Aufbewahrung beträgt sieben tägliche, vier wöchentliche und sechs monatliche Stände. Ein verpasster täglicher Lauf wird durch systemd nachgeholt. Vor einem Image-Wechsel erfolgt eine weitere Sicherung.

Das Standardziel `/var/lib/okhockey/restic` liegt auf demselben Datenträger wie die Datenbank. Für Offsite-Backups einen eigenen S3-kompatiblen Bucket bereitstellen und die folgenden root-lesbaren Shell-Zuweisungen in `/etc/okhockey/backup.env` setzen. Die Zugangsdaten benötigen Lese-, Schreib-, Listen- und Löschrechte im gewählten Backup-Präfix.

```bash
RESTIC_REPOSITORY='s3:https://S3-ENDPUNKT/BUCKET/okhockey'
AWS_ACCESS_KEY_ID='ZUGANGSKENNUNG'
AWS_SECRET_ACCESS_KEY='GEHEIMNIS'
```

```bash
sudo okhockeyctl backup init
sudo okhockeyctl backup run
sudo okhockeyctl backup restore /root/okhockey-proberestore.sqlite
```

Der Restore entschlüsselt den jüngsten Stand in eine **neue** Datei und prüft ihn. Als letztes Argument kann eine bestimmte Restic-Snapshot-ID angegeben werden. Das zugehörige Passwort liegt in `/etc/okhockey/restic-password`. Bei einer Neuinstallation zuerst das gesicherte Passwort und die Zielkonfiguration einspielen, bevor das vorhandene externe Repository geöffnet wird. [Restic-Wiederherstellung](https://restic.readthedocs.io/en/stable/050_restore.html)

Um einen geprüften Stand produktiv einzuspielen, ein Wartungsfenster wählen. Das folgende Beispiel erhält das vollständige bisherige Datenverzeichnis mit seinen WAL-Dateien. Der Snapshot setzt Konten, Gerätesitzungen und Zustellwarteschlange auf den Sicherungszeitpunkt zurück.

```bash
sudo -i
systemctl stop okhockey-{monitor,update,backup}.timer
systemctl stop okhockey-{monitor,update,backup}.service
okhockeyctl stop
old=$(mktemp -d /var/lib/okhockey/vor-restore.XXXXXXXX)
mv /var/lib/okhockey/data "$old/data"
install -d -m 0700 -o 1000 -g 1000 /var/lib/okhockey/data
install -m 0600 -o 1000 -g 1000 /root/okhockey-proberestore.sqlite /var/lib/okhockey/data/hockey.sqlite
okhockeyctl start
curl -fsS https://api.okhockey.de/ready
systemctl start okhockey-{monitor,update,backup}.timer
exit
```

## 6. Überwachung, Abfragelimits und Updates

- **API und Worker**. Docker startet beendete Prozesse erneut. Beim Boot aktiviert systemd den zuletzt bestätigten Image-Digest. Alle 60 Sekunden kontrolliert ein Timer die Container. Er startet ausgefallene Dienste und startet einen dauerhaft ungesunden API- oder Worker-Container neu. Der Worker muss einen vollständigen Arbeitsdurchlauf abgeschlossen haben. Nach drei Minuten ohne Lebenszeichen meldet `/ready` HTTP 503. Einzelne fehlerhafte Liga-Feeds bleiben in der Adminansicht sichtbar, während andere Wettbewerbe weiterlaufen.
- **Alarm außerhalb des VPS**. Der Monitor prüft HTTPS, API, Worker und ein weniger als 36 Stunden altes Backup. Nur nach Erfolg sendet er den optional konfigurierten externen Ping. Beim gewählten Dienst einen Alarm für ausbleibende Pings einrichten, etwa nach zehn Minuten. Ein externer HTTPS-Check von `/ready` kann zusätzlich öffentliches DNS und Routing überwachen.
- **Adminübersicht**. `/admin` und `/admin/status` sind per HTTP Basic über TLS geschützt. Sie zeigen Liga, Saison, Spielanzahl, letzten erfolgreichen Abruf, Fehler, ausstehende Importe, überfällige Quellen und den nächsten Termin. Reine Verbandslinks sind als solche gekennzeichnet. Die Übersicht zeigt ferner Quellenabrufe und Fehler je Host seit Worker-Start, sowie eingehende Anfragen, HTTP 429 und Serverfehler über die letzten 60 Minuten seit API-Start.
- **Eingehende Abfragen**. Standardmäßig 120 Anfragen pro Client-IP und 1.800 zugelassene Anfragen insgesamt pro Kalenderminute für `/v1/*` und die Adminansicht. Überschreitungen liefern HTTP 429 und `Retry-After`. Die zusätzlichen Authentifizierungslimits bleiben aktiv. Caddy ersetzt die Client-Header. Die API akzeptiert die weitergeleitete Adresse nur von Loopback mit passendem Proxy-Geheimnis. Die allgemeinen Zähler liegen im Speicher. Bei einem Neustart beginnen sie neu.
- **Ausgehende Abfragen**. `SOURCE_REQUESTS_PER_MINUTE` begrenzt die Abrufe pro Verbands-Host über Wettbewerbsgrenzen hinweg, standardmäßig auf 90. HTTP 429 und 503 lösen eine Wartezeit aus. Gelieferte `Retry-After`-Werte werden berücksichtigt. Zeitbegrenzung, Antwortgrößenlimit und letzter erfolgreicher Datenstand bleiben aktiv.
- **Updates**. Der VPS prüft ungefähr alle 15 Minuten den GHCR-Tag `production`. Ein neuer Digest erhält ein Vorab-Backup und muss beide Container-Healthchecks bestehen. Bei Fehlschlag versucht der Updater den bisher freigegebenen Digest wieder zu aktivieren. Ein zurückgewiesener Digest benötigt einen neuen Release oder `sudo okhockeyctl update --retry`. Datenbankänderungen müssen für den vorherigen Servercode lesbar bleiben. Bei inkompatiblen Migrationen den Datenstand im Wartungsfenster wiederherstellen.
- **Firewall**. Nur SSH, HTTP und HTTPS einschließlich HTTP/3 werden freigegeben. Caddy verwendet auf Ubuntu das Hostnetz. Die API bindet ausschließlich an `127.0.0.1:4173`, der Worker veröffentlicht keinen Port. Der Stack verwendet keine öffentlich weitergeleiteten Docker-Ports. Bestehende zusätzliche UFW-Regeln werden vom Installer beibehalten und sind auf einem bereits genutzten Server gesondert zu prüfen. [Docker und Host-Firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/)

```bash
sudo okhockeyctl logs worker
sudo journalctl -u okhockey-monitor -u okhockey-update -u okhockey-backup --since today
sudo okhockeyctl update
# Falls ein bestätigter Release zurückgenommen werden muss:
sudo systemctl stop okhockey-update.timer
sudo okhockeyctl rollback
# Nach Freigabe eines korrigierten Releases:
sudo systemctl start okhockey-update.timer
```

Für Änderungen an Installer, Host-Timern oder Gateway-Konfiguration das aktuelle Installationspaket erneut ausführen. Ubuntu-Sicherheitsupdates und Aktualisierungen von Docker/Caddy im Wartungsfenster einplanen.

## 7. Push bei geschlossener App auf Geräten abnehmen

Der Versand läuft vollständig im Worker. Android erhält eine sichtbare FCM-Benachrichtigung mit Titel, Text, hoher Priorität, Kanal `matches` und Spiel-ID. iOS erhält eine APNs-Benachrichtigung mit Push-Typ `alert`, Priorität 10, passendem Bundle-Thema und `aps.alert`. Der Client muss dafür keinen JavaScript-Timer ausführen. Die iOS-Entitlements unterscheiden Entwicklung und Produktion. [Firebase-Verhalten im Hintergrund](https://firebase.google.com/docs/cloud-messaging/android/receive-messages) · [Apple-Registrierung und Zustellung](https://developer.apple.com/library/archive/documentation/NetworkingInternet/Conceptual/RemoteNotificationsPG/HandlingRemoteNotifications.html)

1. Auf einem echten Android-Gerät und einem iPhone den jeweils korrekt signierten Build starten, mit einem eigenen Testkonto anmelden, Mitteilungen erlauben und im Profil auf diesem Gerät aktivieren. Bei iOS für den Produktionstest TestFlight verwenden. Fokus, Mitteilungsvorschau, Android-Kanaleinstellungen und das verwendete Betriebssystem notieren.
2. Gerätekennung für **das eigene Testkonto** anzeigen lassen. Hierbei wird nichts gesendet.

   ```bash
   sudo okhockeyctl push-check testkonto@example.org android
   sudo okhockeyctl push-check testkonto@example.org ios
   ```

3. Die App schließen und erst danach genau das ausgewählte Gerät adressieren. Der Befehl läuft über denselben Providertransport wie Spielmeldungen. Auf dem Gerät die eingeblendete achtstellige Testkennung mit dem VPS-Protokoll vergleichen. Bei vorhandenen Spieldaten außerdem die Meldung antippen und den Kaltstart in die Spielansicht prüfen.

   ```bash
   sudo okhockeyctl push-check testkonto@example.org android GERAETEKENNUNG
   sudo okhockeyctl push-check testkonto@example.org ios GERAETEKENNUNG
   ```

4. Je Plattform die Zustände **Hintergrund**, **Prozess beendet** und **manuell beendet** getrennt protokollieren. Unter Android verhindert „Stopp erzwingen“ in den Systemeinstellungen den weiteren Empfang bis zum nächsten manuellen Start. Unter iOS ist die sichtbare Systemmeldung getrennt von einer Hintergrundausführung der App zu prüfen. Nach einem erzwungenen Beenden kann die Hintergrundverarbeitung bis zum nächsten Start aussetzen. Ein gesperrter Bildschirm, Nutzerberechtigungen und Fokus können die sichtbare Präsentation beeinflussen. [Firebase-Empfangsvoraussetzungen](https://firebase.google.com/docs/cloud-messaging/flutter/receive-messages) · [Apple zu Hintergrundbenachrichtigungen](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app)
5. Anschließend für ein Spiel eine passende Ereignisart abonnieren und die nächste offiziell gemeldete Änderung prüfen. Der Einzelgerätetest prüft den Transport unabhängig von Spieltermin und Abonnement. Die automatisierten Tests prüfen zusätzlich Ereigniserzeugung, Empfängerauswahl, Korrekturen, Wiederholungen und Abbestellungen.

Ein mit Zeitstempel protokolliertes „Vom Provider angenommen“ bestätigt die Providerantwort. Die sichtbare Testkennung und der anschließende Kaltstart sind die Nachweise auf dem Gerät. Bei der lokalen Vorbereitung wurden FCM-Nachrichten und ein echter lokaler HTTP/2-Austausch mit dem APNs-Nachrichtenformat geprüft. Der Test mit echten Providerkonten und physischen Geräten steht aus.
