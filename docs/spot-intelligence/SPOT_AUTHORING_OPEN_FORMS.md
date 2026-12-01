# Offene Spotpflege: Kategorie, Angebot und Geltungsbereich

Status: implementierte Vorschau, FAST_PR. Gemeinsame Implementierung in Admin und Owner; keine Schema-, Modell- oder Suchänderung.

## Bedienung

Eine direkte Liste führt zu gemeinsamen Spotangaben oder einem tatsächlich vorhandenen Angebot. Das gewählte Angebot zeigt seine Fragen, Preise, Verfügbarkeit und zugeordneten Bereiche in einem offenen Formular. Es gibt keine verschachtelten Merkmale-/Preis-/Zeit-Tabs und keine künstliche Begrenzung auf vier Fragen.

Die Kategorie schlägt Leistungen vor. Weitere Leistungen lassen sich im vollständigen Angebotskatalog suchen. Der tatsächliche Angebotstyp entscheidet über die Fragen: Ein Museumscafé benötigt Café-Angaben. Ein bestehendes Angebot wird beim Kategorie-Wechsel weder gelöscht noch umgedeutet.

## Eingabe und Bedeutung

- Gemeinsam: Identität, Adresse, Kontakt, Spottyp, Öffnungs- und Sonderzeiten, allgemeine Preise/Zahlung, Regeln, Atmosphäre und Ausstattung. Autorisierte alte Angaben bleiben auch ausserhalb aktueller Kategorievorschläge erreichbar.
- Angebot: Tätigkeit/Thema, Zielgruppe, Anforderungen, gegebenenfalls Speisen/Getränke, Sport oder Übernachtung, eigener Preis und eigene Verfügbarkeit.
- Bereich: tatsächliche Lage, Zugang und physische Eigenschaften. Drinnen/draussen kann direkt am Angebot zugeordnet werden. Ein Bereich mit eigenen Daten bleibt erhalten und kann mehreren Angeboten zugeordnet sein.
- Private Feier: Verpflegungsfragen erst nach ausdrücklichem Ergänzen oder bei bereits gespeicherten Verpflegungsangaben. Das Einblenden bestätigt keine Verpflegung. Keine Geburtstagsfragen als Standard für jedes Museum.
- Getränkeangebot: keine vollständige Mahlzeit voraussetzen. Ein separates Essensangebot wird gesondert angelegt.
- Historische strukturierte Angaben, unbekannte Antworten, freie Notizen und zeitlich bedingte Angaben bleiben am ursprünglichen Geltungsbereich bearbeitbar.

Unbekannt ist weder Nein noch nicht relevant. Preis-Altersgruppen beweisen keine Zutrittsgrenze. Ein ab-Preis beweist keine Obergrenze. Haupteingang und WC am Spot beweisen keine Zugänglichkeit jedes Bereichs. Öffnungszeiten werden nur nach ausdrücklicher Aktion auf ein konkretes Angebot übernommen; vorhandene Angebotszeiten werden dabei nicht überschrieben. Neue Küche und Spezialitäten werden direkt am Angebot gepflegt, ohne parallele leere Allgemeinformulare. Bestehende allgemeine Angaben behalten ihren Editor. Allgemeine Küchenangaben werden nur nach ausdrücklicher Zuordnung in den Angebotsentwurf übernommen.

## Drei konkrete Beispiele

Diese Profile sind synthetische UI-Testdaten; sie belegen keine tatsächlichen Eigenschaften der genannten Betriebe.

| Profil | Direkte Angebote | Passende Eingaben |
| --- | --- | --- |
| Restaurant | Mittagessen, Abendessen, optional Café/Bistro | Küche, Gerichte, Ernährungsoptionen, Service, Reservation; Preis und Zeit pro Leistung |
| Museum | Sammlung, Museumscafé | Sammlung: Thema, Publikum, Eintritt, Dauer. Café: Getränke, Speisen und Service. Zugang bleibt beim tatsächlichen Bereich. |
| Ropolino als Spielpark-Beispiel | Freies Spielen, Kindergeburtstag, Bistro | Spielen: Alter/Teilnahme. Feier: Aktivität, Zielgruppe, Gruppengrösse, Buchung; Verpflegung gezielt ergänzen. Bistro: Café-Fragen. |

## Speichern und Sicherheit

Die bestehenden autorisierten append-only RPCs bleiben unverändert. Keine automatische Datenmigration, Neuanlage von Produktionsprofilen oder Neubewertung von Spots. Erst ein validierter und öffentlich bestätigter Readback des Angebotsprofils schliesst das Speichern ab. Schreibfehler und abweichender Readback behalten den Entwurf. Gemeinsame Entwürfe blockieren den Wechsel zu anderen Formularen; Angebotsentwürfe bleiben beim Wechsel zwischen Angeboten erhalten. Der Wechsel zu gemeinsamen Angaben verlangt zuerst Speichern oder bewusstes Verwerfen des Angebotsentwurfs.

