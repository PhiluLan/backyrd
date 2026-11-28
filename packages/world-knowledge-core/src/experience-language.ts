import { SPOT_TYPE_CATALOG, OFFER_CATALOG, AREA_CATALOG } from "./spot-catalog.js";
import { EXPERIENCE_LANGUAGE_ALIASES } from "./experience-language-aliases.js";
export { EXPERIENCE_LANGUAGE_ALIASES, type ExperienceLanguageAlias } from "./experience-language-aliases.js";
/** Finite product concepts, not a German-language parser. Exact labels only;
 * whole prose, substring similarity and model confidence are never truth. */
export const librarianTerm = (text: string): string => text.normalize("NFKC").trim().toLocaleLowerCase("de-CH").replace(/\s+/gu, " ");
/** Boundary normalization of established catalogue values. A recommendation
 * and an obligation are different modes, not synonyms of spontaneous access. */
export type ExperienceBookingMode = "NOT_REQUIRED" | "RECOMMENDED" | "REQUIRED" | "CONDITIONAL";
const bookingLabels: Readonly<Record<ExperienceBookingMode, readonly string[]>> = {
    NOT_REQUIRED: ["NOT_REQUIRED", "Nicht erforderlich", "Keine Reservation nötig", "Keine Reservierung nötig", "Ohne Reservation", "Ohne Reservierung", "Ohne Buchung", "Keine Reservation möglich", "not required", "no reservation required", "walk-in", "walk in", "walk_in", "spontaneous", "Spontan", "sans réservation"],
    RECOMMENDED: ["RECOMMENDED", "Empfohlen", "Reservation empfohlen", "Reservierung empfohlen", "Buchung empfohlen", "reservation recommended", "booking recommended", "réservation conseillée"],
    REQUIRED: ["REQUIRED", "Erforderlich", "Reservation erforderlich", "Reservierung erforderlich", "Buchung erforderlich", "Anmeldung erforderlich", "booking_required", "reservation required", "booking required", "réservation obligatoire"],
    CONDITIONAL: ["CONDITIONAL", "Bedingt", "bedingt erforderlich", "conditional"],
};
const bookingByLabel = new Map(Object.entries(bookingLabels).flatMap(([mode, labels]) => labels.map(label => [librarianTerm(label), mode as ExperienceBookingMode] as const)));
export const experienceBookingMode = (value: unknown): ExperienceBookingMode | null => {
    if (typeof value !== "string") return null;
    const direct = bookingByLabel.get(librarianTerm(value));
    if (direct) return direct;
    const concept = librarianConcept(value);
    return concept === "spontaneous" ? "NOT_REQUIRED" : concept === "booking_required" ? "REQUIRED" : null;
};
export type LibrarianConcept = {
    readonly id: string;
    readonly labels: readonly string[];
};
const concepts: readonly LibrarianConcept[] = [
    { id: "ceramics_course", labels: ["Töpferkurs", "Keramikkurs", "Töpfern lernen"] },
    { id: "cooking_course", labels: ["Kochkurs", "Kochen lernen"] },
    { id: "billiards", labels: ["Billard", "Billard spielen", "Billiard"] },
    { id: "play", labels: ["playing"] },
    { id: "birthday_party", labels: ["Geburtstagsfeier", "Geburtstagsfest", "Geburtstag feiern"] },
    { id: "children_birthday", labels: ["Kindergeburtstag", "Kindergeburtstag feiern", "Kindergeburtstagsfeier"] },
    { id: "children_party", labels: ["Kinderparty feiern"] },
    { id: "individual_registration", labels: ["Einzelanmeldung möglich", "Einzelanmeldung"] },
    { id: "group_registration_only", labels: ["Nur Gruppenanmeldung"] },
    { id: "no_membership_required", labels: ["Ohne Mitgliedschaft oder Abo", "Ohne Mitgliedschaft", "Kein Abo erforderlich"] },
    { id: "membership_required", labels: ["Mitgliedschaft oder Abo erforderlich", "Mitgliedschaft erforderlich"] },
    { id: "beginner", labels: ["Anfänger", "Anfänger geeignet", "Keine Vorkenntnisse"] },
    { id: "advanced", labels: ["Fortgeschrittene"] },
    { id: "all_levels", labels: ["Alle Erfahrungsstufen"] },
    { id: "warm_water", labels: ["Warmes Wasser", "Warmwasser"] },
    { id: "cool_water", labels: ["Kühles Wasser", "Kaltes Wasser"] },
    { id: "one_night", labels: ["eine Nacht", "one night"] },
    { id: "ground_floor", labels: ["ebenerdig", "Ebenerdiger Zugang"] },
    { id: "dogs_allowed", labels: ["Hunde erlaubt"] },
    { id: "dogs_not_allowed", labels: ["Hunde nicht erlaubt"] },
    { id: "own_food_not_allowed", labels: ["Eigene Speisen nicht erlaubt"] },
    { id: "fairground", labels: ["Jahrmarkt besuchen", "Jahrmarkt", "Jahrmarktbesuch", "Herbstmesse", "Herbstmesse besuchen", "Kirmes", "funfair"] },
    { id: "table_tennis", labels: ["Tischtennis", "Tischtennis spielen", "Pingpong", "Ping Pong", "Ping-Pong", "Pingpong spielen", "Ping Pong spielen", "Ping-Pong spielen", "Table tennis", "play table tennis", "playing table tennis", "pingpöngle", "pingpoengle"] },
    { id: "self_barbecue", labels: ["grillieren", "selber grillieren", "grillen", "selbst grillen", "Grillstellen nutzen", "Grillplatz nutzen", "Öffentliche Grillstellen nutzen", "use a barbecue grill"] },
    { id: "trampoline", labels: ["Trampolin", "Trampolinspringen", "auf dem Trampolin springen"] },
    { id: "cinema", labels: ["Film schauen", "Film anschauen", "Kino besuchen"] },
    { id: "skating", labels: ["Eislaufen", "Schlittschuh laufen", "Schlittschuhlaufen", "Schlittschuh fahren"] },
    { id: "excursion_ride", labels: ["Ausflugsfahrt"] },
    { id: "boat_cruise", labels: ["Schifffahrt", "Schiffsrundfahrt", "Rundfahrt mit dem Schiff", "Rundfahrt auf dem Rhein", "Rundfahrten auf dem Rhein"] },
    { id: "walk", labels: ["Spazieren", "Spazieren gehen", "Spaziergang", "Walking", "Spazieren und Park entdecken"] },
    { id: "open_discovery", labels: ["offene Entdeckung"] },
    { id: "walkable_garden", labels: ["Garten", "Garten besuchen"] },
    { id: "self_guided", labels: ["selbständig besichtigen", "selbstständig besichtigen", "selbstgeführt", "auf eigene Faust"] },
    { id: "opera", labels: ["Oper", "Oper erleben", "Oper besuchen", "Oper hören", "Opernaufführung"] },
    { id: "secondhand_market", labels: ["Flohmarkt", "Floh market", "FLOHMARKET", "FLOH_MARKET", "FLEA_MARKET", "Secondhandmarkt", "Secondhand und Antiquitäten entdecken"] },
    { id: "ferry_crossing", labels: ["Fähre", "Fährfahrt", "Fahrt mit der Fähre", "Fahrt mit der Fähre über den Rhein", "Mit der Fähre den Rhein überqueren"] },
    { id: "bathing", labels: ["Baden", "Badi"] },
    { id: "bouldering", labels: ["bouldern", "bouldering"] },
    { id: "climbing", labels: ["klettern", "climbing"] },
    { id: "training", labels: ["training", "trainieren", "freies training"] },
    { id: "course", labels: ["kurs", "einführungskurs", "course"] },
    { id: "movement_play", labels: ["bewegungsspiel", "bewegungslandschaft"] },
    { id: "children_course", labels: ["kinderkurs", "children_course"] },
    { id: "snacks", labels: ["snacks", "snack", "kleinigkeit essen", "kleine Snacks", "kleiner Snack", "Häppchen", "small snacks", "light snacks"] },
    { id: "entry", labels: ["eintritt", "entry", "admission"] },
    { id: "pizzeria", labels: ["pizzeria"] },
    { id: "pizza", labels: ["pizza", "pizza am stück", "pizza am stück oder ganz zum teilen"] },
    { id: "meal", labels: ["essen", "essen gehen", "etwas essen", "vollständige mahlzeit", "vollstaendige mahlzeit", "full_meals", "full_meal"] },
    { id: "drinks", labels: ["trinken", "etwas trinken", "etwas trinken gehen", "trinken gehen", "getränke", "drinks"] },
    { id: "coffee", labels: ["café", "cafe", "kaffee", "coffee", "Kaffee trinken"] },
    { id: "aperitif", labels: ["apéro", "apero", "aperitif"] },
    { id: "lunch", labels: ["mittagessen", "lunch"] }, { id: "dinner", labels: ["abendessen", "dinner"] },
    { id: "breakfast", labels: ["frühstück", "breakfast"] },
    { id: "restaurant", labels: ["restaurant", "restaurantbesuch"] },
    { id: "museum", labels: ["museum", "museumsbesuch", "museum besuchen"] },
    { id: "zoo", labels: ["zoo", "zoobesuch", "zoo besuchen", "Tierpark", "Tierpark besuchen"] },
    { id: "bar", labels: ["bar", "barbesuch"] },
    { id: "guided", labels: ["führung", "geführt", "guided_tour"] },
    { id: "workshop", labels: ["workshop", "kreativworkshop"] },
    { id: "open_group_play", labels: ["Offener Mitspieltreff", "Offenes Mitspielen", "Open group play"] },
    { id: "animals", labels: ["tiere anschauen", "tiere ansehen", "tiere beobachten", "tierbeobachtung", "animal_observation"] },
    { id: "exhibition", labels: ["ausstellung", "ausstellung besuchen"] },
    { id: "observe", labels: ["etwas anschauen", "etwas ansehen", "sich etwas anschauen"] },
    { id: "party", labels: ["private feier", "private feiern", "private_celebration"] },
    { id: "dancing", labels: ["Tanzen", "tanzen gehen", "Clubabend", "Clubabend / Tanzen"] },
    { id: "music_event", labels: ["musikveranstaltung", "music_event"] },
    { id: "quiet", labels: ["ruhig", "leise", "quiet"] },
    { id: "loud", labels: ["laut", "loud"] },
    { id: "romantic", labels: ["romantisch", "romantische atmosphäre", "romantic"] },
    { id: "relaxed", labels: ["entspannt", "entspannte atmosphäre", "relaxed"] },
    { id: "cozy", labels: ["gemütlich", "gemuetlich", "cozy"] },
    { id: "vegan", labels: ["vegan", "vegane gerichte", "vegane gerichte möglich"] },
    { id: "coworking", labels: ["Arbeiten", "mit dem Laptop arbeiten", "Arbeiten mit dem eigenen Laptop", "am Laptop arbeiten", "Laptop-Arbeitsplatz", "working on a laptop", "laptop work"] },
    { id: "wifi", labels: ["WLAN", "WiFi", "Wi-Fi", "Wireless LAN"] },
    { id: "takeaway", labels: ["Take-away", "Takeaway", "Take away", "zum Mitnehmen", "mitnehmen", "to go"] },
    { id: "gluten_free", labels: ["glutenfrei", "Glutenfreie Option", "gluten-free", "gluten free option"] },
    { id: "lactose_free", labels: ["laktosefrei", "Laktosefreie Option", "lactose-free", "lactose free option"] },
    { id: "vegetarian", labels: ["vegetarisch", "vegetarische gerichte"] },
    { id: "jazz", labels: ["Jazz", "Jazz hören", "jazz music"] },
    { id: "live_jazz", labels: ["Live-Jazz", "Live Jazz", "Live-Jazz hören", "live_jazz"] },
    { id: "conversation", labels: ["Unterhaltung gut möglich", "sich gut unterhalten können", "gut unterhalten können", "gut unterhalten", "conversation", "conversation_possible"] },
    { id: "children_activity", labels: ["Kinderaktivität", "Kinderangebote", "children_activity", "Familienaktivität", "Familienaktivitäten", "Familienunternehmung", "family activity", "family activities", "activité en famille"] },
    { id: "public_day_access", labels: ["Öffentlicher Tageszugang", "Tagesgäste willkommen", "ohne Hotelübernachtung", "public_day_access"] },
    { id: "spontaneous", labels: ["Spontan", "spontaneous", "Ohne Reservation", "Ohne Buchung", "Keine Reservation nötig", "Keine Reservation möglich"] },
    { id: "booking_required", labels: ["Buchung erforderlich", "Reservation erforderlich", "Anmeldung erforderlich", "booking_required"] },
    { id: "hotel_stay", labels: ["Hotelübernachtung", "Übernachtung erforderlich", "hotel_stay"] },
    { id: "free", labels: ["gratis", "kostenlos", "free"] },
    { id: "music", labels: ["musik", "music"] }, { id: "no_music", labels: ["keine musik", "ohne musik"] },
    { id: "live_music", labels: ["live-musik", "livemusik", "live musik"] },
    { id: "background_music", labels: ["hintergrundmusik", "background music"] },
    { id: "movement", labels: ["bewegen", "sich bewegen", "bewegung"] },
    { id: "indoor", labels: ["drinnen", "innen", "innenraum", "indoor"] },
    { id: "outdoor", labels: ["draußen", "draussen", "außen", "outdoor"] },
    { id: "terrace", labels: ["terrasse", "terrace"] },
    { id: "covered", labels: ["überdacht", "regengeschützt", "covered"] },
    { id: "rain_suitable", labels: ["regentauglich", "bei Regen geeignet", "regensicher", "rain suitable", "rain_suitable"] },
    { id: "own_food", labels: ["eigenes Essen mitbringen", "eigene Speisen", "eigene Speisen erlaubt", "mitgebrachte Speisen erlaubt", "eigenes Essen erlaubt", "bring own food", "own_food"] },
    { id: "own_drinks", labels: ["eigene Getränke mitbringen", "eigene Getränke", "eigene Getränke erlaubt", "mitgebrachte Getränke erlaubt", "bring own drinks", "own_drinks"] },
    { id: "shade", labels: ["schatten", "schattig"] },
    { id: "playground", labels: ["spielplatz", "playground"] },
    { id: "toilet", labels: ["wc", "toilette", "toilet"] },
    { id: "changing_table", labels: ["wickeltisch", "changing_table"] },
    { id: "high_chair", labels: ["kinderhochstuhl", "hochstuhl", "high_chair"] },
    { id: "step_free", labels: ["stufenlos", "stufenfrei", "step_free"] },
    { id: "stroller", labels: ["kinderwagenzugänglich", "mit kinderwagen zugänglich", "stroller"] },
    { id: "parking", labels: ["parkplatz", "parkplätze", "parking"] },
];
const byTerm = new Map<string, string>();
// Canonical offer and activity terms are shared data, not additional prose parsing.

