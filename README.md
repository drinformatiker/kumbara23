<p align="center">
  <img src="docs/bilder/banner.svg" alt="QutîyaXeri – Spendenboxen auf der Karte verwalten" width="100%">
</p>

<p align="center">
  <b>Die App für Vereine mit Spendenboxen.</b><br>
  Alle Boxen auf einer Karte, Leerungen im Blick, der Vorstand wird erinnert.<br>
  <sub>🇩🇪 Deutsch · 🇹🇷 Türkçe · 📱 aufs Handy installierbar</sub>
</p>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-Express_5-1f5c55?logo=nodedotjs&logoColor=white">
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Postgres_+_RLS-1f5c55?logo=supabase&logoColor=white">
  <img alt="Leaflet" src="https://img.shields.io/badge/Karte-Leaflet_+_OpenStreetMap-1f5c55?logo=leaflet&logoColor=white">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-installierbar-c4912f">
  <img alt="DSGVO" src="https://img.shields.io/badge/DSGVO-ohne_CDN,_EU--Server-c4912f">
</p>

---

<p align="center">
  <img src="docs/bilder/uebersicht.svg" alt="Übersicht: Liste und Karte mit Rechtsklick-Menü" width="78%">
  &nbsp;
  <img src="docs/bilder/handy.svg" alt="Handy-Ansicht" width="19%">
</p>

## Was die App kann

| | |
|---|---|
| 🗺️ **Karte** | Jede Box als Pin in Ampelfarbe: überfällig, diese Woche, in Ordnung. Rechtsklick oder langes Drücken → „Jetzt geleert“. |
| 🪙 **Leerungen** | Mit einem Tipp eintragen, 24 Stunden rückgängig machen, Verlauf pro Box. |
| ⚠️ **Probleme** | Als Notiz mit Haken „Problem“ melden, bis jemand sie erledigt. |
| ✉️ **Erinnerung** | Jeden Montag eine Mail: Welche Boxen sind diese Woche dran? |
| 📍 **Akquise** | Neue Standorte sammeln, nachfassen, mit einem Klick zur Box machen. |
| 💛 **Dankeschön** | Einmal im Jahr erinnern, Dankesbriefe für alle Gastgeber drucken. |
| 📊 **Bericht** | Jahresbericht als PDF oder für Excel. |
| 🔒 **Datenschutz** | Einwilligung per Unterschrift am Handy, automatische Löschung, Änderungsprotokoll. |

<p align="center">
  <img src="docs/bilder/dankesbrief.svg" alt="Gedruckter Dankesbrief" width="200">
</p>

## Rollen

- **Admin**: legt Boxen und Benutzer an, sieht alles.
- **Vorstand**: sieht die Boxen und trägt bei den eigenen Leerungen, Probleme und den Dank ein.
- Keine offene Registrierung: Nur der Admin legt Konten an.

## Schnellstart

```bash
npm install
cp .env.example .env      # Supabase- und Mail-Zugangsdaten eintragen
npm run dev               # http://localhost:3100
```

Datenbank: Die Migrationen in `supabase/migrations/` der Reihe nach in ein Supabase-Projekt (Region Frankfurt) einspielen, dann einmalig den ersten Admin anlegen:

```bash
npm run create-admin -- --email name@verein.de --name "Vorname Nachname"
```

Ausprobieren mit erfundenen Daten: `npm run demo -- anlegen` legt einen Test-Vorstand und 8 Demo-Boxen in Köln an.

<details>
<summary><b>Weitere Befehle</b></summary>

| Befehl | Wozu |
|---|---|
| `npm run test:rechte` | Automatischer Test aller Rechte (Admin, Vorstand, gesperrte Konten) |
| `npm run notify -- --dry-run` | Montags-Mail nur anzeigen, nichts senden |
| `npm run notify -- --dank --dry-run` | Jährliche Dank-Erinnerung anzeigen |
| `npm run demo -- loeschen` | Demo-Daten wieder entfernen |

</details>

---

<p align="center">
  <sub>Die Bilder oben sind Skizzen mit erfundenen Demo-Daten. · Kartendaten © OpenStreetMap-Mitwirkende</sub>
</p>