## Frage-Inventar

Dies ist das vollständige bestehende strukturierte Inventar, kein zusätzlicher Pflichtfragebogen. Die Matrix in question-matrix.ts gruppiert relevante Fragen nach Leistung. Bestehende Angaben haben unabhängig von neuen Vorschlägen Vorrang und behalten ihre bisherigen Scope-Grenzen. Seltene abweichende Regeln können bewusst ergänzt werden.

| Schlüssel | Frage | Zulässige gespeicherte Bereiche |
| --- | --- | --- |
| stay.check_in | Check-in ab | OFFER |
| stay.check_out | Check-out bis | OFFER |
| stay.minimum_booking_age | Mindestalter der buchenden Person | OFFER |
| stay.minimum_nights | Mindestaufenthalt | OFFER |
| stay.maximum_occupancy | Maximale Belegung | OFFER, AREA |
| stay.room_type | Zimmer- oder Unterkunftsart | OFFER, AREA |
| stay.meal_inclusion | Enthaltene Verpflegung | OFFER |
| participation.audience | Wer kann dieses Angebot nutzen? | OFFER |
| experience.activity | Was kann man hier machen? | OFFER |
| experience.theme | Themen, Tiere oder Sammlungen | OFFER |
| participation.format | Selbstständig, geführt oder betreut? | OFFER |
| participation.group_access | Einzeln oder als Gruppe anmelden? | OFFER |
| participation.subscription | Mitgliedschaft oder Abo nötig? | OFFER |
| participation.language | Verfügbare Sprachen | OFFER |
| participation.age_suitability | Empfohlene Altersgruppen (keine Zutrittsgrenze) | OFFER |
| participation.prerequisite | Voraussetzungen und nötige Begleitung | OFFER |
| participation.permission | Zutrittsregeln und Ausnahmen | SPOT, OFFER, AREA |
| participation.entry_mode | Ticket nötig oder unabhängig zugänglich? | OFFER, AREA |
| participation.booking | Reservation, Anmeldung oder Vorbestellung | OFFER, AREA |
| participation.consumption_obligation | Mindestkonsumation oder Bestellpflicht | OFFER |
| food.cuisine | Küche | OFFER |
| food.dish | Gerichte und Spezialitäten | OFFER |
| food.diet | Vegetarische und vegane Angebote | OFFER |
| food.option | Allergene und Anpassungsmöglichkeiten | OFFER |
| food.meal_extent | Vollständige Mahlzeit oder nur Snacks? | OFFER |
| food.drink | Getränke einschließlich alkoholfreier Auswahl | OFFER |
| condition.children | Kinderangebote, Kindermenü und Betreuung | OFFER, AREA |
| offer.service | Bedienung oder Selbstbedienung | OFFER |
| offer.capacity | Kapazität / maximale Teilnehmerzahl | OFFER, AREA |
| time.duration | Typische Dauer | OFFER |
| route.length | Weglänge | OFFER, AREA |
| condition.terrain | Wegbeschaffenheit und Steigungen | OFFER, AREA |
| sport.level | Für welche Erfahrungsstufen geeignet? | OFFER |
| sport.equipment | Benötigte Ausrüstung | OFFER |
| sport.rental | Ausrüstung vor Ort ausleihbar? | OFFER |
| sport.registration | Erstregistrierung erforderlich? | OFFER |
| sport.induction | Sicherheitseinweisung erforderlich? | OFFER |
| participation.minimum_age | Mindestalter für dieses Angebot | OFFER |
| amenity.shower | Duschen vorhanden? | SPOT, AREA |
| participation.accessibility | Zugänglichkeit und Einschränkungen | SPOT, OFFER, AREA |
| location.setting | Lage und Umgebung | SPOT, AREA |
| location.view | Was sieht man tatsächlich von hier? | AREA |
| location.waterbody | Welches Gewässer liegt hier? | AREA |
| atmosphere.character | Atmosphäre | AREA |
| atmosphere.noise | Geräuschpegel | AREA |
| atmosphere.music | Hintergrundmusik, Live-Musik oder DJ | OFFER, AREA |
| atmosphere.privacy | Privatsphäre / separat nutzbar | AREA |
| atmosphere.conversation | Bedingungen für Gespräche | AREA |
| offer.shade | Schatten verfügbar? | AREA |
| condition.weather_protection | Überdacht / vor Regen geschützt? | AREA |
| offer.temperature | Heizung und Kühlung | AREA |
| offer.feature | Besondere Ausstattung | SPOT, OFFER, AREA |
| offer.usage | Sitzen, Stehen und Nutzungsmöglichkeiten | AREA |
| amenity.toilet | WC vorhanden? | SPOT, AREA |
| amenity.changing_table | Wickeltisch vorhanden? | SPOT, AREA |
| amenity.high_chair | Kinderhochstuhl vorhanden? | AREA |
| amenity.playground | Spielplatz vorhanden? | AREA |
| amenity.rest_seating | Ruhe- und Sitzmöglichkeiten? | AREA |
| amenity.stroller | Mit Kinderwagen zugänglich? | AREA |
| amenity.step_free | Stufenlos zugänglich? | AREA |
| amenity.parking | Parkplätze vorhanden? | SPOT |
| travel.mode | Anreise, Eingang und Treffpunkt | SPOT |

