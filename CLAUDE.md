# QutîyaXeri – Projektstand

Web-App für unseren gemeinnützigen Verein: Spendenboxen (bei Mitgliedern zu Hause und in Läden) auf einer Karte verwalten, Leerungen planen, Vorstand per E-Mail erinnern.
Ausführlicher Auftrag: siehe `PLAN.md`.

**Name:** In der Oberfläche heißt die App **QutîyaXeri** (mit î). Für alles Technische (Paket, Supabase-Projekt, Dateinamen, Datenbank, Domains) nur ASCII-Kleinbuchstaben: **`qutiyaxeri`**. „Spendenbox“ bleibt als normales Wort für die Boxen selbst.

## Stack
- Node.js + Express, Frontend HTML/CSS/JS, Oberfläche auf Deutsch und Türkisch (Sprachwahl)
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
- Pro Vorstandsmitglied schaltet der Admin auf der Benutzer-Seite ein/aus (Standard an): „Alle Boxen sehen“ (aus = nur eigene), „Akquise“, „Bericht“. Admins sehen immer alles.

## Stand
- [x] Phase 1 Grundgerüst (Express 5, statisches Frontend in `public/`, `/api/health`)
- [x] Phase 2 Supabase + RLS (angelegt als `spendenboxen`, Umbenennung in `qutiyaxeri` im Dashboard durch Nutzer, Free-Plan; 16 Rechte-Tests per SQL bestanden, Security-Advisor ohne Befund)
  - erster Admin angelegt (19.11.2026), Sign-up im Dashboard ausgeschaltet (per Test bestätigt)
  - Windows: PowerShell blockiert `npm` (Execution Policy) → `npm.cmd ...` benutzen
- [x] Phase 3 Login + Rollen (Login, Passwort vergessen, Pflicht-Passwortwechsel, Profil, Benutzerverwaltung für Admin; `npm run test:rechte` 30/30 bestanden, Browser-Test Handy + Desktop)
  - offen (manuell): Supabase → Authentication → URL Configuration: `http://localhost:3100/passwort` als Redirect-URL eintragen (später auch die Hostinger-Adresse), sonst führt der „Passwort vergessen“-Link ins Leere. Supabase-Standard-Mailversand ist stark begrenzt → später eigenes SMTP in Supabase eintragen.
