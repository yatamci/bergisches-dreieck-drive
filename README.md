# Bergisches Dreieck Drive

Ein browserbasiertes Open-World-Fahrspiel durch **Wuppertal, Remscheid und Solingen**.

Die Straßen, Gebäudegrundrisse, Parks, Gewässer, Bahnlinien und viele Bäume/Laternen werden zur Laufzeit aus **OpenStreetMap** geladen. Dadurch ist grundsätzlich jede in OSM erfasste Straße befahrbar und jedes erfasste Gebäude als 3D-Körper vorhanden. Fassaden, Fenster, Dächer, Fahrzeuge und Menschen werden prozedural erzeugt. Es sind keine Google-Street-View-Fotos und keine fotorealistischen Originalfassaden.

## Enthalten

- Start in Wuppertal, Remscheid oder Solingen
- Freies Fahren ohne unsichtbare Stadtgrenzen
- Streaming in 700-m-Kacheln
- Priorisierung nach Blick-/Fahrtrichtung und Geschwindigkeit
- Entladen weit entfernter Kacheln
- Browser-Cache für bereits geladene OSM-Kacheln
- Offline-Ersatzstadt, falls Overpass vorübergehend nicht erreichbar ist
- Gebäudekollisionen
- KI-Verkehr auf echten Straßenverläufen
- Fußgänger auf Gehwegen
- Tag/Nacht, Regen, Scheinwerfer und nasse Fahrbahn
- Drei Kameras, Minimap, Straßenname und Geschwindigkeitsanzeige
- Touch-Steuerung
- Synthetisierte Geräusche: Motor, Wind, Regen, Hupen, Stimmengewirr, Hunde, Sirenen, Vögel und Kollisionen
- Ultra-Grafik mit bis zu 2× Device Pixel Ratio, Antialiasing und Soft Shadows
- Automatische Leistungsanpassung, falls ein Gerät die Ultra-Einstellung nicht flüssig schafft

## Steuerung

| Taste | Funktion |
|---|---|
| W/A/S/D oder Pfeile | Fahren und Lenken |
| Leertaste | Handbremse / Drift |
| C | Kamera wechseln |
| H | Hupe |
| R | Auto auf Straße zurücksetzen |
| M | Ton an/aus |
| N | Tag/Nacht |

Mit gedrückter Maustaste kann die Kamera seitlich gedreht werden.

## Lokal starten

Voraussetzung: Node.js 20 oder neuer.

```bash
npm install
npm run dev
```

Danach die von Vite angezeigte lokale Adresse öffnen.

## Tests und Produktions-Build

```bash
npm test
npm run build
npm run preview
```

## Auf GitHub und Vercel deployen

1. Den Inhalt dieses Ordners in ein neues GitHub-Repository hochladen.
2. In Vercel **Add New → Project** wählen und das Repository importieren.
3. Vercel erkennt Vite automatisch.
4. Build Command: `npm run build`
5. Output Directory: `dist`
6. Deploy klicken.

`node_modules` und `dist` müssen nicht mit hochgeladen werden; sie stehen in `.gitignore`.

## Wichtige technische Grenzen

- Die Qualität der Karte hängt von OpenStreetMap ab. Fehlende oder veraltete OSM-Daten erscheinen entsprechend im Spiel.
- Gebäudehöhen kommen aus OSM-Tags, wenn vorhanden. Sonst wird eine plausible Höhe generiert.
- Es gibt keine echten Fassadenfotos, Schaufenstertexte oder Innenräume.
- Höhenunterschiede der bergischen Topografie sind in dieser Version noch nicht als echtes Geländemodell umgesetzt; die Stadt ist fahrphysikalisch eben.
- Overpass ist ein öffentlicher Dienst mit Limits. Für viele gleichzeitige Spieler sollte langfristig ein eigener OSM-Tile-/Overpass-Cache oder vorverarbeitete Stadt-Kacheln auf einem CDN verwendet werden.
- Kein Spiel kann ehrlich „100 % bugfrei auf jedem Gerät“ garantiert werden. Diese Version enthält deshalb Fallbacks, Fehlerabfang, Kontext-Wiederherstellung, Tests und automatische Qualitätsanpassung.

## Daten und Lizenz

Kartendaten: © OpenStreetMap-Mitwirkende, ODbL. Die Attribution im Startmenü sollte erhalten bleiben.

Der eigene Spielcode kann frei weiterentwickelt werden. Für eine öffentliche Veröffentlichung sollten zusätzlich eine eigene Lizenzdatei und ein Impressum/Datenschutzhinweis ergänzt werden, falls später Accounts, Analytics oder Online-Multiplayer hinzukommen.
