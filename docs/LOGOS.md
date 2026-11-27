# Liga- und Vereinslogos

Die App enthält lokal gespeicherte Vereinslogos aus offiziellen Quellen. Dadurch sind die bereits geladenen Bilder auch ohne Verbindung zur jeweiligen Verbandsseite sichtbar. Weitere Wettbewerbslogos stammen aus den jeweils verlinkten Wettbewerbsprofilen.

| Bereich | Stand | Quelle |
| --- | --- | --- |
| Deutsche Vereine | 39 abrufbare Vereinsbilder | [Rollhockey.de: Vereine](https://rollhockey.de/rollhockey-vereine/) |
| Portugiesische Vereine | 14 Bilder der aktuellen Campeonato-Placard-Tabelle | [FPP: Klassifikation](https://hp.fpp.pt/Classificacao/493) |
| WSE Champions League | Offizielles Markenbild für Männer und Frauen | [World Skate Europe: neue Identität](https://europe.worldskate.org/wse-champions-league-new-identity/) |
| Bundesliga | Vom Nutzer gezeigtes Rollhockey-Bundesliga-Logo für Bundesliga-Wettbewerbe | [Bildquelle](https://de.wikipedia.org/wiki/Datei:Logo_Rollhockey_Bundesliga.png) |
| Weitere Wettbewerbe | Acht separate Logos für WSE Champions League, WSE Cup, WSE Trophy, EM, OK Liga, Serie A1 und Campeonato Placard | [Quellen je Logo](../mobile/src/league-logos.json) |

Die Datei [`mobile/src/club-logos.json`](../mobile/src/club-logos.json) enthält zu jedem Bild den offiziellen Ursprungslink und die zugeordneten Teamnamen. Das Skript `node scripts/update-logos.mjs` lädt die Bilder erneut und erzeugt die Liste. Dafür müssen die Backend-Abhängigkeiten installiert sein (`npm ci --prefix backend`).

`node scripts/update-league-logos.mjs` aktualisiert die neun Wettbewerbslogos. Ihre Fundstellen und die zugeordneten Wettbewerbe stehen in [`league-logos.json`](../mobile/src/league-logos.json). Die in der App angezeigten Landes- und Europaflaggen liegen als PNG-Dateien in `mobile/src/assets/flags/`. Sie stammen von [Flagcdn](https://flagcdn.com/) und werden direkt in das App-Bundle eingebettet. So benötigt die Android-App für die Flaggen keine separate Bildanfrage. Die bisher verwendeten SVG-Dateien aus [flag-icons](https://github.com/lipis/flag-icons) unter der [MIT-Lizenz](../mobile/public/flags/LICENSE.flag-icons.txt) bleiben für ältere App-Versionen vorhanden. Weltweit wird mit einem Globus-Symbol dargestellt.

Jede Liga zeigt ihr Land beziehungsweise bei europäischen Wettbewerben Europa mit einer eingebetteten Flagge. Alle Bundesliga-Wettbewerbe zeigen das vom Nutzer bereitgestellte Bundesliga-Logo. Wettbewerbe ohne verfügbares eigenes Emblem zeigen ein deutlich gekennzeichnetes OKHockey-Ligazeichen mit Kürzel. Dazu gehören derzeit die übrigen deutschen DRIV-Wettbewerbe, die französische Nationale 1 und die Weltmeisterschaften. Diese Zeichen sind eigene App-Grafiken und keine offiziellen Verbandslogos. Mannschaften ohne verifiziertes Vereinslogo behalten das neutrale Schild. Das betrifft insbesondere Spielgemeinschaften, Auswahlteams und Vereine aus weiteren WSE-Ländern. Das Bild der SG Darmstadt im deutschen Verzeichnis liefert derzeit HTTP 404.
