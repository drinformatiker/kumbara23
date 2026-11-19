# Auftrag an Claude Code: Spendenbox-App (gemeinnütziger Verein)

Bitte setze dieses Projekt Schritt für Schritt um. Nach jeder Phase: lokal testen, CLAUDE.md aktualisieren, Git-Commit. Frag mich, bevor du etwas tust, das Geld kostet oder nicht rückgängig zu machen ist.

## Ziel
Unser Verein hat 30–100 Spendenboxen bei Vereinsmitgliedern zu Hause und in Läden (z. B. Supermärkte). Die App soll alle Boxen auf einer Karte zeigen, Leerungstermine berechnen, Boxen Vorstandsmitgliedern zuweisen und wöchentlich per E-Mail erinnern, welche Boxen fällig sind.

## Entscheidungen (fest)
- **Sprache der Oberfläche:** Deutsch
- **Backend:** Node.js + Express (läuft lokal und später auf Hostinger Node.js-Webhosting)
- **Frontend:** schlichtes HTML/CSS/JS (oder Vite-Build), von Express als statische Dateien ausgeliefert, mobilfreundlich
- **Datenbank & Login:** Supabase, **neues Projekt in Frankfurt (eu-central-1)**, über den Supabase-Connector anlegen (vorher Kosten mit mir bestätigen)
- **Login:** E-Mail + Passwort. Es gibt **keine Registrierung**: kein „Jetzt registrieren“-Button, kein Sign-up-Formular, und in Supabase Auth ist „Allow new users to sign up“ ausgeschaltet. **Nur der Admin kann neue Benutzer anlegen.**
- **Karte:** Leaflet + OpenStreetMap (kostenlos, kein API-Schlüssel)
- **Adresse → Koordinaten:** Nominatim (OSM), beim Speichern einer Box, mit Möglichkeit, den Pin manuell zu verschieben
- **Benachrichtigung:** Phase 1 E-Mail (Nodemailer über SMTP, z. B. Hostinger-Postfach). WhatsApp später über CallMeBot (jeder Empfänger aktiviert es einmal selbst).
- **Beträge:** werden NICHT erfasst, nur Leerungsdatum.

## Rollen
- **Admin:** sieht und bearbeitet alles, legt Boxen an/löscht sie, legt als Einziger neue Benutzer an, vergibt Rollen.
- **Vorstand:** sieht alle Boxen, darf aber nur die ihm zugewiesenen Boxen bearbeiten und als geleert markieren.

## Datenmodell (Vorschlag)
- `profiles`: id (= auth.users.id), full_name, email, phone, role (`admin` | `vorstand`), notify_email (bool), whatsapp_phone, whatsapp_apikey (später)
- `boxes`: id, code (z. B. „BOX-017“), title, location_type (`privat` | `laden` | `sonstiges`), host_name (Gastgeber oder Ladenname), host_phone, street, zip, city, lat, lng, placed_at (Abstelldatum), interval_months (Standard 3), assigned_to (→ profiles), status (`aktiv` | `eingezogen`), notes, created_at
- `emptyings`: id, box_id, emptied_at, emptied_by (→ profiles), note
- `box_notes`: id, box_id, author_id (→ profiles), text, is_problem (bool), resolved (bool), created_at – für Hinweise und Probleme (z. B. „Box beschädigt“, „Laden will Box zurückgeben“)
- `audit_log`: id, table_name, record_id, action (`insert` | `update` | `delete`), changed_by (→ profiles), changed_at, old_data (jsonb), new_data (jsonb) – wird per **Datenbank-Trigger** automatisch befüllt, nicht von der App
- View `boxes_overview`: Box + letzte Leerung + **nächste Fälligkeit** = (letzte Leerung, sonst Abstelldatum) + interval_months + Status „überfällig / diese Woche / später“