- [x] Phase 4 Boxen verwalten (Liste mit Suche/Filter/Sortierung, Anlegen/Bearbeiten, Karte mit verschiebbarem Pin, Adresssuche über Server-Proxy, Zuweisung; `npm run test:rechte` 45/45, Browser-Test Handy + Desktop)
- [x] Phase 5 Leerungen + Notizen („Jetzt geleert“, anderes Datum + Anmerkung, Historie, Rückgängig 24 h, Notizen mit Haken „Problem“, erledigt/wieder öffnen; `npm run test:rechte` 64/64, Browser-Test Handy + Desktop, Admin- und Vorstandssicht)
- [x] Phase 6 Dashboard (Zähler überfällig/diese Woche/in Ordnung → Box-Liste gefiltert, nächste 5 Leerungen mit „Nur meine“ und Google-Maps-Link, Karte aller aktiven Boxen in Ampelfarben + goldener Ring bei Problem, offene Probleme: Admin alle, Vorstand eigene; `npm run test:rechte` 70/70, Browser-Test Handy + Desktop)
- [~] Phase 7 E-Mail-Erinnerung (Mo 7:00): fertig gebaut und mit Probelauf getestet (`npm run test:rechte` 87/87). Echter Versand (SMTP-Daten in .env, `--test-an=`) erst GANZ AM ENDE nach dem lokalen Test, so mit Nutzer vereinbart. Bis dahin nicht nach SMTP fragen.
- [x] Phase 7b Änderungsprotokoll-Seite + PWA (`/protokoll` nur Admin mit Filtern Bereich/Box/Wer/Von/Bis; Verlauf auf der Box-Seite; Manifest, Symbole, Service Worker, Offline-Seite; `npm run test:rechte` 108/108). Service Worker im eingebauten Claude-Browser nicht registrierbar (Umgebung) – in echtem Chrome/Firefox/Handy prüfen.
- [x] Sprachwahl Deutsch/Türkçe (Kopf, Anmeldeseite, Profil; pro Benutzer in `profiles.language`; Montags-Mail in der Sprache des Empfängers; `npm run test:rechte` 109/109; alle Seiten auf Türkisch im Browser geprüft)
- [ ] Phase 7c Optional: QR-Code-Druckseite
- [x] Phase 7d Datenschutz (`/datenschutz` aus `content/datenschutz.md`, Einwilligung an der Box + Warnung + Listenfilter, Druckformular `/einwilligung` DE/TR, Anonymisierung 12 Monate nach Einziehen per pg_cron, Auskunft als JSON für Box und Benutzer, Unterschrift mit dem Finger am Handy, Vereinsdaten im Profil (Admin); `npm run test:rechte` 141/141, Browser-Test Vorstand Handy + Desktop). Offen beim Verein: Platzhalter in `content/*.md` ersetzen, türkischen Formulartext prüfen lassen.
- [x] Phase 7e Archiv: Archivieren/Löschen/Wieder aktivieren (Box-Seite unten „Archivieren oder löschen …“, nur Admin, Auswahl + Sicherheitsabfrage; Liste `/boxen?archiv=1`; `retired_at` per Trigger; Anonymisierung siehe 7d).
- [x] Phase 7f Akquise (`/akquise` Liste mit Status-Chips/„Nur meine“/Suche, `/standort?neu|id=` Formular mit Adresse/Link/Karte, Vorstand schlägt vor und wird zuständig, „In Box umwandeln“ für Admin bei „Zugesagt“, Rauten auf der Übersichtskarte an/aus, fällige Kontakte in der Montags-Mail; abgelehnte nach 12 Monaten anonymisiert; `npm run test:rechte` 161/161, Browser-Test Vorstand). Türkischer Menüname „Yeni yerler“.
- [x] Phase 7g Bericht (`/bericht`, Admin + Vorstand lesend; Jahr oder eigener Zeitraum; Kennzahlen, Boxen nach Art/Ort, Pünktlichkeit, Leerungen pro Person, Akquise, neu/eingezogen, Karte, Leerungen pro Box; Drucken/PDF und CSV für Excel; `npm run test:rechte` 172/172, Browser-Test Desktop)
- [x] Rechte pro Benutzer (Schalter auf der Benutzer-Seite, Datenbank prüft mit; `npm run test:rechte` 184/184, Browser-Test mit eingeschränktem Test-Vorstand)
- [x] Rechtsklick-Menü auf der Übersichtskarte (Pin: Jetzt geleert + Rückgängig, anderer Tag, Problem/Notiz, Route, Anrufen, Box öffnen; Raute: Öffnen, Route; freie Stelle: Neue Box hier (Admin), Neuen Standort hier (Akquise-Recht), Hineinzoomen; Handy langes Drücken = Leiste unten; Tastatur Umschalt+F10/Kontextmenü-Taste; `npm run test:rechte` 194/194, Browser-Test Vorstand Desktop + Handy; Admin-Punkte nur per Code/Test geprüft)
- [ ] Phase 7h Dankeschön-Erinnerung
- [ ] Phase 8 Testdaten + Rechte-Test
- [ ] Phase 9 Hostinger-Anleitung
- [ ] Später: WhatsApp, CSV-Export, Excel-Import

## Befehle
- `npm install` – Abhängigkeiten installieren
- `npm run dev` – Server mit Auto-Neustart, http://localhost:3100
- `npm start` – Server normal starten
- `QutiyaXeri-starten.bat` (Doppelklick) – Server unabhängig von Claude starten, öffnet den Browser; Fenster schließen = Server aus
- `npm run create-admin -- --email x@y.de --name "Name"` – ersten Admin einmalig anlegen (braucht Secret Key in .env)
- `npm run test:rechte` – automatischer Rechte-Test (startet Server auf Port 3199, legt Testkonten an und löscht sie wieder; Einträge im Änderungsprotokoll bleiben)
- `npm run demo -- anlegen` / `npm run demo -- loeschen` – Test-Vorstand `test-vorstand@qutiyaxeri.test` + 8 Demo-Boxen (Code `DEMO-…`, Köln); Zugang in `TESTZUGANG.txt` (gitignored)
- `npm run notify -- --dry-run` – Montags-Erinnerung nur anzeigen
- `npm run notify -- --test-an=adresse@…` – alle Mails nur an diese Adresse (Betreff „[TEST für …]“), zählt nicht als Wochenversand
- `npm run notify` – echter Versand (einmal pro Woche, Sperre über Tabelle `mail_runs`); `--erzwingen` sendet trotzdem