for (const concept of concepts)
    for (const label of [concept.id, ...concept.labels]) {
        const term = librarianTerm(label);
        if (byTerm.has(term) && byTerm.get(term) !== concept.id)
            throw new Error("librarian_language_duplicate_term");
        byTerm.set(term, concept.id);
    }
for(const offer of OFFER_CATALOG) for(const label of [offer.concept, offer.kind, offer.label, ...offer.activities]){
 const term=librarianTerm(label); if(!byTerm.has(term))byTerm.set(term,offer.concept);
}
export const librarianConcept = (text: string): string | null => byTerm.get(librarianTerm(text)) ?? null;
/** Interpret only declared item lists and known offer captions. Negation and
 * qualifications that change availability/access cannot become positive proof. */
export function declaredExperienceConcepts(text: string, mode: "ITEM_LIST" | "OFFER_NAME"): readonly string[] {
    if (/(?:^|[\s,;])(kein(?:e|en|er|es)?|nicht|ohne|ausverkauft|geschlossen)(?:[\s,;]|$)/iu.test(text)) return [];
    if (/\b(?:nur|falls|sofern|Vorbestellung|Voranmeldung)\b|auf\s+Anfrage|je\s+nach/iu.test(text)) return [];
    const direct = librarianConcept(text);
    if (direct) return [direct];
    if (mode === "OFFER_NAME") {
        const caption = text.replace(/\s+(?:mit Onlinebuchung|nach Onlinebuchung|im Team spielen|im Team)$/iu, "");
        const concept = librarianConcept(caption);
        return concept ? [concept] : [];
    }
    return [...new Set(text.split(/\s*[,;]\s*|\s+und\s+/iu).flatMap(item => {
        const exact = librarianConcept(item);
        if (exact) return [exact];
        // Origin qualifies the item, not its existence. Other prose is unknown.
        const origin = /^(.*?)\s+(?:aus|vom|von)\s+\S.*$/iu.exec(item);
        const concept = origin ? librarianConcept(origin[1]!) : null;
        return concept ? [concept] : [];
    }))];
}
export const sameLibrarianText = (a: string, b: string): boolean => librarianTerm(a) === librarianTerm(b) || (librarianConcept(a) !== null && librarianConcept(a) === librarianConcept(b));
/** Directed product knowledge: an offered visit can support an activity.
 * This is not synonym equivalence and never infers venue identity backwards. */