## Row Level Security (von Anfang an)
- RLS auf ALLEN Tabellen aktiv. Hilfsfunktion `is_admin()` (security definer).
- `profiles`: angemeldete Nutzer lesen alle Profile (für Namen); jeder ändert nur sein eigenes Profil, aber NICHT seine Rolle; Admin darf alles.
- `boxes`: angemeldete Nutzer lesen; Insert/Delete nur Admin; Update nur Admin oder `assigned_to = auth.uid()`.
- `emptyings`: angemeldete Nutzer lesen; Insert nur Admin oder zugewiesene Person der Box; Update/Delete nur Admin.
- `box_notes`: angemeldete Nutzer lesen; Insert durch Admin oder zugewiesene Person; als erledigt markieren durch Admin oder zugewiesene Person; Löschen nur Admin.
- `audit_log`: **nur Admin liest**; niemand darf über die App schreiben, ändern oder löschen (nur die Trigger schreiben, per security definer).
- Nicht angemeldet: kein Zugriff auf irgendetwas.
- Der `service_role`-Schlüssel wird NUR serverseitig (Mail-Job) benutzt, nie im Browser.
- Nach dem Anlegen `get_advisors` (Security) laufen lassen und Warnungen beheben.

## Seiten
1. **Login** (nur E-Mail + Passwort + „Passwort vergessen“, keine Registrierung)
2. **Dashboard:** Karte mit allen aktiven Boxen (Farbe nach Status: rot überfällig, orange diese Woche, grün ok), daneben die **nächsten 5 fälligen Leerungen** (Name, Adresse, zuständige Person, Datum, Google-Maps-Link)
3. **Boxen-Liste:** Suche + Filter (Standorttyp, zuständige Person, Status, Stadt), Sortierung nach Fälligkeit
4. **Box-Detail / Bearbeiten:** alle Felder, kleine Karte mit verschiebbarem Pin, Leerungs-Historie, Button „Jetzt geleert“, **Notizen** (mit Haken „Problem“; offene Probleme werden in Liste und Dashboard mit Warnsymbol angezeigt, Admin sieht sie gesammelt auf dem Dashboard)
5. **Benutzer (nur Admin):** neuen Benutzer anlegen (Name, E-Mail, Telefon, Rolle, Startpasswort), Rolle ändern, Benutzer deaktivieren, Benachrichtigung an/aus.
   - Technisch: Das Anlegen läuft über einen **Express-Endpunkt** (z. B. `POST /api/admin/users`), der zuerst prüft, ob der angemeldete Nutzer Admin ist, und dann mit dem `service_role`-Key `auth.admin.createUser()` aufruft und das Profil anlegt. Nicht-Admins bekommen 403.
   - Der neue Benutzer muss beim ersten Login sein Startpasswort ändern.
   - Der **erste Admin** wird einmalig per Skript angelegt (`npm run create-admin`).
6. **Mein Profil:** Name, Telefon, E-Mail-Benachrichtigung an/aus
7. **Änderungsprotokoll (nur Admin):** Liste aller Änderungen (wer, wann, was, vorher → nachher), filterbar nach Box, Person und Zeitraum. Zusätzlich auf jeder Box-Detailseite der Verlauf dieser Box (für Admin).

## Pflicht: Änderungsprotokoll
- Trigger auf `boxes`, `emptyings`, `box_notes` und `profiles` schreiben jede Änderung in `audit_log` (inkl. `auth.uid()` als changed_by).
- Das Protokoll ist nicht änderbar und nicht löschbar über die App.

## PWA (App aufs Handy)
- `manifest.json` mit Name „Spendenboxen“, Icon, Theme-Farbe; Service Worker für schnelles Laden.
- „Zum Startbildschirm hinzufügen“ auf Android und iPhone testen.
- Alle Seiten zuerst fürs Handy gestalten (große Buttons, „Jetzt geleert“ gut erreichbar).

## Archiv statt Löschen
- Boxen werden nicht gelöscht, sondern auf Status `eingezogen` gesetzt (mit `removed_at` und Grund).
- Eingezogene Boxen verschwinden von Karte, Dashboard und Erinnerungen, bleiben aber unter **„Archiv“** mit kompletter Historie (Leerungen, Notizen, Protokoll) sichtbar.
- Admin kann eine Box aus dem Archiv wieder aktivieren (z. B. neuer Standort beim selben Laden).
- Echtes Löschen nur durch Admin und nur mit Sicherheitsabfrage.