## Prüfung und Grenzen

Vertragsprüfungen sichern alle vorhandenen Frage-Schlüssel und ursprünglichen Geltungsbereiche, Preis-/Zeit-/Bereichserhaltung und die Angebotsmatrix. Browserprüfungen verwenden synthetische RPC-Transporte im echten Owner- und Admin-Frontend, einschliesslich 320/390/1280 Pixel, Fehlern und Zugriffssperren. Das ersetzt keinen Live-End-to-End-Nachweis mit NukNuk und real gepflegten Spots.

## Eigene Antworten

Auswahlfragen mit einem Textvertrag bieten direkt ein Feld „Eigene Antwort“. Die Übernahme ergänzt den Angebotsentwurf am konkreten Frage-Schlüssel, nicht eine allgemeine Notiz. Erst das abschliessende Speichern schreibt den Entwurf. Noch nicht übernommene Texte blockieren Speichern und Navigation, damit sie nicht unbemerkt verloren gehen. Bei Einzelantworten ersetzt die bewusste Übernahme die bisherige allgemeine Antwort; zeitliche Ausnahmen bleiben erhalten. Mehrfachantworten werden ergänzt. Eigene Zugangsregeln ersetzen die allgemeinen Alternativen dieser Frage.

Eigene Angebote lassen sich über die Angebotssuche benennen und als OTHER anlegen. Ihr Name erzeugt keine zusätzlich erfundenen Eigenschaften. Die konkrete Tätigkeit wird separat bestätigt. Themen und Spezialitäten behalten ihre freien Texteingaben; auch Preiszwecke können individuell formuliert werden.

Gemeinsame Mitbringen-Regeln unterstützen CONDITIONAL mit Originaltext. Haustierhinweise können ohne pauschale Freigabe oder Verbot bei UNKNOWN verbleiben. Zahlen, Boolesche Angaben und Uhrzeiten behalten ihre strengen Verträge. Die Länge richtet sich nach dem bestehenden Vertrag, ohne neue Datenbankfelder.

Die Bibliothekar-Sprachlogik bleibt unverändert: unterstützte Begriffe können zugeordnet werden, unbekannte Texte und Einschränkungen sind keine automatisch bestätigten Treffer. Diese Erweiterung sammelt weder neue Trainingsdaten noch fügt sie ungeprüfte Synonyme hinzu.

### Freie Küchenrichtungen bei gemeinsamen Angaben

Die gemeinsamen Felder „Küchenrichtungen“ und „Spezialitäten“ bieten ebenfalls direkt eine eigene Antwort. Vor der Übernahme bestätigt die pflegende Person, für welche Essensangebote die Antwort gilt. Die ursprünglichen Enum-Angaben bleiben erhalten; der Originaltext wird als `food.cuisine` beziehungsweise `food.dish` im bestehenden `experience.profile` des gewählten Angebots gespeichert. Es gibt keinen zweiten Speicherweg und keine automatische Synonymfreigabe. Ohne vorhandenes Essensangebot muss dessen Neuanlage ausdrücklich bestätigt werden; Preise, Zeiten und weitere Eigenschaften werden nicht erfunden.

Noch nicht übernommene Texte bleiben auch beim Verwerfen einer daneben bearbeiteten allgemeinen Auswahl erhalten. Übernehmen ergänzt den Angebotsentwurf; erst „Angebotsangaben speichern“ publiziert über den bestehenden berechtigten Writer mit Readback. Browserprüfungen decken Admin (390/1280 Pixel), Owner, ausdrückliche Mehrfachzuordnung und Neuanlage ab, mit synthetischen Transporten statt Änderungen an echten Spots.