## Struktur
- `src/server.js` – Express-Server: Sicherheits-Header/CSP, `/config.js` (URL + öffentlicher Key), API unter `/api`, liefert `public/` aus (ohne `.html`-Endung erreichbar)
- `src/auth.js` – `requireUser` (prüft Bearer-Token, lädt Profil, `req.db` = Client im Namen des Nutzers → RLS + Protokoll mit Urheber), `requireAdmin`
- `src/supabase.js` – `adminClient` (service_role, nur Auth-Verwaltung) und `userClient(token)`
- `src/routes/admin-users.js` – `POST /api/admin/users`, `PATCH /api/admin/users/:id`, `POST /api/admin/users/:id/startpasswort`; Deaktivieren = Auth-Sperre (ban) + `active=false`
- `src/routes/geocode.js` – `GET /api/geocode/plz?plz=` (Ort zur PLZ: PLZ-Mittelpunkt suchen, dann Rückwärtssuche zoom 10, sonst kommt oft nur der Ortsteil) und `GET /api/geocode/vorschlag?q=&ort=&plz=&lat=&lng=` (Vorschläge beim Tippen über Photon/komoot, weil Nominatim Autocomplete verbietet; gefiltert auf getippte Wörter und Ort, gleiche PLZ zuerst) und `GET /api/geocode/link?url=` (Google-Maps-Link oder „lat, lng“ → Name, Position, Adresse per Nominatim reverse; folgt nur Weiterleitungen zu Google-Hosts aus fester Liste, lädt keine Seiteninhalte; share.google-Links landen in der Google-Suche und liefern nur den Namen) und `GET /api/geocode?q=` (nur angemeldet): Proxy zu Nominatim mit User-Agent `qutiyaxeri/0.1` (optional Kontakt über `GEOCODE_CONTACT` in .env), max. 1 Anfrage/s, Cache, nur Deutschland; Adress-Treffer zuerst, Treffer < 60 m zusammengefasst
- `public/` – Frontend ohne Build: Seiten `login`, `passwort`, `index`, `boxen`, `box` (`?neu` oder `?id=`), `profil`, `benutzer`, `datenschutz` (Platzhalter); `js/core.js` = gemeinsame Funktionen (`anmeldungPruefen`, `rahmen`, `api`, `fehlertext`, `faelligkeit`, `datum`, `adresse`)
- Boxen werden direkt aus dem Browser per Supabase gelesen/geschrieben (RLS + Guard-Trigger schützen). Vorstand: Code und Zuständigkeit im Formular gesperrt und nicht mitgesendet.
- Benutzer-Seite: Suchfeld (Name, E-Mail, Telefon), kompakte Namensliste; Details (Kontakt, Rechte-Schalter, Rolle, Erinnerungen, Deaktivieren, Startpasswort, Auskunft) per Pfeil aufklappbar (`.person-zeile` mit `aria-expanded`), bleiben nach Änderungen offen.
- Box-Liste: Filter stehen in der Adresszeile (`?faellig=…&person=…`), bleiben beim Zurückgehen erhalten. Eingezogene Boxen stehen im Archiv (`?archiv=1`, Link unter der Liste).
- Übersicht (`index` + `js/start.js`), Stil „Standortsuche“: Desktop = Liste links (420px, eigene Scrollleiste, Kopf mit Suche, Standort-Knopf, Filter-Chips Alle/Überfällig/Diese Woche/In Ordnung/Mit Problem, „Nur meine“) + Karte rechts in voller Höhe (`body.seite-uebersicht`); Handy = Karte oben (46vh), Liste darunter, Auswahl-Kärtchen unten auf der Karte. Karte in normalen OSM-Farben (Graufilter auf Wunsch des Nutzers entfernt), Pins `.ue-pin` (Tropfen in Statusfarbe mit Münzschlitz, „!“ bei Problem, ausgewählt = größer + Ring), Gruppen per Leaflet.markercluster (`/vendor/markercluster`, Ring rot/bernstein wenn darin Fälliges). Liste ↔ Karte gekoppelt. „Route“ = Google-Maps-Navigation. Standort-Knopf sortiert nach Entfernung. Kartengröße per ResizeObserver (sonst lädt Leaflet nur einen Teil der Kacheln).
- Rechtsklick-Menü Übersichtskarte: `js/karten-menue.js` (`menueOeffnen` mit `role="menu"`, Pfeile/Home/End/Esc, schließt bei Klick daneben/Kartenbewegung/Fensterwechsel; Handy oder Touch → `.karten-menue.unten`; `fensterOeffnen` = `<dialog>` mit Feldern, Auswertung über submit; `hinweisZeigen` = Meldung oben auf der Karte mit „Rückgängig“). Anbindung in `start.js`: `contextmenu` nur auf dem Kartenelement abgefangen (Liste behält Browser-Menü), `m.on('contextmenu')` an Pins/Rauten, `karte.on('contextmenu')` freie Stelle, `clustercontextmenu` → Hineinzoomen, eigener keydown für Umschalt+F10/Kontextmenü-Taste (sonst kommt per Tastatur nicht immer ein contextmenu-Ereignis). Langes Drücken: Android liefert `contextmenu` selbst, iOS über Leaflets Standard `tapHold`. Nach dem Eintragen `boxNeuLaden(id)` (Zeile aus `boxes_overview`, Pin/Liste/Zähler/Zusammenfassung neu). Eintragen nur Admin oder Zuständiger, sonst ausgegraut mit Hinweis.
- `js/eintragen.js` (ohne Imports, im Rechte-Test geladen): `heute()`, `leerungSpeichern`, `leerungZuruecknehmen`, `notizSpeichern` → `{ ok, art, text, error }` (23505 = schon eingetragen, 23514/42501 = Datenbanktext). Genutzt von Box-Seite und Karte.
- `/box?neu&lat=&lng=` und `/standort?neu&lat=&lng=`: Pin gesetzt, Adresse per `/api/geocode/link?url=lat,lng` vorausgefüllt (Name bleibt leer; nur Koordinaten in Deutschland). Code dafür steht jeweils am Dateiende (sonst TDZ bei `letztePlz`).
- Box-Seite (`?id=`): oben Leerungen + Notizen (`js/box-aktivitaet.js`), darunter „Angaben zur Box“. Offene Probleme stehen auch im Seitenkopf.
- Hausnummer eigenes Feld/Spalte `boxes.house_number` (Migration `hausnummer`, View neu angelegt). Anzeige über `adresse()` in core.js.
- `js/adresse-teilen.js`: `adresseTeilen()` zerlegt „Straße Nr, PLZ Ort“ (auch mehrzeilig, PLZ zuerst, mit Stadtteil, ohne PLZ); `strasseTeilen()`. Mehrzeiliges Einfügen in einzeilige Felder: Text selbst aus `clipboardData` lesen, sonst verschluckt der Browser die Zeilenumbrüche.
- Box-Formular: Feld „Komplette Adresse oder Google-Maps-Link einfügen“ (Beispiel Max-Muster-Straße 29 A, 50667 Köln); Adresse ins Straßenfeld einfügen wird ebenfalls aufgeteilt. Links nur mit Google-Kennung (`!1s0x…`) lassen sich nicht auflösen → Meldung „Adresse als Text einfügen“.
- Adresssuche: Nominatim ist zeitweise sehr langsam (>10 s) → Ausweichsuche über Photon für `/api/geocode` und `/api/geocode/plz` (PLZ-Ersatz liefert evtl. nur Ortsteil, wird nicht gecacht, Feld `quelle: 'photon'`).
- Box-Formular: Feld „Google-Maps-Link einfügen“ (Einfügen oder „Übernehmen“) füllt Name (nur wenn leer), Art = Laden (nur neue Box), PLZ/Ort/Straße und Pin.
- Adresse: Reihenfolge PLZ → Ort → Straße. 5 Ziffern PLZ → Ort wird ausgefüllt, Karte springt hin; Beim Tippen der Straße Vorschlagsliste (ab 3 Zeichen, Pfeiltasten/Enter/Esc); Vorschlag mit Hausnummer setzt PLZ, Ort und Pin direkt, nur Straße → Hausnummer ergänzen. Straße/Ort verlassen (change) → automatische Kartensuche.
- Kein Feld „Gastgeber oder Laden“ mehr (Name der Box + Art des Standorts reichen); `host_name` ist in der DB optional und bleibt leer.
- Neue Box: Code-Vorschlag `BOX-###` (höchste Nummer + 1). Adresse geändert und nicht gesucht → beim Speichern automatisch suchen.
- ACHTUNG Supabase: Bei Mehrfach-Insert werden fehlende Felder `null` statt Standardwert → immer alle Pflichtfelder mitsenden.
- Bibliotheken kommen aus node_modules unter `/vendor/...` (kein CDN, keine Google Fonts → DSGVO)
- `supabase/migrations/` – SQL-Migrationen
- `src/notify.js` – Montags-Erinnerung: `mailsBauen()` (rein, getestet), `erinnerungSenden()` (service_role liest Daten, Nodemailer sendet), `zeitplanStarten()` (nur wenn `ERINNERUNG_ZEITPLAN=an` in .env: Montag ab 7:00 Berlin, holt nach wenn Server um 7 Uhr aus war). Vorstand: eigene fällige Boxen (überfällig + bis Sonntag); Admin: nur Übersicht (alle fälligen, „niemand zugewiesen“, offene Probleme). Keine Mail, wenn nichts anliegt. Läuft der Versand komplett schief, wird der `mail_runs`-Eintrag wieder freigegeben.
- `public/protokoll.html` + `js/protokoll.js` (Seite, 50 Einträge je Abschnitt, Tages-Überschriften, Filter in der Adresszeile) und `js/protokoll-text.js` (`eintragBeschreiben`/`eintragElement`: audit_log → deutscher Satz + geänderte Felder alt → neu; auch für den Verlauf auf der Box-Seite). Box-Filter: `or(and(table_name.eq.boxes,record_id.eq.ID),new_data->>box_id.eq.ID,old_data->>box_id.eq.ID)`. Gelöschte Urheber = „Gelöschtes Konto“, `changed_by` null = „System“ (Skripte).
- PWA: `public/manifest.webmanifest` (Server liefert als `application/manifest+json`), `public/sw.js` (Server: `Cache-Control: no-cache`; `/vendor` + `/icons` aus Speicher, eigene Seiten/CSS/JS zuerst Netz, `/api`, `/config.js`, Supabase und Kacheln nie gespeichert; bei größeren Änderungen `VERSION` erhöhen), `public/offline.html`, Symbole in `public/icons/` aus `node scripts/icons.js` (eigener PNG-Encoder, kein Paket). Registrierung in `core.js`.
- Sprache: `js/i18n.js` (`t('Deutscher Text {x}', {x})`, `tn(n, eins, viele)`, `sprache`, `locale`) + `js/i18n-tr.js` (Wörterbuch, Schlüssel = deutscher Originaltext). Bei Türkisch übersetzt ein MutationObserver alle festen Texte und Attribute (placeholder, aria-label, title, alt) automatisch, auch später eingefügte; Texte mit Werten im Code immer über `t()` mit Platzhaltern. Nutzerinhalte mit `translate="no"` schützen. Neue Texte → Eintrag in `i18n-tr.js` ergänzen. Fehlende finden: `localStorage.setItem('qx-i18n-debug','1')`, dann `qxFehlend()` in der Konsole. ACHTUNG: nur schreiben, wenn sich der Text ändert (gleiche Wörter wie „Profil“ → sonst Endlosschleife, Seite bleibt leer). Sprache: `localStorage` `qx-sprache`; `anmeldungPruefen` übernimmt `profiles.language`. Server-/Datenbank-Meldungen werden im Browser über das Wörterbuch übersetzt (`fehlertext`, `api`). Mails: `TEXTE.de/tr` in `src/notify.js`.
- `scripts/` – create-admin, test-rechte, notify, demo, icons
- Datenschutz: Texte in `content/` (`datenschutz.md`, `einwilligung.md`, optional `*.tr.md`), Verein ändert sie ohne Programmieren. `src/markdown.js` (eigener kleiner Umwandler: Überschriften, Absätze, einfache Zeilenumbrüche, Listen, fett/kursiv, nur http/https/mailto-Links, HTML wird entschärft, `[Platzhalter]` gelb markiert). `GET /api/inhalt/:name?sprache=` (öffentlich, nur `datenschutz`/`einwilligung`, fällt auf Deutsch zurück). `public/datenschutz.html` lädt ohne core.js (kein Login nötig).
- Einwilligung: Spalten `boxes.consent_given/consent_date/consent_note` (Datum nicht in der Zukunft → 23514). Fehlt sie bei aktiver Box: Warnung oben auf der Box-Seite, „Einwilligung fehlt“ in der Liste, Filter `?einwilligung=1`. `/einwilligung?id=` = Druckformular (Sprache des Formulars wählbar, Beschriftungen in `js/einwilligung.js`).
- Anonymisierung: `private.boxen_anonymisieren(stichtag)` (pg_cron-Job `qutiyaxeri-anonymisieren` täglich 3:15 UTC). Eingezogen seit ≥ 12 Monaten: host_name/host_phone/notes/consent_note weg; Privat/Sonstiges zusätzlich Titel → „Anonymisiert (CODE)“, Straße leer, Nr. weg, Position auf 2 Nachkommastellen; Läden behalten Name/Adresse. Dieselben Felder werden aus `audit_log` (old_data/new_data der Box) entfernt. `anonymized_at` setzt nur das System (Guard). Notizen und Leerungs-Anmerkungen bleiben unverändert.
- Vereinsdaten (Stammdaten): Tabelle `verein` (genau eine Zeile, `einzeln`-Spalte erzwingt das; Name, Anschrift, Vertreten durch, E-Mail, Telefon, Webseite, Register, Datenschutz-E-Mail, Mail-Anbieter, Aufsichtsbehörde, Stand). Lesen alle aktiven Benutzer, ändern nur Admin, Audit-Trigger. Pflege: Profil-Seite, Bereich „Vereinsdaten“ (nur Admin). `/api/inhalt` liest sie per service_role und ersetzt passende `[Platzhalter]` im HTML (Zuordnung `PLATZHALTER` in `src/routes/inhalt.js`, deutsch + türkisch; E-Mails als mailto-Link, Werte entschärft). Für Dankesbrief/Jahresbericht später dieselbe Tabelle nutzen.
- Unterschrift am Handy: Tabelle `consent_signatures` (eine pro Box, `box_id` = Schlüssel; PNG als data-URL ≤ 300 KB, Name, Ort, Text-HTML und Sprache des unterschriebenen Textes). Lesen/Schreiben nur Admin + Zuständiger (Boxen sieht jeder Vorstand, Unterschriften nicht). `created_by`/`signed_at` setzt die Datenbank. Eigenes Protokoll-Trigger ohne Bild und Text. Seite `/einwilligung?id=`: Bereich „Am Handy unterschreiben“ (Canvas, Pointer-Events, `touch-action: none`, Bild auf max. 800 px verkleinert) → speichert Unterschrift und setzt an der Box Einwilligung + Datum + Vermerk. Danach zeigt das Formular den gespeicherten Text, Sprache gesperrt, Unterschrift wird mit gedruckt. Anonymisierung löscht die Unterschrift mit.
- Akquise: Tabelle `prospects` (Status `angefragt|zugesagt|abgelehnt|spaeter`, `next_contact`, `assigned_to`, `box_id` = daraus entstandene Box). RLS: lesen alle aktiven; anlegen Admin oder Vorstand nur mit `assigned_to = sich selbst`; ändern Admin oder Zuständiger; löschen nur Admin. Guard `prospects_guard`: `created_by` setzt die DB, Vorstand ändert weder Zuständigkeit noch `box_id`. Audit-Trigger. Embed des Namens: `profiles!prospects_assigned_to_fkey` (zwei FKs auf profiles). Seiten `public/akquise.html` + `js/akquise.js`, `public/standort.html` + `js/standort.js`, gemeinsame Texte `js/akquise-text.js` (`istOffen`, `kontaktInfo`, `statusText`). „In Box umwandeln“ = `/box?neu&akquise=ID` (box.js füllt Name, Art, Telefon, Adresse, Position, Ansprechpartner in Hinweise, Zuständig) und setzt nach dem Speichern `box_id` + Status „zugesagt“. Übersichtskarte: Schalter in der Legende (`#akquiseZeigen`, `localStorage qx-akquise-karte`), offene Einträge mit Position als Raute (`.ue-akquise-pin`). Mail: `mailsBauen({ kontakte })` – Kontakte bis Sonntag (angefragt/später), eigene Mail auch nur für Kontakte, Admin-Übersicht mit allen. Datenschutz: `private.akquise_anonymisieren()` (abgelehnt + 12 Monate unverändert) läuft im selben pg_cron-Job wie die Boxen.
- Navigation: Übersicht, Boxen, Akquise, (Admin: Benutzer, Protokoll), Bericht, Profil, Abmelden. Auf dem Handy (`.nur-gross` versteckt) fehlen unten „Bericht“ und „Abmelden“: Bericht über Boxen-Liste (Link unten) und Profil, Abmelden auf der Profil-Seite. Kopf am Computer: 900–1259 px Menü mit Symbol über Text und ohne Namen, 1260–1599 px enger, ab 1600 normal (mit allen 8 Admin-Punkten gemessen).
- Formularfelder: `.feld` hat `align-content: start`, sonst rutschen Felder nach unten, wenn das Nachbarfeld einen Hinweistext hat.
- Bericht: `public/bericht.html` + `js/bericht.js` (lädt Boxen, Akquise, Profile, Vereinsname einmal; Leerungen bis „bis“ seitenweise je 1000) und `js/bericht-rechnen.js` (rein, im Rechte-Test geprüft: `berichtRechnen`, `monatePlus` wie Postgres, `csvZelle`/`csvZeilen` mit Semikolon, BOM, Formel-Schutz). Pünktlich = Leerung spätestens am Fälligkeitstag (vorige Leerung bzw. `placed_at` + aktueller `interval_months`). Aktiv am Tag X = `placed_at` ≤ X und kein `retired_at` ≤ X. Leerungen ohne `emptied_by` = „Ohne Person (z. B. Import)“. Balken ohne Inline-Style über Klassen `.balken.b0`–`.b100`. Druck: A4, Karte auf eigener Seite.
- Rechte pro Benutzer: Spalten `profiles.darf_alle_boxen/darf_akquise/darf_bericht` (Standard true). Nur Admin ändert (Guard `profiles_guard` → 42501; PATCH `/api/admin/users/:id` nimmt sie an). Datenbank: `private.sieht_alle_boxen()` (Admin oder Recht) in den Select-Policies von `boxes`, `emptyings`, `box_notes` – sonst nur eigene Boxen (`assigned_to`) bzw. `is_box_assignee`; `private.darf_akquise()` in Select/Insert/Update von `prospects`. Bericht ist nur in der Oberfläche gesperrt (liest ohnehin nur sichtbare Boxen). Frontend: `darf(profil, 'alle_boxen'|'akquise'|'bericht')` in core.js, `anmeldungPruefen({ recht })` leitet sonst zur Übersicht; Menü, Bericht-Links (Boxen-Liste, Profil) und Akquise-Schalter auf der Karte werden ausgeblendet. Benutzer-Seite: Kasten „Was darf … sehen?“ in den Details, Marke „eingeschränkt“ in der Namensliste. Montags-Mail: ohne Akquise-Recht keine Kontakte.
- Auskunft: `GET /api/export/box/:id` und `/api/export/benutzer/:id` (nur Admin, liest mit `req.db`), JSON als Download; Knöpfe auf der Box-Seite (Einwilligungsbereich) und in den Benutzer-Details. Frontend: `herunterladen(pfad)` in core.js.