## Neue Standorte gewinnen (Akquise)
- Tabelle `prospects`: id, name (Laden/Person), location_type, Ansprechpartner, Telefon, Adresse, lat, lng, status (`angefragt` | `zugesagt` | `abgelehnt` | `später nochmal`), zuständig (→ profiles), nächster Kontakt (Datum), Notiz, created_at.
- Seite **„Akquise“**: Liste + optional eigene Farbe/Symbol auf der Karte (an-/abschaltbar).
- Button **„In Box umwandeln“** bei Status `zugesagt`: übernimmt Name, Adresse und Koordinaten in eine neue Box.
- Fällige „nächster Kontakt“-Termine erscheinen in der Montags-Mail der zuständigen Person.
- RLS wie bei Boxen; Änderungen kommen ins Änderungsprotokoll.

## Jahresbericht
- Seite **„Bericht“** (Admin, Vorstand lesend): Zeitraum wählbar (Standard: Kalenderjahr).
- Inhalt: Anzahl aktive Boxen (nach Standorttyp, nach Stadt), neue und eingezogene Boxen, Anzahl Leerungen gesamt und pro Box, pünktlich vs. überfällig geleert, Leerungen pro Vorstandsmitglied, Akquise (angefragt/zugesagt/abgelehnt), Karte aller Standorte.
- Export als **PDF** (Druckansicht) und **Excel/CSV**. Keine Beträge.

## Dankeschön an Gastgeber
- Feld in `boxes`: `last_thanked_at`.
- Einmal im Jahr (Datum in den Einstellungen wählbar, z. B. Ramadan oder Jahresende) erinnert die App den Admin per Mail: Liste aller aktiven Gastgeber/Läden, die seit über 12 Monaten keinen Dank bekommen haben.
- Button „Dank erledigt“ pro Box oder für alle auf einmal.
- Druckvorlage für einen kurzen Dankesbrief mit Vereinslogo (Text in `content/dankesbrief.md` änderbar).

## Datenschutz (DSGVO)
- **Datenschutzseite** `/datenschutz`, ohne Login erreichbar und auf der Login-Seite verlinkt. Der Text kommt aus der Datei `content/datenschutz.md`, damit der Verein ihn ohne Programmieren ändern kann. Claude Code legt eine Vorlage mit Platzhaltern an (siehe unten). Den endgültigen Text liefert der Verein.
- **Einwilligung der Gastgeber:** Felder in `boxes`: `consent_given` (bool), `consent_date`, `consent_note` (z. B. „mündlich“, „unterschrieben, liegt im Ordner“). Ist keine Einwilligung eingetragen, zeigt die App eine Warnung an der Box.
- **Vorlage Einwilligungsformular** als druckbare Seite (Name, Adresse, Telefon, Zweck, Unterschrift, Hinweis auf Widerruf).
- **Löschfrist:** Wird eine Box auf „eingezogen“ gesetzt, werden Gastgeber-Name und Telefon nach 12 Monaten automatisch anonymisiert. Leerungs-Historie und Protokoll bleiben ohne Personendaten erhalten.
- **Datenexport für Betroffene:** Der Admin kann alle Daten zu einem Gastgeber oder Benutzer als Datei herunterladen (Auskunftsrecht).
- **Datensparsamkeit:** nur Pflichtfelder Name + Adresse; Telefon optional.

### Vorlage-Gliederung `content/datenschutz.md` (Platzhalter in [eckigen Klammern])
1. Verantwortlicher: [Vereinsname, Anschrift, vertreten durch Vorstand, E-Mail]
2. Zweck: Verwaltung der Spendenbox-Standorte und Planung der Leerungen
3. Welche Daten: Name, Adresse, Telefon (optional) der Gastgeber/Läden; Name, E-Mail, Telefon der Vorstandsmitglieder; Änderungsprotokoll
4. Rechtsgrundlage: [Einwilligung (Art. 6 Abs. 1 lit. a DSGVO) bzw. berechtigtes Interesse des Vereins (lit. f) – vom Verein prüfen lassen]
5. Empfänger / Dienstleister: Supabase (Datenbank, Server Frankfurt), Hostinger (Hosting), [E-Mail-Anbieter]; OpenStreetMap/Nominatim (Adresse wird zur Kartenposition umgerechnet)
6. Speicherdauer: solange die Box steht, danach Anonymisierung nach 12 Monaten
7. Rechte: Auskunft, Berichtigung, Löschung, Widerruf, Beschwerde bei der Datenschutzaufsicht [Bundesland]
8. Kontakt für Datenschutzfragen: [E-Mail]

