# Spendenbox-App – Projektstand

Web-App für unseren gemeinnützigen Verein: Spendenboxen (bei Mitgliedern zu Hause und in Läden) auf einer Karte verwalten, Leerungen planen, Vorstand per E-Mail erinnern.
Ausführlicher Auftrag: siehe `PLAN.md`.

## Stack
- Node.js + Express, Frontend HTML/CSS/JS, Oberfläche auf Deutsch
- Supabase (Frankfurt, eu-central-1): Postgres, Auth (E-Mail + Passwort, keine Registrierung, nur Admin legt Benutzer an), RLS auf allen Tabellen
- Karte: Leaflet + OpenStreetMap, Geocoding: Nominatim
- Mails: Nodemailer über SMTP (Hostinger); WhatsApp (CallMeBot) später
- Hosting: zuerst lokal, später Hostinger Node.js-Webhosting

## Regeln
- Keine Schlüssel/Passwörter im Repo. Alles in `.env` (steht in .gitignore), Vorlage in `.env.example`.
- `service_role`-Key nur serverseitig.
- DB-Änderungen nur als Migration in `supabase/migrations/`.
- Änderungsprotokoll ist Pflicht: Trigger auf boxes, emptyings, box_notes, profiles → audit_log (nur Admin liest, niemand ändert).
- Probleme werden als Notiz mit Haken „Problem“ erfasst (Tabelle box_notes).
- PWA: App muss aufs Handy installierbar sein, mobil zuerst gestalten.
- QR-Codes sind optional, die App muss ohne sie voll funktionieren.
- Nach jeder funktionierenden Phase: testen → diese Datei aktualisieren → Commit.
- Vor kostenpflichtigen oder nicht umkehrbaren Aktionen den Nutzer fragen.

## Rollen
- admin: alles; NUR der Admin legt neue Benutzer an (Express-Endpunkt mit Admin-Prüfung + service_role)
- KEINE Registrierung: kein Sign-up-Button, Supabase-Sign-up deaktiviert
- vorstand: alle Boxen sehen, nur eigene (assigned_to) bearbeiten und als geleert markieren

## Stand
- [x] Phase 1 Grundgerüst (Express 5, statisches Frontend in `public/`, `/api/health`)
- [ ] Phase 2 Supabase + RLS
- [ ] Phase 3 Login + Rollen
- [ ] Phase 4 Boxen verwalten
- [ ] Phase 5 Leerungen
- [ ] Phase 6 Dashboard (Karte + Top 5)
- [ ] Phase 7 E-Mail-Erinnerung (Mo 7:00)
- [ ] Phase 7b Änderungsprotokoll-Seite + PWA
- [ ] Phase 7c Optional: QR-Code-Druckseite
- [ ] Phase 7d Datenschutz (Seite, Einwilligung, Anonymisierung, Export)
- [ ] Phase 7e Archiv (eingezogen statt löschen)
- [ ] Phase 7f Akquise neuer Standorte
- [ ] Phase 7g Jahresbericht (PDF + Excel/CSV)
- [ ] Phase 7h Dankeschön-Erinnerung
- [ ] Phase 8 Testdaten + Rechte-Test
- [ ] Phase 9 Hostinger-Anleitung
- [ ] Später: WhatsApp, CSV-Export, Excel-Import

## Befehle
- `npm install` – Abhängigkeiten installieren
- `npm run dev` – Server mit Auto-Neustart, http://localhost:3100
- `npm start` – Server normal starten
- (folgt: `npm run create-admin`, `npm run notify -- --dry-run`)

## Struktur
- `src/server.js` – Express-Server (API unter `/api`, liefert `public/` aus)
- `public/` – Frontend (HTML/CSS/JS)
- `supabase/migrations/` – SQL-Migrationen

## Notizen
- Standard-Port ist 3100, weil Port 3000 auf diesem PC von einer anderen App belegt ist.
- Design-Skill „UI UX Pro Max“ ist global installiert (`~/.claude/skills/ui-ux-pro-max`, plus Begleit-Skills design, design-system, ui-styling, brand, banner-design, slides). Für UI-Arbeit nutzen; Aufruf z. B. `python ~/.claude/skills/ui-ux-pro-max/scripts/search.py "<suche>" --design-system`.