## Gestaltung
- Schrift Atkinson Hyperlegible Next (selbst gehostet, gut lesbar auch für Ältere), Farben Petrol `#1f5c55`, Tinte `#17302c`, Messing `#c4912f` (nur Akzent), Papier `#eef3f0`.
- Markenzeichen: Münzschlitz (`.schlitz`); einzige Animation: Münze fällt beim Login in den Schlitz.
- Handy: Navigation unten (Daumen), ab 900px oben im Kopf. Große Bildschirme: Grundschrift wächst (ab 1400px 106,25 %, ab 1800px 112,5 %), deshalb Größen möglichst in rem. Menü oben 1.12rem. Übersicht-Leiste `clamp(27rem, 30vw, 36rem)`. Listen mit Trennlinien statt Kartenstapel.
- CSP erlaubt keine Inline-Skripte/-Styles: kein `style="..."`, kein `<script>` im HTML. `img-src` erlaubt `tile.openstreetmap.org` (Kartenkacheln). Referrer-Policy `strict-origin-when-cross-origin`, weil OSM-Kacheln einen Referer verlangen.
- Karte: Leaflet 1.9 aus node_modules, Pin als `L.divIcon` (`.pin`: Petrol mit Messingkern). Ampelfarben rot/orange/grün immer zusammen mit Text.