## Optional: QR-Codes (kein Muss)
- Admin kann pro Box (oder für alle) eine Druckseite mit QR-Codes erzeugen. Der Code enthält nur den Link zur Box-Seite, keine Daten.
- Scannen öffnet die Box-Seite (Login nötig) → „Jetzt geleert“.
- Die App funktioniert vollständig auch ohne QR-Codes.

## Wöchentliche Erinnerung
- Jeden Montag 7:00 Uhr (Europe/Berlin): Job ermittelt alle Boxen, die bis Sonntag fällig oder überfällig sind.
- Jede zuständige Person bekommt eine Mail mit IHREN Boxen; der Admin bekommt eine Gesamtübersicht.
- Pro Box: Name, Gastgeber/Laden, Adresse, Fälligkeitsdatum, Link `https://www.google.com/maps/search/?api=1&query=<lat>,<lng>`
- Lokal: Skript `npm run notify` zum manuellen Testen (mit Option `--dry-run`, die nur ausgibt statt zu senden).
- Auf Hostinger: per Cron-Job im hPanel oder `node-cron` in der App, je nachdem was dort zuverlässig läuft.

## Git & Sicherheit
- `git init` am Anfang, `.gitignore` mit `node_modules/`, `.env`, `.env.*`, Logs.
- `.env.example` mit allen Variablennamen ohne echte Werte (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL).
- Niemals Schlüssel oder Passwörter committen. Vor jedem Commit prüfen.
- Datenbank-Änderungen als Migrationen im Ordner `supabase/migrations/` ablegen.
- Nach jeder funktionierenden Phase ein Commit mit klarer Nachricht.

## Phasen
1. **Grundgerüst:** Repo, Express-Server, .gitignore, .env.example, CLAUDE.md → Commit
2. **Supabase:** Projekt in Frankfurt anlegen, Tabellen + View + RLS + **Audit-Trigger** als Migration, Advisors prüfen, ersten Admin anlegen → Commit
3. **Login + Rollen** im Frontend → Commit
4. **Boxen verwalten** (Liste, Anlegen, Bearbeiten, Geocoding, Zuweisung) → Commit
5. **Leerungen + Notizen** (Button „Jetzt geleert“, Historie, Fälligkeitsberechnung, Notizen/Probleme) → Commit
6. **Dashboard** mit Karte + Top-5 → Commit
7. **E-Mail-Erinnerung** (dry-run, dann echter Versand an Testadresse; offene Probleme in der Admin-Mail mit auflisten) → Commit
7b. **Änderungsprotokoll-Seite + PWA** → Commit
7c. **Optional: QR-Code-Druckseite** → Commit
7d. **Datenschutz** (Seite + Vorlage, Einwilligungsfelder + Warnung, Formular zum Drucken, Anonymisierung, Datenexport) → Commit
7e. **Archiv** → Commit
7f. **Akquise** (Liste, Karte, „In Box umwandeln“, Erinnerung) → Commit
7g. **Jahresbericht** (PDF + Excel/CSV) → Commit
7h. **Dankeschön-Erinnerung** + Dankesbrief-Vorlage → Commit
8. **Testdaten & Test:** 5–10 Beispielboxen, Rechte mit Admin- und Vorstand-Testkonto prüfen (darf Vorstand fremde Box ändern? → muss scheitern; kann Vorstand Benutzer anlegen? → muss scheitern; funktioniert Sign-up direkt über die Supabase-API? → muss scheitern; kann Vorstand das Änderungsprotokoll lesen oder ändern? → muss scheitern; erscheint jede Änderung im Protokoll? → muss klappen) → Commit
9. **Deployment-Anleitung Hostinger** in README (Node-Version, Startbefehl, Umgebungsvariablen, Cron) → Commit
10. **Später:** WhatsApp über CallMeBot, CSV-Export, Import bestehender Boxen aus Excel

## Offene Punkte (bitte mich fragen, wenn du dort ankommst)
- Endgültiger Text der Datenschutzerklärung (Vereinsdaten, Rechtsgrundlage)
- Auftragsverarbeitungsverträge (AVV) mit Supabase und Hostinger abschließen (macht der Verein im jeweiligen Kundenkonto)
- Absender-Mailadresse und SMTP-Zugangsdaten (Hostinger)
- Wer ist der erste Admin (E-Mail)?
- Gibt es eine bestehende Liste der Boxen (Excel) zum Importieren?