export const EXPERIENCE_ACTIVITY_RELATIONS = Object.freeze([
    Object.freeze({ offered: "children_birthday", requested: "children_party" }),
    Object.freeze({ offered: "children_party", requested: "party" }),
    Object.freeze({ offered: "children_birthday", requested: "birthday_party" }),
    Object.freeze({ offered: "children_birthday", requested: "party" }),
    Object.freeze({ offered: "birthday_party", requested: "party" }),
    Object.freeze({ offered: "zoo", requested: "animals" }),
    Object.freeze({ offered: "museum", requested: "visit" }),
    Object.freeze({ offered: "exhibition", requested: "visit" }),
    Object.freeze({ offered: "exhibition", requested: "observe" }),
    Object.freeze({ offered: "guided", requested: "visit" }),
    Object.freeze({ offered: "swimming", requested: "bathing" }),
    Object.freeze({ offered: "coffee", requested: "drinks" }),
    Object.freeze({ offered: "live_jazz", requested: "jazz" }),
    Object.freeze({ offered: "live_jazz", requested: "live_music" }),
    Object.freeze({ offered: "live_jazz", requested: "music_event" }),
    Object.freeze({ offered: "boat_cruise", requested: "excursion_ride" }),
    Object.freeze({ offered: "ferry_crossing", requested: "excursion_ride" }),
    Object.freeze({ offered: "children_course", requested: "children_activity" }),
    Object.freeze({ offered: "children_course", requested: "course" }),
    Object.freeze({ offered: "ceramics_course", requested: "course" }),
    Object.freeze({ offered: "cooking_course", requested: "course" }),
    Object.freeze({ offered: "movement_play", requested: "children_activity" }),
    Object.freeze({ offered: "bouldering", requested: "climbing" }),
    Object.freeze({ offered: "bouldering", requested: "movement" }),
    Object.freeze({ offered: "climbing", requested: "movement" }),
    Object.freeze({ offered: "movement_play", requested: "movement" }),
]);
export const experienceActivitySupports = (offered: string, requested: string): boolean => offered === requested
    || EXPERIENCE_ACTIVITY_RELATIONS.some(relation => relation.offered === offered && relation.requested === requested);
