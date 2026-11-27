# Liga- und Vereinslogos

Die App enthält lokal gespeicherte Logos aus den offiziellen Quellen. Dadurch sind die bereits geladenen Vereinslogos auch ohne Verbindung zur jeweiligen Verbandsseite sichtbar.

| Bereich | Stand | Quelle |
| --- | --- | --- |
| Deutsche Vereine | 39 abrufbare Vereinsbilder | [Rollhockey.de: Vereine](https://rollhockey.de/rollhockey-vereine/) |
| Portugiesische Vereine | 14 Bilder der aktuellen Campeonato-Placard-Tabelle | [FPP: Klassifikation](https://hp.fpp.pt/Classificacao/493) |
| WSE Champions League | Offizielles Markenbild für Männer und Frauen | [World Skate Europe: neue Identität](https://europe.worldskate.org/wse-champions-league-new-identity/) |

Die Datei [`mobile/src/club-logos.json`](../mobile/src/club-logos.json) enthält zu jedem Bild den offiziellen Ursprungslink und die zugeordneten Teamnamen. Das Skript `node scripts/update-logos.mjs` lädt die Bilder erneut und erzeugt die Liste. Dafür müssen die Backend-Abhängigkeiten installiert sein (`npm ci --prefix backend`).

Jede Liga zeigt ihr Land beziehungsweise bei europäischen Wettbewerben Europa mit Flagge. Nur für die WSE Champions League liegt ein eindeutig zugeordnetes offizielles Wettbewerbslogo vor. Für die übrigen Wettbewerbe zeigen wir die Flagge, bis ein verifiziertes eigenes Ligaemblem verfügbar ist. Mannschaften ohne verifiziertes Vereinslogo behalten das neutrale Schild. Das betrifft insbesondere Spielgemeinschaften, Auswahlteams und Vereine aus weiteren WSE-Ländern. Das Bild der SG Darmstadt im deutschen Verzeichnis liefert derzeit HTTP 404.
