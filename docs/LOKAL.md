# OKHockey auf Windows und Android im WLAN

## 1. Alles auf dem PC starten

Docker Desktop mit WSL 2 und Linux-Containern verwenden. Auf diesem Windows-PC ist es eingerichtet. Beim ersten Start die Initialisierung von Docker Desktop abschließen. Auf einem anderen Rechner zuerst Docker Desktop installieren. Für Backend, Weboberfläche und Worker genügt danach PowerShell im Projektordner. [Docker Desktop für Windows](https://docs.docker.com/desktop/setup/install/windows-install/)

```powershell
.\okhockey.cmd
```

Im Folgenden bezeichnet `DEV` den lokalen Datenordner `%LOCALAPPDATA%\OKHockey\development`. Er liegt außerhalb des Projektordners.

Der Befehl lädt das freigegebene OKHockey-Image und startet Caddy, API und einen Worker. Er erkennt die IPv4-Adresse des PCs und gibt die HTTPS-Adresse für PC und Handy aus. Der erste Datenimport läuft im Hintergrund. Internetzugang wird für Image-Downloads, Verbandsabrufe und optionalen echten Push benötigt.

Öffne die ausgegebene Adresse im Browser. Caddy erzeugt ein Zertifikat für die WLAN-IP. Die öffentliche Stammzertifikatsdatei liegt unter `DEV/okhockey-dev-ca.crt`. Für einen dauerhaft vertrauenswürdigen Zugriff im eigenen Windows-Benutzerkonto kannst du die **selbst erzeugte** Datei mit dem folgenden Befehl importieren. Der private Schlüssel bleibt im lokalen Docker-Volume. [Lokales HTTPS mit Caddy](https://caddyserver.com/docs/automatic-https)

```powershell
certutil -user -addstore Root "$env:LOCALAPPDATA\OKHockey\development\okhockey-dev-ca.crt"
```

Unter `/ready` zeigen `api` und `worker` die Bereitschaft an. Unter `/admin` mit Benutzer `admin` und dem Passwort aus `DEV/admin-password` anmelden. Dort erscheinen letzte erfolgreiche Abrufe, Quellenfehler und Spielanzahlen. Angebundene Wettbewerbe verwenden dieselben offiziellen Quellen und Aktualisierungsintervalle wie auf dem VPS. Wettbewerbe mit dem Status „Verbandslink“ bieten einen Link zum Veranstalter.

## 2. Auf dem Android-Handy testen

1. Handy und PC mit demselben WLAN verbinden. Gastnetze mit Client-Isolation verhindern den direkten Zugriff. In `DEV/compose.env` bei Bedarf `LAN_HOST` auf die WLAN-IPv4 des PCs setzen. Standardport ist `8443`. Nach einer Änderung den Startbefehl erneut ausführen.
2. Falls die Windows-Firewall den Zugriff sperrt, in einer **administrativen** PowerShell die folgende Regel setzen. Die tatsächlich ausgegebene IP einsetzen. Die Regel gilt für die Adresse und Netzwerkschnittstelle dieses PCs und Absender im lokalen Subnetz. Eine Router-Portweiterleitung ist überflüssig.

   ```powershell
   $lan = Get-NetIPAddress -IPAddress 'DEINE-WLAN-IP'
   New-NetFirewallRule -DisplayName 'OKHockey WLAN' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8443 -LocalAddress $lan.IPAddress -InterfaceAlias $lan.InterfaceAlias -RemoteAddress LocalSubnet
   ```

3. Die Datei `DEV/okhockey-dev-ca.crt` per USB auf das eigene Testhandy übertragen und über die Android-Einstellungen als **CA-Zertifikat** installieren. Der Menüpfad unterscheidet sich nach Hersteller. Anschließend im Browser **die vom PC ausgegebene HTTPS-Adresse** mit `/ready` öffnen. Für einen ersten Test der Oberfläche genügt der Browser.
4. Für den direkten Gerätetest die Datei **OKHockey-WLAN.apk** aus dem jüngsten Android-Testrelease herunterladen, auf dem Handy installieren und beim ersten Start die vom PC ausgegebene HTTPS-Adresse eingeben. Die Test-APK verwendet die eigene Paketkennung `de.okhockey.app.dev`. Für die Installation außerhalb des Play Stores bittet Android bei Bedarf um Erlaubnis für die verwendete Download-App. Die vorgebaute APK enthält keine Firebase-Zugangskonfiguration. Jede CI-Version ist mit einem temporären Debug-Schlüssel signiert. Bei einem Signaturkonflikt die frühere Test-APK zunächst deinstallieren. [Android-Testreleases](https://github.com/DariusTee/okhockeyapp/releases)
5. Für Änderungen an der nativen App oder Tests mit deinem Firebase-Testprojekt Node.js 24 und Android Studio mit passendem Android SDK installieren. Im Projektordner ausführen:

   ```powershell
   npm.cmd ci --prefix mobile
   $env:VITE_API_URL = 'https://DEINE-WLAN-IP:8443'
   npm.cmd run build --prefix mobile
   Push-Location mobile
   npx.cmd cap sync android
   Pop-Location
   ```

6. In Android Studio `mobile/android` öffnen. Das per USB verbundene Handy mit aktivem USB-Debugging auswählen, die Variante **debug** starten und anschließend über das WLAN testen. Der Debug-Build verwendet die Paketkennung `de.okhockey.app.dev`, eigenen App-Speicher und darf der installierten Test-CA vertrauen. Die Release-App verwendet die öffentlichen Systemzertifikate. Für einen späteren Release `VITE_API_URL` vor dem Build auf die produktive HTTPS-Adresse setzen. [Android-Netzwerksicherheitskonfiguration](https://developer.android.com/privacy-and-security/security-config)

## 3. Entwickeln, Daten und Zugangsdaten verwalten

| Befehl | Ergebnis |
| --- | --- |
| `.\okhockey.cmd build` | Baut Änderungen im Workspace mit demselben Dockerfile wie GitHub und startet API und Worker mit diesem lokalen Image. |
| `.\okhockey.cmd` | Wechselt zum freigegebenen Image aus `DEV/compose.env`. Ein Digest in `APP_IMAGE` fixiert exakt den Stand des VPS aus `/var/lib/okhockey/current`. |
| `.\okhockey.cmd status` / `.\okhockey.cmd logs` | Zeigt Containerzustand bzw. letzte API-, Worker- und Gateway-Einträge. |
| `.\okhockey.cmd stop` | Beendet die lokalen Dienste. Daten und Zertifikate bleiben in Docker-Volumes. |

Die Konfiguration unter `DEV` wird beim ersten Start angelegt. Der lokale Stack nutzt das Compose-Projekt `okhockey-dev`. Unter Ubuntu liegen die Betreiberwerte separat unter `/etc/okhockey`. Die SQLite-Datenbank liegt in einem Docker-Datenvolume außerhalb des OneDrive-Dateibaums. Zugangsdaten, das öffentliche CA-Zertifikat und Exporte liegen im Windows-Benutzerprofil außerhalb von OneDrive.

- `DEV/compose.env` enthält Image, WLAN-Adresse und Port. `DEV/api.env` enthält API-Limits, SMTP und optional zusätzliche CORS-Origins. `DEV/worker.env` enthält Quellenlimits und optionale Push-Zugänge. Änderungen über den jeweiligen Startbefehl übernehmen.
- Alle abrufenden Adapter verwenden die konfigurierbaren Endpunkte aus `backend/defaults.env`. Abweichungen über die jeweiligen API- und Worker-Umgebungsdateien setzen. Für einen optionalen Vite-Entwicklungsserver `DEV_PROXY_URL` in `mobile/.env.local` auf den laufenden Backend-Endpunkt setzen. Bei lokaler TLS-CA vor dem Start `NODE_EXTRA_CA_CERTS` auf deren absoluten Pfad setzen.
- Testkonten im lokalen System anlegen. Standardmäßig protokolliert der vollständige Worker Push-Zustellungen mit `PUSH_MODE=simulate`. Für reale Android-Testmeldungen ein **eigenes Firebase-Testprojekt** für `de.okhockey.app.dev` registrieren, dessen `google-services.json` in `mobile/android/app/src/debug/` legen und den Debug-Build neu erstellen. In `DEV/worker.env` die passenden `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON` und `PUSH_MODE=send` eintragen. Die Abnahme bei geschlossener App ist in der VPS-Anleitung beschrieben.

## 4. SQLite exportieren und importieren

Alle Dateinamen beziehen sich auf `DEV/transfer`. Ein Vollexport enthält auch Konten, Sitzungen, Favoriten, Geräte und Benachrichtigungen. Exportdateien sind **unverschlüsselt**. Einen neuen Dateinamen verwenden. SQLite erzeugt einen konsistenten Snapshot einschließlich aktiver WAL-Transaktionen.

```powershell
.\okhockey.cmd export entwicklung.sqlite
.\okhockey.cmd import entwicklung.sqlite
.\okhockey.cmd export-sports spielplaene.sqlite
```

Der Import ersetzt die Datenbank der Zielumgebung. Der lokale Controller stoppt API und Worker, erstellt einen Vollexport des bisherigen Stands, prüft Integrität und Umgebungskennung und startet beide Dienste wieder. Vollexporte sind nur innerhalb derselben Umgebung übertragbar. Der Sportexport erzeugt eine frische Datenbank mit Wettbewerben und Spielen einschließlich Tabellen und Spielberichten. Sie enthält keine Testkonten, Gerätetokens oder Zustellaufträge.

## 5. Später auf Ubuntu wechseln

1. Den Ubuntu-Installer laut VPS-Anleitung ausführen. `api.okhockey.de` und öffentliches HTTPS sind dort voreingestellt. Für GitHub-Neuinstallationen verwendet der Workflow eine eigene Test-Domain und CA.
2. Produktive SMTP-, Push- und Backup-Zugangsdaten in `/etc/okhockey` eintragen und `sudo okhockeyctl start` ausführen. Der VPS startet mit einer leeren Produktionsdatenbank und importiert die offiziellen Spielpläne selbst.
3. Optional den Sportexport per SCP übertragen und auf dem VPS `sudo okhockeyctl import ~/spielplaene.sqlite` ausführen. Vor dem Ersetzen erstellt der Controller ein verschlüsseltes Backup. Für einen vollständigen Umzug zwischen zwei Produktionsservern auf dem bisherigen Server `sudo okhockeyctl export /root/produktion.sqlite` verwenden.
4. `sudo okhockeyctl ready` und `sudo okhockeyctl status` prüfen. Danach die native App mit produktiver `VITE_API_URL` und ihren Produktivzugängen bauen. [Ubuntu Schritt für Schritt](VPS.md)

Der GitHub-Workflow **Ubuntu-Neuinstallation** startet nach erfolgreichen Backend-Releases, montags um 04:23 UTC und auf manuellen Abruf. Er bootet eine neue Ubuntu-24.04-VM, führt den echten Installer aus, prüft HTTPS, Firewall, Monitoring, Backup/Restore und Datenbanktransfer und startet die VM neu. [Neuinstallationsläufe](https://github.com/DariusTee/okhockeyapp/actions/workflows/ubuntu-fresh.yml)