export const EXPERIENCE_LANGUAGE_VERSION = "backyrd.world-knowledge.experience-language@29" as const;
export const EXPERIENCE_LANGUAGE_CONCEPTS = concepts;
const legacyOfferConcepts: Readonly<Record<string, readonly string[]>> = {
    ...Object.fromEntries(OFFER_CATALOG.map(o=>[o.kind,[o.concept]])),
    BOULDERING:["bouldering"], CLIMBING:["climbing"], TRAINING:["training"], COURSE:["course"], CHILDREN_COURSE:["children_course"], MOVEMENT_PLAY:["movement_play"],
    LUNCH: ["lunch", "meal", "restaurant"], DINNER: ["dinner", "meal", "restaurant"], BREAKFAST: ["breakfast", "meal", "restaurant"],
    APERITIF: ["aperitif"], DRINKS: ["drinks", "bar"], FULL_MEAL: ["meal"], CAFE: ["coffee"], GASTRONOMY: ["meal"],
    GUIDED_TOUR: ["guided"], WORKSHOP: ["workshop"], ANIMAL_OBSERVATION: ["animals"],
    PERMANENT_EXHIBITION: ["exhibition", "museum"], SPECIAL_EXHIBITION: ["exhibition", "museum"], SELF_GUIDED_VISIT: ["museum"],
    PRIVATE_CELEBRATION: ["party"], MUSIC_EVENT: ["music_event"],
};
export const OFFER_CONCEPTS: Readonly<Record<string,readonly string[]>> = Object.fromEntries(OFFER_CATALOG.map(o=>[o.kind,[...new Set([...(legacyOfferConcepts[o.kind]??[]),o.concept,...o.activities.map(a=>librarianConcept(a)).filter((v):v is string=>v!==null)])]]));
export const AREA_CONCEPTS: Readonly<Record<string, readonly string[]>> = { ...Object.fromEntries(AREA_CATALOG.map(a=>[a.kind,a.setting?[a.setting]:[]])), INDOOR: ["indoor"], TERRACE: ["terrace", "outdoor"], OUTDOOR: ["outdoor"], PRIVATE_ROOM: ["indoor"], EXHIBITION: ["indoor"], LOUNGE: ["indoor"], CAFE: ["indoor"] };
export const BOOLEAN_CONCEPTS: Readonly<Record<string, string>> = { "amenity.playground": "playground", "amenity.toilet": "toilet", "amenity.changing_table": "changing_table", "amenity.high_chair": "high_chair", "amenity.step_free": "step_free", "amenity.stroller": "stroller", "amenity.parking": "parking", "condition.weather_protection": "covered", "offer.shade": "shade" };
export const EXPERIENCE_VALUE_CHOICES: Readonly<Record<string, readonly string[]>> = {
    "atmosphere.character": ["ruhig", "entspannt", "romantisch", "gemütlich", "lebhaft", "gesellig", "elegant", "lässig", "kreativ", "familienfreundlich"],
    "atmosphere.noise": ["ruhig", "laut"], "atmosphere.music": ["keine Musik", "Hintergrundmusik", "Live-Musik"],
    "food.diet": ["vegan", "vegetarisch"], "food.meal_extent": ["Essen", "Snacks"],
    "experience.activity": ["etwas trinken", "essen gehen", "Kaffee", "Führung", "Workshop", "Ausstellung besuchen", "Zoo besuchen"],
};
export const WORLD_VALUE_LABELS: Readonly<Record<string, string>> = {
    QUIET: "ruhig", RELAXED: "entspannt", ROMANTIC: "romantisch", COZY: "gemütlich", LIVELY: "lebhaft", SOCIABLE: "gesellig", ELEGANT: "elegant", CASUAL: "lässig", CREATIVE: "kreativ", FAMILY_FRIENDLY: "familienfreundlich", BUSINESS_SUITABLE: "geschäftlich geeignet",
    BEER: "Bier", CRAFT_BEER: "Craft-Bier", WINE: "Wein", NATURAL_WINE: "Naturwein", COCKTAILS: "Cocktails", NON_ALCOHOLIC_DRINKS: "alkoholfreie Getränke", COFFEE: "Kaffee", TEA: "Tee", SPIRITS: "Spirituosen",
    ITALIAN: "Italienisch", INDIAN: "Indisch", SWISS: "Schweizerisch", FRENCH: "Französisch", JAPANESE: "Japanisch", MEDITERRANEAN: "Mediterran", ASIAN: "Asiatisch", GERMAN: "Deutsch", AUSTRIAN: "Österreichisch", SPANISH: "Spanisch", PORTUGUESE: "Portugiesisch", GREEK: "Griechisch", TURKISH: "Türkisch", LEVANTINE: "Levantinisch", MIDDLE_EASTERN: "Nahöstlich", CHINESE: "Chinesisch", THAI: "Thai", VIETNAMESE: "Vietnamesisch", KOREAN: "Koreanisch", INDONESIAN: "Indonesisch", MALAYSIAN: "Malaysisch", MEXICAN: "Mexikanisch", LATIN_AMERICAN: "Lateinamerikanisch", AMERICAN: "Amerikanisch", AFRICAN: "Afrikanisch", ETHIOPIAN: "Äthiopisch", MOROCCAN: "Marokkanisch", INTERNATIONAL: "International", FUSION: "Fusion", VEGETARIAN: "vegetarisch", VEGAN: "vegan",
    PIZZA: "Pizza", BURGER: "Burger", SUSHI: "Sushi", PASTA: "Pasta", STEAK: "Steak", SEAFOOD: "Meeresfrüchte", RAMEN: "Ramen", CURRY: "Curry", TACOS: "Tacos", KEBAB: "Kebab", FALAFEL: "Falafel", SANDWICHES: "Sandwiches", SALADS: "Salate", SOUPS: "Suppen", BREAKFAST_DISHES: "Frühstücksgerichte", BRUNCH_DISHES: "Brunchgerichte", BAKED_GOODS: "Backwaren", CAKE: "Kuchen", DESSERTS: "Desserts", ICE_CREAM: "Glace", CHEESE: "Käse", FONDUE: "Fondue", RACLETTE: "Raclette", TAPAS: "Tapas", DUMPLINGS: "Dumplings", FRIED_CHICKEN: "Frittiertes Poulet", VEGETARIAN_DISHES: "vegetarische Gerichte", VEGAN_DISHES: "vegane Gerichte"
};
export const WORLD_OFFER_CONCEPTS: Readonly<Record<string, readonly string[]>> = {
    BEER: ["drinks"], CRAFT_BEER: ["drinks"], WINE: ["drinks"], NATURAL_WINE: ["drinks"], COCKTAILS: ["drinks"], NON_ALCOHOLIC_DRINKS: ["drinks"], SPIRITS: ["drinks"], COFFEE: ["coffee", "drinks"], TEA: ["drinks"],
    FULL_MEALS: ["meal"], TAKEAWAY_MEALS: ["meal"], TASTING_MENU: ["meal"], LUNCH: ["lunch", "meal"], DINNER: ["dinner", "meal"], BREAKFAST: ["breakfast", "meal"], BRUNCH: ["meal"], LATE_NIGHT_FOOD: ["meal"], SNACKS: ["snacks"],
};
// Exact pairs in the typed domain catalogue, not transformations of user prose.
for (const [token, label] of Object.entries(WORLD_VALUE_LABELS)) {
    const tokenTerm = librarianTerm(token), labelTerm = librarianTerm(label);
    const id = byTerm.get(labelTerm) ?? byTerm.get(tokenTerm) ?? `world-value:${token}`;
    if (byTerm.has(tokenTerm) && byTerm.get(tokenTerm) !== id)
        throw new Error("experience_language_token_collision");
    byTerm.set(tokenTerm, id);
    byTerm.set(labelTerm, id);
    byTerm.set(librarianTerm(id), id);
}
// Register reviewed synonyms only after both canonical catalogues are known.
// No fuzzy similarity, substring matching, source-text rereading or silent
// overriding of an existing meaning. Ambiguous catalogue edits fail at load.
const knownConcepts = new Set(byTerm.values());
const aliasErrors: string[] = [];
for (const entry of EXPERIENCE_LANGUAGE_ALIASES) {
    if (!knownConcepts.has(entry.concept)) {
        aliasErrors.push(`unknown:${entry.concept}`);
        continue;
    }
    for (const label of entry.labels) {
        const term = librarianTerm(label);
        if (!term || (byTerm.has(term) && byTerm.get(term) !== entry.concept))
            aliasErrors.push(`collision:${term}`);
        else byTerm.set(term, entry.concept);
    }
}
if (aliasErrors.length) throw new Error(`experience_language_alias_invalid:${aliasErrors.join(",")}`);
for (const c of concepts) {
    Object.freeze(c.labels);
    Object.freeze(c);
}
Object.freeze(concepts);
for (const values of Object.values(WORLD_OFFER_CONCEPTS))
    Object.freeze(values);
Object.freeze(WORLD_VALUE_LABELS);
Object.freeze(WORLD_OFFER_CONCEPTS);
export const EXPERIENCE_LANGUAGE_DATA = Object.freeze({ version: EXPERIENCE_LANGUAGE_VERSION, catalogue: {places:SPOT_TYPE_CATALOG,offers:OFFER_CATALOG,areas:AREA_CATALOG}, concepts, aliases: EXPERIENCE_LANGUAGE_ALIASES, bookingModes: bookingLabels, worldValueLabels: WORLD_VALUE_LABELS, worldOfferConcepts: WORLD_OFFER_CONCEPTS, activityRelations: EXPERIENCE_ACTIVITY_RELATIONS, offeringConcepts:OFFER_CONCEPTS, areaConcepts:AREA_CONCEPTS, booleanConcepts:BOOLEAN_CONCEPTS });