## Datenbank-Hinweise
- Hilfsfunktionen im Schema `private` (nicht per API erreichbar): `is_admin()`, `is_active_user()`, `is_box_assignee(box_id)`.
- Neue Auth-Benutzer → Profil automatisch per Trigger (immer erst als `vorstand`). ACHTUNG: `auth.admin.createUser()` setzt app_metadata erst nach dem Insert, der Trigger sieht die Rolle nicht. Admin-Rolle daher danach serverseitig per `profiles.update({ role })` setzen (so in create-admin und im künftigen Admin-Endpunkt).
- Guard-Trigger: Vorstand darf Rolle/Status/E-Mail, Box-Code/Zuständigkeit/Status und Notiz-Inhalte nicht ändern.
- View `boxes_overview` (security_invoker): `next_due_at`, `due_status` (`ueberfaellig` | `diese_woche` | `spaeter` | `eingezogen`), `open_problems`. Ändern sich Spalten von `boxes`, View neu anlegen.
- Bei jeder neuen Tabelle: RLS an, `revoke all ... from anon`, `revoke truncate ... from authenticated`, ggf. Audit-Trigger.
- Deaktivierte Benutzer (`profiles.active = false`) sehen nichts mehr.
- `boxes.retired_at`: setzt Trigger `boxes_archiv_datum` beim Wechsel auf „eingezogen“, leert ihn bei „aktiv“, nicht von Hand änderbar. Endgültiges Löschen nur Admin (RLS), Leerungen/Notizen per Cascade weg, Protokoll bleibt.
- Rückfragen: `<dialog>` in box.js (`frage()`), Wahl über das submit-Ereignis auswerten, NICHT über `close` (verspätetes close schließt sonst die nächste Frage).
- Leerungen: höchstens eine pro Box und Tag (Unique-Index → 23505), Datum nicht in der Zukunft / nicht vor `placed_at` (Trigger `emptyings_check` → 23514), Vorstand nur bei aktiven Boxen. `emptied_by` bzw. `author_id` setzt bei Nicht-Admins immer die Datenbank.
- Zurücknehmen: Zuständiger darf eigene Leerung/Notiz 24 h nach dem Eintragen (`created_at`) löschen, Admin immer.

## Notizen
- Standard-Port ist 3100, weil Port 3000 auf diesem PC von einer anderen App belegt ist.
- Design-Skill „UI UX Pro Max“ ist global installiert (`~/.claude/skills/ui-ux-pro-max`, plus Begleit-Skills design, design-system, ui-styling, brand, banner-design, slides). Für UI-Arbeit nutzen; Aufruf z. B. `python ~/.claude/skills/ui-ux-pro-max/scripts/search.py "<suche>" --design-system`.
- Offizielle Anthropic-Skills (github.com/anthropics/skills, Stand e4bb5d9) global unter `~/.claude/skills`: u. a. frontend-design, webapp-testing (Playwright-Tests der App), mcp-builder, theme-factory.
