"""Authored contrast specifications for the 31 R2 failure diagnoses.

These synthetic specifications are training/development material, never an
independent test. A scenario and all four of its contrasts stay in one split.
They do not reproduce the evaluated R2 queries. Human adjudication is pending.
"""
from datetime import date, timedelta
import copy


def fact(key, value, mode='REQUIRED', subjects=None):
    return {'key': key, 'value': {'text': value} if isinstance(value, str) else value,
            'modality': mode, 'basis': 'EXPLICIT',
            'subjectIds': ['a1'] if subjects is None else subjects}


def entity(id, kind='PERSON', label=None, members=None):
    result = {'id': id, 'kind': kind, 'label': label or id}
    if members is not None:
        result['members'] = members
    return result


def target(facts, entities=None, **extra):
    return {'meaning': {'entities': entities or [entity('a1', 'ACTIVITY')],
        # The native compiled grammar also fixes property order. Schema-valid
        # dictionaries with key/value first are not admitted token sequences.
        'facts': [{'id':'f'+str(i+1), 'modality':f['modality'], 'basis':f['basis'],
                   'subjectIds':f['subjectIds'], 'key':f['key'], 'value':f['value']}
                  for i, f in enumerate(facts)], **extra}}


def number(amount, operator='EQ', unit='PEOPLE'):
    return {'amount': amount, 'operator': operator, 'unit': unit}


def money(amount, operator='LTE', currency='CHF'):
    return {'amount': amount, 'operator': operator, 'currency': currency}


def clock(value, operator):
    return {'time': value, 'operator': operator, 'timezone': 'Europe/Zurich'}


def day(value, operator='EQ'):
    return {'date': value, 'operator': operator, 'timezone': 'Europe/Zurich'}


def leaf(n):
    return {'kind': 'FACT', 'factId': 'f'+str(n)}


def repair_catalog():
    rows = []
    for scene, (city, today, meal, activity) in enumerate([
        ('Rapperswil', '2026-12-02', 'dinner', 'Billard'),
        ('Kreuzlingen', '2026-12-14', 'lunch', 'Darts'),
        ('Yverdon', '2027-01-21', 'breakfast', 'Tischtennis'),
    ]):
        split = 'TRAIN' if scene < 2 else 'DEV'
        ref = {'now': today+'T12:00:00Z', 'timezone': 'Europe/Zurich'}
        tomorrow = (date.fromisoformat(today)+timedelta(days=1)).isoformat()
        meal_de = {'dinner':'Abendessen','lunch':'Mittagessen','breakfast':'Frühstück'}[meal]
        activity_value = {'Billard':'billiards','Darts':'darts','Tischtennis':'table_tennis'}[activity]
        at = fact('location.destination', city)

        def add(family, variants, rubric):
            assert len(variants) == 4
            for contrast, (query, expected) in enumerate(variants):
                rows.append({'id':f'repair-{family}-{scene}-{contrast}',
                    'scenarioGroup':f'repair-{family}-{scene}', 'family':family,
                    'split':split, 'query':query, 'reference':ref,
                    'rubric':rubric, 'expected':expected,
                    'provenance':'R2_DIAGNOSIS_DERIVED_SYNTHETIC_CONTRAST',
                    'independentHumanReview':False})

        # Qualitative price must never invent an exact numeric budget.
        price_variants=[]
        for clause, mode in [('möglichst günstig','PREFERRED'),('zwingend günstig','REQUIRED'),
                             ('darf teuer sein','NOT_REQUIRED'),('keinesfalls teuer','EXCLUDED')]:
            value='günstig' if 'günstig' in clause else 'teuer'
            price_variants.append((f'{meal_de} in {city}, {clause}.',target([
                fact('food.meal',meal),at,fact('budget.qualitative',value,mode)])))
        add('qualitative-price',price_variants,'Qualitativen Preis und Modalität erhalten, keinen Nullbetrag erfinden.')

        add('specific-area',[(f'{meal_de} in {city}, {clause}.',target([
            fact('food.meal',meal),at,fact('offer.area',area,mode)]))
            for clause,area,mode in [('am liebsten im Garten','garden','PREFERRED'),
                ('zwingend auf einer Terrasse','terrace','REQUIRED'),
                ('drinnen ist auch erlaubt','indoor','NOT_REQUIRED'),
                ('keinesfalls im Garten','garden','EXCLUDED')]],
            'Garten, Terrasse und Innenraum nicht verallgemeinern; erlaubt ist keine Pflicht.')

        dish=['Brezeln','Wraps','Nüsse'][scene]
        add('own-food',[(f'In {city} {clause}',expected) for clause,expected in [
            (f'möchten wir unsere eigenen {dish} essen und Getränke dort kaufen.',target([
                at,fact('participation.permission','own_food'),fact('food.drink','drinks')],
                extensions=[{'id':'x1','modality':'CONTEXT','basis':'EXPLICIT','subjectIds':['a1'],
                             'description':f'Die mitgebrachten eigenen Speisen sind {dish}.'}])),
            (f'möchten wir {dish} vor Ort kaufen und essen.',target([at,fact('food.dish',dish)])),
            (f'möchten wir eigene Getränke mitbringen, Speisen brauchen wir nicht.',target([
                at,fact('participation.permission','own_drinks'),fact('food.meal','meal','NOT_REQUIRED')])),
            (f'möchten wir {dish} kaufen; etwas mitzubringen ist nicht nötig.',target([
                at,fact('food.dish',dish),fact('participation.permission','own_food','NOT_REQUIRED')]))]],
            'Mitgebrachte Speisen sind kein erforderliches Anbietergericht. Kauf und Mitnahme trennen.')

        add('consumption',[(f'{activity} spielen in {city}, {clause}.',target([
            fact('experience.activity',activity_value),at,f])) for clause,f in [
            ('auch ohne Konsum möglich',fact('participation.consumption_obligation','consumption','EXCLUDED')),
            ('mit Getränken vom Anbieter',fact('food.drink','drinks')),
            ('Essen ist nicht nötig',fact('food.meal','meal','NOT_REQUIRED')),
            ('eigene Ausrüstung mitbringen muss erlaubt sein',fact('participation.permission','own_equipment'))]],
            'Konsumfreiheit ist keine Mitbringerlaubnis; keine Ausrüstungspflicht erfinden.')

        weather_variants=[]
        for weather, phrase in [('DRY','trocken ist'),('RAIN','regnet')]:
            for inverted in [False,True]:
                first,second=('indoor','outdoor') if inverted else ('outdoor','indoor')
                text_first,text_second=('drinnen','draussen') if inverted else ('draussen','drinnen')
                fs=[fact('food.meal',meal),at,fact('offer.area',first),fact('offer.area',second)]
                weather_variants.append((f'{meal_de} in {city}: wenn es {phrase}, {text_first}, sonst {text_second}.',
                    target(fs,logic={'kind':'ALL','children':[leaf(1),leaf(2),
                        {'kind':'IF','conditionFactId':'w1','then':leaf(3),'else':leaf(4)}]},
                        weatherConditions=[{'id':'w1','basis':'EXPLICIT','subjectIds':[],
                            'state':weather,'detail':None,'role':'CONDITIONAL'}])))
        add('weather-branches',weather_variants,'Wetter muss nur den passenden Bereichszweig aktivieren, nicht beide Bereiche.')

        add('booking',[(f'Ein Café in {city}, {clause}.',target([
            fact('offer.kind','CAFE'),at,fact('participation.booking',value,mode)]))
            for clause,value,mode in [('ich muss ohne Voranmeldung vorbeigehen können','spontaneous','REQUIRED'),
                ('ich möchte einen Tisch reservieren können','reservation','REQUIRED'),
                ('spontaner Zugang ist nicht nötig','spontaneous','NOT_REQUIRED'),
                ('am liebsten spontan ohne Voranmeldung','spontaneous','PREFERRED')]],
            'Spontanen Zugang verlangen und ihn nicht verlangen unterscheiden; keine freie Verfügbarkeit behaupten.')

        other=['Solothurn','Schaffhausen','Sierre'][scene]
        add('destination',[
            (f'Ich bin in {other}, trinken möchte ich Tee in {city}.',target([
                fact('food.drink','tea'),at,fact('location.proximity',f'Ausgangsort {other}','CONTEXT')])),
            (f'Ich bin in {city}, trinken möchte ich Tee in {other}.',target([
                fact('food.drink','tea'),fact('location.destination',other),
                fact('location.proximity',f'Ausgangsort {city}','CONTEXT')])),
            (f'In {city} Tee trinken, später reise ich nach {other}.',target([
                fact('food.drink','tea'),at],extensions=[{'id':'x1','modality':'CONTEXT','basis':'EXPLICIT',
                'subjectIds':[],'description':f'Erst nach dem Besuch Weiterreise nach {other}.'}])),
            (f'In {other} Tee trinken, später reise ich nach {city}.',target([
                fact('food.drink','tea'),fact('location.destination',other)],extensions=[{'id':'x1',
                'modality':'CONTEXT','basis':'EXPLICIT','subjectIds':[],
                'description':f'Erst nach dem Besuch Weiterreise nach {city}.'}]))],
            'Ausgangsort und spätere Reise sind Kontext, nur der Besuchsort ist Suchziel.')

        specific=[('Stadtführung','guided_city_tour'),('Hallenbad','INDOOR_POOL'),
                  ('kleiner Live-Folk-Auftritt','live_folk')][scene]
        variants=[]
        for mode,clause in [('REQUIRED','zwingend'),('PREFERRED','am liebsten'),
                            ('EXCLUDED','keinesfalls'),('NOT_REQUIRED','nicht unbedingt')]:
            fs=[at,fact('experience.activity' if scene!=1 else 'offer.kind',specific[1],mode)]
            if scene==2:fs.append(fact('atmosphere.scale','small',mode))
            variants.append((f'Für {city}: {clause} {specific[0]}.',target(fs)))
        add('specific-experience',variants,'Spezifische Aktivität, Innenbereich oder kleine Veranstaltungsgrösse nicht verlieren.')

        languages=['Italienisch','Spanisch','Französisch']
        add('language',[(f'Eine Führung in {city}, {clause} auf {language}.',target([
            fact('experience.activity','guided_tour'),at,fact('participation.language',language,mode)]))
            for clause,language,mode in [('zwingend',languages[scene],'REQUIRED'),
                ('am liebsten',languages[scene],'PREFERRED'),('keinesfalls',languages[scene],'EXCLUDED'),
                ('zwingend',languages[(scene+1)%3],'REQUIRED')]],
            'Gesprochene Sprache explizit erhalten, nicht durch Gesprächsmöglichkeit ersetzen.')

        n=2+scene
        composition=[]
        for adults,kids in [(n,1),(n,2),(n+1,1),(n+1,2)]:
            es=[entity('a1','ACTIVITY'),entity('g1','GROUP','Gesamtgruppe',['ga','gc']),
                entity('ga','GROUP','Erwachsene'),entity('gc','GROUP','Kleinkinder')]
            composition.append((f'{meal_de} in {city} für {adults} Erwachsene und {kids} Kleinkinder.',
                target([fact('food.meal',meal),at,fact('people.count',number(adults+kids),subjects=['g1']),
                    fact('people.count',number(adults),subjects=['ga']),
                    fact('people.relationship','adult','CONTEXT',['ga']),
                    fact('people.count',number(kids),subjects=['gc']),
                    fact('people.relationship','toddler','CONTEXT',['gc'])],es)))
        add('group-composition',composition,'Gesamtzahl und getrennte Untergruppen, keine exakten Kinderalter erfinden.')

        roles=[]
        for active,watching in [(2,1),(1,2),(3,1),(2,2)]:
            es=[entity('ga','GROUP','Aktive'),entity('gw','GROUP','Zuschauende')]
            roles.append((f'In {city} wollen {active} von uns klettern, {watching} schauen nur zu.',target([
                fact('experience.activity','climbing',subjects=['ga']),
                fact('people.count',number(active),subjects=['ga']),
                fact('experience.activity','watching','CONTEXT',['gw']),
                fact('people.count',number(watching),'CONTEXT',['gw']),
                fact('location.destination',city,subjects=['ga'])],es,
                bindings=[{'kind':'SIMULTANEOUS','factIds':['f1','f3']}])) )
        add('participant-roles',roles,'Nur aktive Personen benötigen Aktivitätsplätze; Zuschauer getrennt erhalten.')

        relation=['Schwester','Onkel','Freundin'][scene]
        diet_variants=[]
        for count,diet in [(1,'vegetarian'),(2,'vegetarian'),(1,'lactose_free'),(2,'lactose_free')]:
            count_word='eine Person' if count==1 else 'zwei Personen'
            diet_word='vegetarische' if diet=='vegetarian' else 'laktosefreie'
            es=[entity('a1','ACTIVITY'),entity('g1','GROUP','Gesamtgruppe',['gs','go']),
                entity('gs','GROUP','Personen mit besonderem Essensbedarf'),entity('go','GROUP','übrige Personen')]
            verb='braucht' if count==1 else 'brauchen'
            diet_variants.append((f'Für {n+3} Personen {meal_de} in {city}; nur {count_word} {verb} {diet_word} Gerichte.',
                target([fact('food.meal',meal),at,fact('people.count',number(n+3),subjects=['g1']),
                    fact('people.count',number(count),subjects=['gs']),
                    fact('people.count',number(n+3-count),'CONTEXT',['go']),
                    fact('food.diet',diet,subjects=['gs'])],es)))
        add('subgroup-diet',diet_variants,'Ernährungsbedarf nur an betroffener Untergruppe, Gesamtzahl korrekt.')

        # Human adjudication of R2-047 rejected an additional shared beer duty.
        # Keep each drink requirement only on its explicitly requesting group.
        drinks=[]
        for beer_count,soft_count in [(2,2),(1,3),(3,1),(3,2)]:
            es=[entity('a1','ACTIVITY'),entity('g1','GROUP','Gesamtgruppe',['gb','gn']),
                entity('gb','GROUP','Biertrinkende'),entity('gn','GROUP','Alkoholfrei Trinkende')]
            drinks.append((f'Für {beer_count+soft_count} Personen in {city}: {beer_count} möchten Bier, '
                f'{soft_count} brauchen alkoholfreie Getränke.',target([
                    at,fact('people.count',number(beer_count+soft_count),subjects=['g1']),
                    fact('people.count',number(beer_count),subjects=['gb']),
                    fact('people.count',number(soft_count),subjects=['gn']),
                    fact('food.drink','beer',subjects=['gb']),
                    fact('food.drink','alcohol_free_drinks',subjects=['gn'])],es)))
        add('scoped-drinks',drinks,'Getränke nur an genannte Teilgruppe, keine zusätzliche gemeinsame Bierpflicht oder Budgetangabe.')

        presence=[]
        for children,dog in [(False,False),(True,False),(False,True),(True,True)]:
            clause=('Ein Kind kommt mit' if children else 'Kinder bleiben zu Hause')
            clause+='; '+('unser Hund kommt mit' if dog else 'unser Hund bleibt zu Hause')
            es=[entity('a1','ACTIVITY')];fs=[fact('offer.kind','CAFE'),at]
            if children:
                es.append(entity('p1','PERSON','Kind'));fs.append(fact('people.relationship','child','CONTEXT',['p1']))
            if dog:fs.append(fact('participation.permission','dogs_allowed'))
            presence.append((f'Ein Café in {city}. {clause}.',target(fs,es)))
        add('absent-companions',presence,'Abwesende Begleitung erzeugt weder Anwesenheit noch eine Venuepflicht.')

        uncertain=[]
        for low,high in [(3+scene,4+scene),(5+scene,6+scene),(3+scene,5+scene),(6+scene,8+scene)]:
            es=[entity('a1','ACTIVITY'),entity('g1','GROUP','Besuchergruppe')]
            uncertain.append((f'Gemeinsam in {city} etwas unternehmen; wir sind entweder {low} oder {high}, noch unklar.',
                target([fact('experience.activity','open_discovery'),at,
                    fact('people.count',number(low),'CONTEXT',['g1']),
                    fact('people.count',number(high),'CONTEXT',['g1'])],es,
                    logic={'kind':'ALL','children':[leaf(1),leaf(2),
                        {'kind':'ANY','strength':'REQUIRED','children':[leaf(3),leaf(4)]}]},
                    uncertainties=[{'description':f'Gruppenzahl ist entweder {low} oder {high}, noch nicht entschieden.',
                                    'relatedIds':['f3','f4']}])) )
        add('uncertain-count',uncertain,'Beide bekannten Alternativen erhalten, keine davon als sicher ausgeben.')

        amount=29+scene*7
        add('money-boundaries',[(f'{meal_de} in {city} für {clause} {amount} Franken pro Person.',target([
            fact('food.meal',meal),at,fact('budget.amount',money(amount,op)),
            fact('budget.scope',{'scope':'PER_PERSON'},'CONTEXT',[])]))
            for clause,op in [('weniger als','LT'),('höchstens','LTE'),('mehr als','GT'),('mindestens','GTE')]],
            'Strikte und inklusive Geldgrenzen unterscheiden; pro Person unverändert.')

        time=['15:40','19:15','10:20'][scene]
        add('clock-boundaries',[(f'Eine Ausstellung in {city} besuchen, {clause} {time}.',target([
            fact('experience.activity','exhibition'),at,fact(key,clock(time,op))]))
            for clause,key,op in [('Start nach','time.clock_start','GT'),
                ('Start frühestens um','time.clock_start','GTE'),
                ('fertig vor','time.clock_end','LT'),('fertig spätestens um','time.clock_end','LTE')]],
            'Start und Ende sowie strikte und inklusive Uhrzeitgrenzen unterscheiden.')

        age=8+scene*3
        age_rows=[]
        for clause,op in [(f'{age} Jahre alt','EQ'),(f'höchstens {age} Jahre alt','LTE'),
                          (f'älter als {age} Jahre','GT'),(f'mindestens {age} Jahre alt','GTE')]:
            es=[entity('a1','ACTIVITY'),entity('p0','PERSON','Ich'),entity('p1','PERSON',relation)]
            age_rows.append((f'Mit meiner Begleitperson ({relation}), {clause}, möchte ich in {city} Minigolf spielen.',
                target([fact('experience.activity','minigolf'),at,
                    fact('people.relationship',relation,'CONTEXT',['p1']),
                    fact('people.age',number(age,op,'YEARS'),'CONTEXT',['p1'])],es)))
        add('person-age',age_rows,'Alter nur an Begleitperson; exaktes Alter ist keine Obergrenze.')

        add('relative-calendar',[(f'{clause} möchte ich in {city} {activity} spielen.',target([
            fact('experience.activity',activity_value),at,fact('time.date',day(value))]))
            for clause,value in [('Heute',today),('Morgen',tomorrow),
                ('Übermorgen',(date.fromisoformat(today)+timedelta(days=2)).isoformat()),
                ('In drei Tagen',(date.fromisoformat(today)+timedelta(days=3)).isoformat())]],
            'Datum ausschliesslich aus der mitgelieferten Referenz berechnen.')

        next_year=date.fromisoformat(today).year+1
        add('open-month',[(f'Eine Ausstellung in {city} im {name} {next_year}; der Tag ist offen.',target([
            fact('experience.activity','exhibition'),at,
            fact('time.date_start',day(f'{next_year}-{month:02}-01','GTE')),
            fact('time.date_end',day(end,'LTE'))],uncertainties=[{
                'description':'Der konkrete Besuchstag innerhalb des genannten Monats ist offen.',
                'relatedIds':['f3','f4']}]))for name,month,end in [
                ('Januar',1,f'{next_year}-01-31'),('April',4,f'{next_year}-04-30'),
                ('Juni',6,f'{next_year}-06-30'),('September',9,f'{next_year}-09-30')]],
            'Gesamten Monatsbereich erhalten, keinen bestimmten Besuchstag erfinden.')

        travel=[]
        for mode,scope,minutes,clause in [('bus','TRAVEL',12+scene,'Hinweg mit dem Bus'),
                ('on_foot','TRAVEL',18+scene,'Hinweg zu Fuss'),
                ('bus','AVAILABLE_TOTAL',55+scene,'Gesamtbesuch inklusive Hin- und Rückweg mit dem Bus'),
                ('on_foot','AVAILABLE_TOTAL',65+scene,'Gesamtbesuch inklusive Hin- und Rückweg zu Fuss')]:
            inc=['TRAVEL'] if scope=='TRAVEL' else ['TRAVEL','ACTIVITY','RETURN']
            travel.append((f'Zum Kino in {city}: {clause} höchstens {minutes} Minuten.',target([
                fact('experience.activity','cinema'),at,fact('travel.mode',mode),
                fact('time.duration',dict(number(minutes,'LTE','MINUTES'),measurementScope=scope,includes=inc))])))
        add('travel-scope',travel,'Hinreise ist nicht Gesamtbesuch; Transportart nicht durch weitere Arten erweitern.')

        seq=[]
        for reverse in [False,True]:
            for same in [False,True]:
                fs=[fact('experience.activity',activity_value),fact('food.meal',meal,subjects=['a2']),
                    fact('location.destination',city,subjects=['a1','a2'])]
                binds=[{'kind':'SEQUENCE','factIds':['f2','f1'] if reverse else ['f1','f2']}]
                if same:binds.append({'kind':'SAME_PLACE','factIds':['f1','f2']})
                first,second=(meal_de,activity+' spielen') if reverse else (activity+' spielen',meal_de)
                place='am selben Ort' if same else 'auch an einem anderen Ort möglich'
                seq.append((f'In {city} erst {first}, danach {second}, {place}.',target(fs,
                    [entity('a1','ACTIVITY'),entity('a2','ACTIVITY')],bindings=binds)))
        add('sequence-place',seq,'Aktivitätsreihenfolge und gleicher Ort sind getrennte Anforderungen.')

        dessert=['Apfelkuchen','Sorbet','Schokoladeneis'][scene]
        add('dessert-meal',[
            (f'In {city} nur {dessert}, eine volle Mahlzeit brauche ich nicht.',target([
                at,fact('food.dish',dessert),fact('food.meal','meal','NOT_REQUIRED')])),
            (f'In {city} {dessert} und eine volle Mahlzeit essen.',target([
                at,fact('food.dish',dessert),fact('food.meal','meal')])),
            (f'In {city} {dessert} essen.',target([at,fact('food.dish',dessert)])),
            (f'In {city} eine Mahlzeit essen, {dessert} ist nicht nötig.',target([
                at,fact('food.meal','meal'),fact('food.dish',dessert,'NOT_REQUIRED')]))],
            'Dessert allein bedeutet keine volle Mahlzeit; ausdrückliche zusätzliche Mahlzeit erhalten.')

        noise=[]
        for clause,mode in [('luut dörfs sii','NOT_REQUIRED'),('luut muess es sii','REQUIRED'),
                             ('am liebschte luut','PREFERRED'),('sicher nöd luut','EXCLUDED')]:
            noise.append((f'Es gmüetlichs Café z {city}, {clause}.',target([
                fact('offer.kind','CAFE'),at,fact('atmosphere.character','cozy'),
                fact('atmosphere.noise','loud',mode)])))
        add('allowed-noise',noise,'Laut erlaubt, Pflicht, Präferenz und Ausschluss auseinanderhalten.')

        dogs=[]
        for noun,value in [('mini Hündin','dogs_allowed'),('min Hund','dogs_allowed'),
                           ('min chline Hund','small_dogs_allowed'),('min grosse Hund','large_dogs_allowed')]:
            dogs.append((f'Ich möcht z {city} Tee trinke, {noun} muess mitdörfe.',target([
                fact('food.drink','tea'),at,fact('participation.permission',value)])))
        add('possessive-dog-size',dogs,'Mini ist Possessivpronomen; nur ausdrücklich genannte Hundegrösse einschränken.')

        hearing=[]
        for clause,mode in [('braucht zwingend','REQUIRED'),('hätte am liebsten','PREFERRED'),
                           ('braucht nicht unbedingt','NOT_REQUIRED'),('möchte keinesfalls nutzen:','EXCLUDED')]:
            es=[entity('a1','ACTIVITY'),entity('p1','PERSON',relation)]
            hearing.append((f'In {city} ins Theater mit Begleitperson {relation}; diese {clause} eine Höranlage.',
                target([fact('experience.activity','theatre'),at,
                    fact('people.relationship',relation,'CONTEXT',['p1']),
                    fact('participation.accessibility','hearing_loop',mode,['p1'])],es)))
        add('specific-accessibility',hearing,'Konkrete Höranlage erhalten, keine allgemeine Hilfe oder Diagnose erfinden.')

        deadline=[]
        for clause,key,op in [('fertig vor','time.clock_end','LT'),
                ('fertig spätestens um','time.clock_end','LTE'),
                ('Start nach','time.clock_start','GT'),('Start frühestens um','time.clock_start','GTE')]:
            duration=dict(number(22+scene,'LTE','MINUTES'),measurementScope='AVAILABLE_TOTAL',
                          includes=['TRAVEL','ACTIVITY','RETURN'])
            deadline.append((f'Für Tee am Bahnhof {city} habe ich höchstens {22+scene} Minuten; {clause} {time}.',
                target([fact('food.drink','tea'),fact('location.proximity',f'Bahnhof {city}'),
                    fact(key,clock(time,op)),fact('time.duration',duration)])))
        add('deadline-budget',deadline,'Bahnhofbezug, Zeitbudget und Start/Enddeadline gleichzeitig erhalten.')

        separate=[]
        for diet,clause in [('no_meat','isst kein Fleisch'),('vegetarian','isst vegetarisch'),
                            ('vegan','isst vegan'),('lactose_free','braucht laktosefreie Gerichte')]:
            es=[entity('a1','ACTIVITY'),entity('p0','PERSON','Ich'),entity('p1','PERSON',relation)]
            need=fact('food.dish','meat','EXCLUDED',['p1']) if diet=='no_meat' else fact('food.diet',diet,subjects=['p1'])
            separate.append((f'{meal_de} in {city}: Begleitperson {relation} {clause}, ich möchte Fisch.',
                target([fact('food.meal',meal),at,fact('people.role','self','CONTEXT',['p0']),
                    fact('people.relationship',relation,'CONTEXT',['p1']),need,
                    fact('food.dish','fish',subjects=['p0'])],es)))
        add('separate-person-food',separate,'Essensbedürfnisse an richtige Person binden, keine vegane Gesamtgruppe.')
    return rows


def integrated_repair_catalog():
    """Post-R3 composition gaps; exposed evaluations remain regression-only.

    Each scenario owns four contrasts and one split. Numeric child ages are
    attached to PERSON entities; GROUP membership and diet counts coexist.
    Semantic checks are dataset assertions, never a production prose parser.
    """
    rows=[]
    scenes=[('Gossau SG','2027-02-04','de',2,6,7,3,'17:35'),
            ('Chexbres','2027-02-19','de',3,9,8,2,'16:45'),
            ('Pratteln','2027-03-03','de-CH',2,4,6,2,'18:25'),
            ('St. Imier','2027-03-14','de-CH',1,8,9,4,'15:55'),
            ('Burgdorf','2027-04-06','de',2,7,8,3,'17:15'),
            ('Payerne','2027-04-23','de-CH',3,10,7,2,'19:05')]
    for scene,(city,today,locale,adults,age,total,subset,tm)in enumerate(scenes):
        split='TRAIN'if scene<4 else'DEV';ch=locale=='de-CH'
        ref={'now':today+'T12:00:00Z','timezone':'Europe/Zurich'}
        tomorrow=(date.fromisoformat(today)+timedelta(days=1)).isoformat()
        at=fact('location.destination',city)

        def add(family,variant,query,expected,required,**checks):
            checks=copy.deepcopy({'required':required,'forbidKeys':['budget.scope','budget.amount','budget.maximum','budget.target'],**checks})
            rows.append({'id':f'integrated-{family}-{scene}-{variant}',
                'scenarioGroup':f'integrated-{family}-{scene}','family':family,
                'split':split,'locale':locale,'query':query,'reference':ref,
                'rubric':family+': alle expliziten Werte, Rollen, Modalitäten und Bezüge erhalten.',
                'expected':expected,'semanticChecks':checks,
                'provenance':'POST_R3_COVERAGE_GAP_SYNTHETIC_CONTRAST',
                'independentHumanReview':False})

        for v,(na,ca)in enumerate([(adults,age),(adults,age+2),(adults+1,age),(adults+1,age+2)]):
            es=[entity('a1','ACTIVITY'),entity('g1','GROUP','Gesamtgruppe',['ga','p1']),
                entity('ga','GROUP','Erwachsene'),entity('p1','PERSON','Kind')]
            fs=[fact('food.meal','breakfast'),at,fact('people.count',number(na+1),subjects=['g1']),
                fact('people.count',number(na),subjects=['ga']),fact('people.relationship','adult','CONTEXT',['ga']),
                fact('people.relationship','child','CONTEXT',['p1']),fact('people.age',number(ca,unit='YEARS'),'CONTEXT',['p1'])]
            q=(f'Z {city} es Zmorge für {na} Erwachseni und es {ca}-jährigs Chind.'if ch else
               f'In {city} frühstücken mit {na} Erwachsenen und einem {ca}-jährigen Kind.')
            add('composition-age',v,q,target(fs,es),fs,entityKinds={'p1':'PERSON','ga':'GROUP'},
                entityMembers={'g1':['ga','p1']},exclusiveCounts={'g1':na+1,'ga':na},
                onlyScopes=[{'key':'people.age','subjectIds':['p1']}])

        for v,(n,diet)in enumerate([(subset,'vegan'),(subset+1,'vegan'),(subset,'vegetarian'),(subset+1,'vegetarian')]):
            es=[entity('a1','ACTIVITY'),entity('g1','GROUP','Gesamtgruppe',['gs','go']),
                entity('gs','GROUP','Ernährungsuntergruppe'),entity('go','GROUP','Übrige')]
            fs=[fact('offer.kind','RESTAURANT'),at,fact('people.count',number(total),subjects=['g1']),
                fact('people.count',number(n),subjects=['gs']),fact('people.count',number(total-n),'CONTEXT',['go']),
                fact('food.diet',diet,subjects=['gs'])]
            word='vegan'if diet=='vegan'else'vegetarisch'
            q=(f'Mir sind {total}, nume {n} devo ässed {word}; mir sueched es Restaurant z {city}.'if ch else
               f'Ein Restaurant in {city} für {total} Personen; davon essen nur {n} {word}.')
            add('counted-diet',v,q,target(fs,es),fs,entityMembers={'g1':['gs','go']},
                exclusiveCounts={'g1':total,'gs':n,'go':total-n},
                onlyScopes=[{'key':'food.diet','subjectIds':['gs']}])

        for v,(op,key)in enumerate([('GT','time.clock_start'),('GTE','time.clock_start'),('LT','time.clock_end'),('LTE','time.clock_end')]):
            if ch:
                clause=[f'morn nach {tm} is Kino',f'morn ab {tm} is Kino',
                        f'morn vor {tm} mit em Kinobesuech fertig sii',f'morn spätestens um {tm} mit em Kinobesuech fertig sii'][v]
                q=f'Ich möcht z {city} {clause}.'
            else:
                q=[f'Morgen nach {tm} ins Kino in {city}.',f'Morgen ab {tm} ins Kino in {city}.',
                   f'Morgen muss der Kinobesuch in {city} vor {tm} beendet sein.',
                   f'Morgen muss der Kinobesuch in {city} spätestens um {tm} beendet sein.'][v]
            fs=[fact('experience.activity','cinema'),at,fact('time.date',day(tomorrow)),fact(key,clock(tm,op))]
            add('calendar-clock',v,q,target(fs),fs,
                onlyScopes=[{'key':key,'subjectIds':['a1']}],
                forbidden=[fact(key,clock(tm,wrong))for wrong in ['EQ','LT','LTE','GT','GTE']if wrong!=op])

        for v in range(4):
            clauses=([ 'mir müend ohni Reservation chönne cho','mir wänd en Tisch reserviere chönne',
                       'mir wänd freiwillig reserviere chönne, aber au ohni Reservation cho',
                       'spontan cho isch nöd nötig']if ch else
                     ['wir müssen ohne Reservierung kommen können','wir möchten einen Tisch reservieren können',
                      'wir möchten freiwillig reservieren können und auch ohne Reservierung kommen können',
                      'spontaner Zugang ist nicht nötig'])
            booking=([fact('participation.booking','spontaneous')]if v==0 else
                     [fact('participation.booking','reservation')]if v==1 else
                     [fact('participation.booking','reservation'),fact('participation.booking','spontaneous')]if v==2 else
                     [fact('participation.booking','spontaneous','NOT_REQUIRED')])
            fs=[fact('offer.kind','RESTAURANT'),at,*booking]
            q=(f'Es Restaurant z {city}: 'if ch else f'Ein Restaurant in {city}: ')+clauses[v]+'.'
            add('booking-ability',v,q,target(fs),fs)

        for v in range(4):
            q=([f'Z {city} en Kafi vor Ort trinke, nöd zum Mitnäh.',
                f'Z {city} en Kafi zum Mitnäh; vor Ort trinke isch nöd nötig.',
                f'Z {city} eigets Brot mitbringe dörfe und det en Kafi chaufe.',
                f'Z {city} Brot und Kafi vom Aabieter chaufe.'][v]if ch else
               [f'In {city} Kaffee vor Ort trinken, nicht zum Mitnehmen.',
                f'In {city} Kaffee zum Mitnehmen; vor Ort konsumieren ist nicht nötig.',
                f'In {city} eigenes Brot mitbringen dürfen und dort Kaffee kaufen.',
                f'In {city} Brot und Kaffee vom Anbieter kaufen.'][v])
            fs=[at,fact('food.drink','coffee')]
            fs+=([fact('participation.format','on_site'),fact('participation.format','takeaway','EXCLUDED')]if v==0 else
                 [fact('participation.format','takeaway'),fact('participation.format','on_site','NOT_REQUIRED')]if v==1 else
                 [fact('participation.permission','own_food')]if v==2 else[fact('food.dish','bread')])
            forbidden=[fact('participation.permission','own_food','EXCLUDED')]if v==0 else [fact('food.dish','bread')]if v==2 else[]
            add('format-own-food',v,q,target(fs),fs,forbidden=forbidden)

        for v,mode in enumerate(['NOT_REQUIRED','REQUIRED','PREFERRED','EXCLUDED']):
            clause=(['luut dörfs sii','luut muess es sii','am liebschte luut','sicher nöd luut'][v]if ch else
                    ['laut darf es sein','laut muss es sein','am liebsten laut','keinesfalls laut'][v])
            fs=[fact('offer.kind','CAFE'),at,fact('atmosphere.character','cozy'),fact('atmosphere.noise','loud',mode)]
            q=(f'Es gmüetlichs Café z {city}; 'if ch else f'Ein gemütliches Café in {city}; ')+clause+'.'
            add('noise-modality',v,q,target(fs),fs,
                forbidden=[fact('atmosphere.noise','quiet',m)for m in ['REQUIRED','PREFERRED']])

        for v in range(4):
            clause=(['es ganzes Esse bruuch ich nöd','ich wott au es ganzes Esse','es ganzes Esse chunnt uf kei Fall infrag',''][v]if ch else
                    ['eine volle Mahlzeit brauche ich nicht','ich möchte zusätzlich eine volle Mahlzeit',
                     'eine volle Mahlzeit kommt auf keinen Fall infrage',''][v])
            fs=[at,fact('food.dish','Sorbet')]
            if v<3:fs.append(fact('food.meal','meal',['NOT_REQUIRED','REQUIRED','EXCLUDED'][v]))
            forbidden=[fact('food.meal','meal',m)for m in ['REQUIRED','EXCLUDED','NOT_REQUIRED']if v==3 or m!=['NOT_REQUIRED','REQUIRED','EXCLUDED'][v]]
            q=(f'Z {city} es Sorbet ässe'if ch else f'In {city} Sorbet essen')+(f'; {clause}.'if clause else'.')
            add('dessert-modality',v,q,target(fs),fs,forbidden=forbidden)

        for v,(nb,nn)in enumerate([(2,1),(1,2),(3,1),(1,3)]):
            es=[entity('a1','ACTIVITY'),entity('g1','GROUP','Gesamtgruppe',['gb','gn']),
                entity('gb','GROUP','Biertrinkende'),entity('gn','GROUP','Alkoholfrei Trinkende')]
            fs=[at,fact('people.count',number(nb+nn),subjects=['g1']),fact('people.count',number(nb),subjects=['gb']),
                fact('people.count',number(nn),subjects=['gn']),fact('food.drink','beer',subjects=['gb']),
                fact('food.drink','alcohol_free_drinks',subjects=['gn'])]
            q=(f'Mir sind {nb+nn} z {city}: {nb} wänd Bier, {nn} bruuched alkoholfreii Getränk.'if ch else
               f'Für {nb+nn} Personen in {city}: {nb} möchten Bier, {nn} brauchen alkoholfreie Getränke.')
            add('counted-drinks',v,q,target(fs,es),fs,entityMembers={'g1':['gb','gn']},
                exclusiveCounts={'g1':nb+nn,'gb':nb,'gn':nn},
                onlyScopes=[{'key':'food.drink','value':{'text':'beer'},'subjectIds':['gb']},
                            {'key':'food.drink','value':{'text':'alcohol_free_drinks'},'subjectIds':['gn']}])

        for v in range(4):
            fs=[fact('food.drink','coffee'),at]
            if v==3:
                fs.append(fact('offer.area','outdoor','PREFERRED'))
                add('weather-area',v,f'Kaffee in {city}, draussen wäre schön, drinnen geht auch.',target(fs),fs)
                continue
            state='DRY'if v in [1,2]else'RAIN';first='outdoor'if state=='DRY'else'indoor';second='indoor'if first=='outdoor'else'outdoor'
            fs.append(fact('offer.area',first))
            if v!=2:fs.append(fact('offer.area',second))
            branch={'kind':'IF','conditionFactId':'w1','then':leaf(3),'else':None if v==2 else leaf(4)}
            q=([f'Kaffee in {city}: bei Regen drinnen, sonst draussen.',
                f'Kaffee in {city}: bei Trockenheit draussen, sonst drinnen.',
                f'Kaffee in {city}: bei Trockenheit draussen; bei Regen ist der Bereich noch offen.'][v])
            if ch:q=q.replace('bei Regen','wenns rägnet').replace('bei Trockenheit','wenns troche isch')
            expected=target(fs,logic={'kind':'ALL','children':[leaf(1),leaf(2),branch]},weatherConditions=[{
                'id':'w1','basis':'EXPLICIT','subjectIds':[],'state':state,'detail':None,'role':'CONDITIONAL'}])
            add('weather-area',v,q,expected,fs,conditionalAreas={'conditionId':'w1','state':state,
                'then':[first],'else':[]if v==2 else[second],'commonFactIds':['f1','f2']})
    return rows


CALIBRATED_PROVENANCE = 'POST_R4_CALIBRATED_SEMANTIC_CONTRAST'
SWISS_PROVENANCE = 'POST_R4_AUTHORED_SWISS_LANGUAGE_BRIDGE'


def calibrated_repair_catalog():
    """Decision-relevant, truthful gold; held-out groups never become TRAIN.

    Dialect examples are authored written language, not native-speaker evidence.
    Ignore incidental roles in evaluation, while preserving faithful training gold.
    """
    rows=[]
    scenes=[('Männedorf','2028-02-07'),('Grenchen','2028-03-13'),
            ('Boudry','2028-04-10'),('Altstätten','2028-05-08'),
            ('Münchenbuchsee','2028-06-12'),('Nidau','2028-07-10')]
    for scene,(city,today) in enumerate(scenes):
        ref={'now':today+'T11:00:00Z','timezone':'Europe/Zurich'}
        tomorrow=(date.fromisoformat(today)+timedelta(days=1)).isoformat()
        for variant in range(4):
            ch=variant>=2; other=['Olten','Biel','Thun','Zug'][variant]
            at=fact('location.destination',city)
            def add(family,q,fs,**extra):
                checks={'required':copy.deepcopy(fs)}
                if family!='per-person-budget':checks['forbidKeys']=['budget.scope','budget.amount','budget.maximum','budget.target']
                rows.append({'id':f'calibrated-{family}-{scene}-{variant}',
                    'scenarioGroup':f'calibrated-{family}-{scene}','family':family,
                    'split':'TRAIN' if scene<4 else 'DEV','locale':'de-CH' if ch else 'de',
                    'query':q,'reference':ref,'rubric':family+': nur relevante explizite Bedürfnisse, Ort und Modalität treu erhalten.',
                    'expected':target(fs,**extra),'semanticChecks':checks,
                    'provenance':CALIBRATED_PROVENANCE,'independentHumanReview':False})
            # Reverse origin and destination across contrasting variants.
            dest,origin=(city,other) if variant%2==0 else (other,city)
            add('destination-origin',f'I bi z {origin}, aber z {dest} wett i z Mittag ässe.' if ch else
                f'Ich bin in {origin}, Mittagessen suche ich in {dest}.',
                [fact('food.meal','lunch'),fact('location.destination',dest)])
            add('destination-later',f'Z {city} en Tee trinke; erscht spöter gahts nach {other}.' if ch else
                f'Tee trinken in {city}; erst anschliessend fahre ich nach {other}.',[at,fact('food.drink','tea')])
            cuisine=['Greek','Turkish','Indian','Thai'][variant]
            word=['griechisches','türkisches','indisches','thailändisches'][variant]
            add('explicit-restaurant',f'Es {word} Restaurant z {city} fürs Znacht.' if ch else
                f'Ein {word} Restaurant in {city} zum Abendessen.',[at,fact('offer.kind','RESTAURANT'),fact('food.cuisine',cuisine),fact('food.meal','dinner')])
            dog=['min Hund','mini Hündin','min chliine Hund','min grosse Hund'][variant]
            add('dog-possessive',f'Z {city} im Café en Kafi trinke, {dog} muess mitdörfe.' if ch else
                f'Kaffee im Café in {city}, mein {"kleiner Hund" if variant%2==0 else "Hund"} muss mitdürfen.',
                [at,fact('offer.kind','CAFE'),fact('food.drink','coffee'),fact('participation.permission',
                    ['small_dogs_allowed','dogs_allowed','small_dogs_allowed','large_dogs_allowed'][variant])])
            amount=27+scene+variant
            add('per-person-budget',f'Für weniger als {amount} Stutz pro Chopf z {city} zmittag ässe.' if ch else
                f'Mittagessen in {city} für weniger als {amount} Franken pro Person.',
                [at,fact('food.meal','lunch'),fact('budget.maximum',money(amount,'LT')),
                 fact('budget.scope',{'scope':'PER_PERSON'},'CONTEXT',[])])
            meal=['breakfast','lunch','dinner','breakfast'][variant]
            word=['Frühstück','Mittagessen','Znacht','Zmorge'][variant]
            n=2+variant
            add('children-absent',f'Mir gönd z {n} z {city} zum {word}, d Chind bliibed dehei.' if ch else
                f'{word} in {city} für {n} Erwachsene, die Kinder bleiben zu Hause.',
                [at,fact('food.meal',meal),fact('people.count',number(n),subjects=['g1'])],
                entities=[entity('a1','ACTIVITY'),entity('g1','GROUP','Teilnehmende')])
            mode=['NOT_REQUIRED','REQUIRED','NOT_REQUIRED','EXCLUDED'][variant]
            clause=['eine Mahlzeit ist nicht nötig','zusätzlich eine volle Mahlzeit essen','es ganzs Esse bruuche mer nöd','sicher kei ganzs Esse'][variant]
            add('food-not-needed',f'In {city} ein Sorbet essen; {clause}.',
                [at,fact('food.dish','Sorbet'),fact('food.meal','meal',mode)])
            clause=['eigene Nüsse essen dürfen','Brot beim Anbieter kaufen','eigets Brot mitbringe dörfe','Nüss bim Aabieter chaufe'][variant]
            fs=[at,fact('food.drink','coffee'),fact('participation.permission','own_food') if variant%2==0 else fact('food.dish','bread' if variant==1 else 'Nüsse')]
            add('own-food-purchase',f'In {city} Kaffee kaufen und {clause}.',fs)
            act=['chess','salsa','chess','salsa'][variant];word='Schach spielen' if act=='chess' else 'Salsa tanzen'
            add('activity-required',f'Z {city} {word}; es Esse bruuchts nöd.' if ch else
                f'In {city} {word}; Essen ist nicht nötig.',[at,fact('experience.activity',act),fact('food.meal','meal','NOT_REQUIRED')])
            add('self-painting',f'Z {city} sälber {"e Tass" if variant==2 else "e Vase"} us Keramik aamaale.' if ch else
                f'In {city} {"eine Tasse" if variant==0 else "eine Vase"} aus Keramik selbst bemalen.',[at,fact('experience.activity','ceramic_painting')])
            # Both are faithful group needs, without inventing a family role.
            n=4+variant
            add('group-accessibility',f'Mir sind z {n} z {city}, fürs Theater bruuchts e Höralag.' if ch else
                f'Theater in {city} für {n} Personen mit einer Höranlage.',
                [at,fact('experience.activity','theatre'),fact('people.count',number(n),subjects=['g1']),fact('participation.accessibility','hearing_loop')],
                entities=[entity('a1','ACTIVITY'),entity('g1','GROUP','Teilnehmende')])
            tm=f'{16+variant}:35';op='GT' if variant%2==0 else 'GTE'
            add('tomorrow-start',f'Morn {"nach" if op=="GT" else "ab"} {tm} z {city} is Kino.' if ch else
                f'Morgen {"nach" if op=="GT" else "ab"} {tm} ins Kino in {city}.',
                [at,fact('experience.activity','cinema'),fact('time.date',day(tomorrow)),fact('time.clock_start',clock(tm,op))])
            op='LT' if variant%2==0 else 'LTE'
            add('today-end',f'Hüt {"vor" if op=="LT" else "spötischtens um"} {tm} muess dr Museumsbsuech z {city} fertig sii.' if ch else
                f'Heute muss der Museumsbesuch in {city} {"vor" if op=="LT" else "spätestens um"} {tm} beendet sein.',
                [at,fact('offer.kind','MUSEUM'),fact('time.date',day(today)),fact('time.clock_end',clock(tm,op))])
            mode=['NOT_REQUIRED','PREFERRED','NOT_REQUIRED','EXCLUDED'][variant]
            clause=['laut darf es sein','am liebsten laut','luut dörfs sii','sicher nöd luut'][variant]
            add('optional-noise',f'Ein gemütliches Café in {city}; {clause}.',
                [at,fact('offer.kind','CAFE'),fact('atmosphere.character','cozy'),fact('atmosphere.noise','loud',mode)])
            add('booking-spontaneous',f'Es Restaurant z {city}, wo mer {"ohni Reservation ane cha" if variant==2 else "spontan verbiicho cha"}.' if ch else
                f'Ein Restaurant in {city}, das {"ohne Reservierung besucht werden kann" if variant==0 else "spontan zugänglich sein muss"}.',
                [at,fact('offer.kind','RESTAURANT'),fact('participation.booking','spontaneous')])
            lang=['Italian','Spanish','French','English'][variant]
            words=['Italienisch','Spanisch','Französisch','Englisch'][variant]
            add('film-language',f'Z {city} is Kino, dr Film söll uf {words} sii.' if ch else
                f'In {city} ins Kino, mit einem Film auf {words}.',
                [at,fact('experience.activity','cinema'),fact('participation.language',lang)])
    return rows


def swiss_language_catalog():
    """960 original written examples; six spelling styles, no speaker provenance.

    Each style has eight task families and five distinct city/calendar groups.
    Its fifth group is DEV; no speaker/dialect authenticity is claimed.
    """
    rows=[]
    # Stylistic variety is explicit. These are deliberately not certified dialect labels.
    styles=[('written-eastern','Ich möcht','Mir sind','nöd','hüt','morn','en Kafi','Zmorge','Zmorge'),
            ('written-bern-like','I wett','Mir si','nid','hüt','morn','e Kafi','Zmorge','Zmorge'),
            ('written-basel-like','I möcht','Mir sin','nit','hüt','morn','e Kaffi','Zmorge','Zmorge'),
            ('written-central','Ech wett','Mer send','ned','höt','morn','en Kafi','Zmorge','Zmorge'),
            ('written-western','I wett','Mir sii','nid','hüt','moru','en Kafi','Zmorge','Zmorge'),
            ('written-mixed','Ich wott','Mir sind','nöd','hüt','morn','en Kaffee','Zmittag','Zmittag')]
    cities=[['Adliswil','Bülach','Dielsdorf','Dürnten','Embrach'],
            ['Langnau im Emmental','Lyss','Münsingen','Spiez','Ins'],
            ['Aesch BL','Allschwil','Liestal','Reinach BL','Therwil'],
            ['Ebikon','Horw','Malters','Sursee','Ruswil'],
            ['Susten','Leuk','Visp','Brig','Raron'],
            ['Lenzburg','Frick','Mellingen','Rheinfelden','Seon']]
    number_words=['zwöi','drü','vier','füüf','sächs','sibe','acht','nüün']
    for style,(profile,want,we,neg,todayword,tomorrowword,coffee,_,__) in enumerate(styles):
        for scene,city in enumerate(cities[style]):
            today=(date(2029,1,8)+timedelta(days=7*(style*5+scene))).isoformat()
            tomorrow=(date.fromisoformat(today)+timedelta(days=1)).isoformat()
            ref={'now':today+'T11:00:00Z','timezone':'Europe/Zurich'}
            for variant in range(4):
                at=fact('location.destination',city);n=2+((scene+variant+style)%8);nw=number_words[n-2]
                def add(family,q,fs,**extra):
                    rows.append({'id':f'swiss-{style}-{family}-{scene}-{variant}',
                        'scenarioGroup':f'swiss-{style}-{family}-{scene}','family':'swiss-'+family,
                        'split':'TRAIN' if scene<4 else 'DEV','locale':'de-CH','authoredStyle':profile,
                        'nativeDialectProvenanceVerified':False,'query':q,'reference':ref,
                        'rubric':family+': Schweizer Ausdruck wahrheitsgetreu auf Suchbedürfnis abbilden.',
                        'expected':target(fs,**extra),'semanticChecks':{'required':copy.deepcopy(fs)},
                        'provenance':SWISS_PROVENANCE,'independentHumanReview':False})
                # Regional vocabulary with meaningful task variation.
                word,meal=[('es Zmorge','breakfast'),('z Mittag','lunch'),('es Znacht','dinner'),('en Zvieri','snacks')][variant]
                add('meal-lexicon',f'{want} z {city} {word} ässe.',[at,fact('food.meal',meal)])
                add('spoken-numbers',f'{we} z {nw} und wänd z {city} {coffee} trinke.',
                    [at,fact('food.drink','coffee'),fact('people.count',number(n),subjects=['g1'])],
                    entities=[entity('a1','ACTIVITY'),entity('g1','GROUP','Teilnehmende')])
                amount=21+style*3+scene+variant;op='LT' if variant%2==0 else 'LTE'
                limit='weniger als' if op=='LT' else 'höchschtens'
                add('money-chopf',f'{want} z {city} für {limit} {amount} Stutz pro Chopf z Mittag ässe.',
                    [at,fact('food.meal','lunch'),fact('budget.maximum',money(amount,op)),fact('budget.scope',{'scope':'PER_PERSON'},'CONTEXT',[])])
                other=['Baden','Zug','Thun','Wil'][variant]
                add('origin-destination',f'{want} z {city} go ässe, au wenn i grad z {other} bi.',[at,fact('food.meal','meal')])
                dayword=tomorrowword if variant%2 else todayword;datevalue=tomorrow if variant%2 else today
                tm=f'{15+variant}:20';op='GT' if variant<2 else 'GTE'
                add('calendar-language',f'{want} {dayword} {"nach" if op=="GT" else "ab"} {tm} z {city} en Film luege.',
                    [at,fact('experience.activity','cinema'),fact('time.date',day(datevalue)),fact('time.clock_start',clock(tm,op))])
                mode,clause=[('NOT_REQUIRED',f'WLAN bruuche mer {neg}'),('REQUIRED','WLAN muess es ha'),
                             ('PREFERRED','WLAN wär schön'),('EXCLUDED','sicher ohni WLAN')][variant]
                add('negation-modality',f'{want} z {city} i nes Café; {clause}.',
                    [at,fact('offer.kind','CAFE'),fact('offer.facility','wifi',mode)])
                food=['Brot','Nüss','Sandwiches','Znüni'][variant]
                add('own-provisions',f'{want} z {city} {coffee} chaufe und eigets {food} mitbringe dörfe.',
                    [at,fact('food.drink','coffee'),fact('participation.permission','own_food')])
                dog,value=[('min Hund','dogs_allowed'),('mini Hündin','dogs_allowed'),
                           ('min chliine Hund','small_dogs_allowed'),('min grosse Hund','large_dogs_allowed')][variant]
                add('possessive-animal',f'{want} z {city} i nes Café, {dog} muess mitdörfe.',
                    [at,fact('offer.kind','CAFE'),fact('participation.permission',value)])
    return rows


POLISH_PROVENANCE = 'POST_R4_SWISS_ALIAS_PRIORITY_POLISH'


def swiss_polish_catalog():
    """Pre-generation coverage supplement, never copied evaluation answers.

    Locality pairs are public language knowledge. Priority is represented as
    two soft facts plus a faithful extension: V7 has no numeric priority field.
    """
    pairs=[('Winti','Winterthur'),('Bärn','Bern'),('Luzärn','Luzern'),('Oensinge','Oensingen'),
           ('Weese','Weesen'),('Lache','Lachen'),('Schaffhuuse','Schaffhausen'),('Sangalle','St. Gallen'),
           ('Münsinge','Münsingen'),('Dietike','Dietikon'),('Basell','Basel'),('Rieche','Riehen'),
           ('Wohle','Wohlen'),('Einsiedle','Einsiedeln'),('Murte','Murten')]
    cities=['Wallisellen','Zollikon','Dietlikon','Dübendorf','Pfäffikon ZH','Effretikon','Hinwil','Wald ZH',
            'Turbenthal','Volketswil','Uetikon am See','Meilen','Hombrechtikon','Fehraltorf','Bauma']
    rows=[]
    for scene,((alias,city),other) in enumerate(zip(pairs,cities)):
        today=(date(2030,1,7)+timedelta(days=7*scene)).isoformat()
        ref={'now':today+'T11:00:00Z','timezone':'Europe/Zurich'}
        split='TRAIN' if scene<10 else 'DEV'
        for v in range(4):
            def add(family,q,fs,**extra):
                expected=target(fs,**extra)
                checks={'required':copy.deepcopy(fs)}
                if 'extensions'in extra:checks['requiredExtensions']=[{'description':x['description'],'modality':x['modality']}for x in extra['extensions']]
                rows.append({'id':f'polish-{family}-{scene}-{v}','scenarioGroup':f'polish-{family}-{scene}',
                    'family':'polish-'+family,'split':split,'locale':'de-CH' if family.startswith('alias')or (family in ('relative-priority','equipment-polarity')and v>=2) else 'de',
                    'query':q,'reference':ref,'expected':expected,'semanticChecks':checks,
                    'rubric':'Explizite Sprache, Ort, Umfang und Modalität bewahren; keine zusätzliche Pflicht erfinden.',
                    'provenance':POLISH_PROVENANCE,'independentHumanReview':False})
            drink,word=[('coffee','en Kafi'),('tea','en Tee'),('beer','es Bier'),('apple_juice','en Öpfelsaft')][v]
            add('alias-origin',f'I bi grad z {other}, zum {word} trinke wett i aber nach {alias}.',
                [fact('location.destination',city),fact('food.drink',drink)])
            n,numberword,meal,mealword=[(6,'sächs','breakfast','Zmorge'),(2,'zwöi','lunch','Zmittag'),
                                       (3,'drü','dinner','Znacht'),(5,'füüf','breakfast','Zmorge')][v]
            add('alias-party',f'Für eus {numberword} suechi z {alias} es guets {mealword}.',
                [fact('location.destination',city),fact('food.meal',meal),fact('people.count',number(n),subjects=['g1'])],
                entities=[entity('a1','ACTIVITY'),entity('g1','GROUP','Teilnehmende')])
            dog,value=[('min Hund','dogs_allowed'),('mini Hündin','dogs_allowed'),('min chliine Hund','small_dogs_allowed'),('min grosse Hund','large_dogs_allowed')][v]
            add('alias-animal',f'Mir wänd z {alias} i nes Café, wo {dog} mitdörf.',
                [fact('location.destination',city),fact('offer.kind','CAFE'),fact('participation.permission',value)])
            delta,when,tm,op=[(5,'am Samschtig','18:25','GT'),(6,'am Sunntig','16:15','GTE'),
                              (1,'morn','17:45','GT'),(0,'hüt','19:10','GTE')][v]
            visitday=(date.fromisoformat(today)+timedelta(days=delta)).isoformat()
            add('alias-calendar',f'Ich wett {when} {"nach" if op=="GT" else "ab"} {tm} z {alias} en Film go luege.',
                [fact('location.destination',city),fact('experience.activity','cinema'),fact('time.date',day(visitday)),fact('time.clock_start',clock(tm,op))])
            # Comparatives remain soft. An extension preserves ordering without
            # falsely turning the higher preference into an eligibility rule.
            first,second,description=[('garden','window_seat','Ein Garten ist wichtiger als ein Fensterplatz.'),
                ('window_seat','garden','Ein Fensterplatz ist wichtiger als ein Garten.'),
                ('quiet','view','Ruhe ist wichtiger als die Aussicht.'),
                ('view','quiet','Die Aussicht ist wichtiger als Ruhe.')][v]
            def preference(value):return fact('atmosphere.noise' if value=='quiet' else 'offer.facility',value,'PREFERRED')
            q=f'Ein Café in {other}; {description}' if v<2 else f'Es Café z {other}; '+('Rueh isch wichtiger als d Ussicht.'if v==2 else 'D Ussicht isch wichtiger als Rueh.')
            add('relative-priority',q,[fact('offer.kind','CAFE'),fact('location.destination',other),preference(first),preference(second)],
                extensions=[{'id':'x1','modality':'PREFERRED','basis':'EXPLICIT','subjectIds':['a1'],'description':description}])
            mode,clause=[('NOT_REQUIRED','eigene Schläger sind nicht nötig'),('EXCLUDED','eigene Schläger sind ausdrücklich verboten'),
                         ('REQUIRED','eigeti Schläger muess mer mitbringe dörfe'),('PREFERRED','am liebschte wott i eigeti Schläger mitbringe')][v]
            add('equipment-polarity',f'Minigolf in {other} mit Schlägerverleih; {clause}.',
                [fact('location.destination',other),fact('experience.activity','minigolf'),fact('offer.service','equipment_rental'),fact('participation.permission','own_equipment',mode)])
            minutes=38+scene+v;scope='ACTIVITY' if v%2==0 else 'AVAILABLE_TOTAL';op='LT' if v<2 else 'LTE';limit='weniger als'if op=='LT'else'höchstens'
            clause=f'die Führung selbst soll {limit} {minutes} Minuten dauern'if scope=='ACTIVITY'else f'ich habe inklusive Hin- und Rückweg {limit} {minutes} Minuten Zeit'
            add('duration-scope',f'Eine Schlossführung in {other}: {clause}.',
                [fact('location.destination',other),fact('experience.activity','castle_tour'),
                 fact('time.duration',dict(number(minutes,op,'MINUTES'),measurementScope=scope,includes=['ACTIVITY']if scope=='ACTIVITY'else['TRAVEL','ACTIVITY','RETURN']))])
            language,audio,subtitle=[('Italian','Italienisch','Deutsch'),('French','Französisch','Englisch'),
                                      ('Spanish','Spanisch','Französisch'),('English','Englisch','Italienisch')][v]
            description=f'Der Film muss im Originalton auf {audio} mit Untertiteln auf {subtitle} gezeigt werden.'
            add('original-film-language',f'Kino in {other}: Originalton {audio}, Untertitel {subtitle}.',
                [fact('location.destination',other),fact('experience.activity','cinema'),fact('participation.language',language)],
                extensions=[{'id':'x1','modality':'REQUIRED','basis':'EXPLICIT','subjectIds':['a1'],'description':description}])
    return rows


def swiss_language_diagnostic_catalog():
    """Exposed failure reproducers; never training rows or independent accuracy.

    Two languages share one gold graph per family. Two place families also
    cross language and canonical/dialect place spelling in a 2x2 design.
    Written examples are authored; native-speaker provenance is not claimed.
    """
    ref = {'now': '2028-11-06T11:00:00Z', 'timezone': 'Europe/Zurich'}
    group = [entity('a1', 'ACTIVITY'), entity('g1', 'GROUP', 'Teilnehmende')]
    specs = [
        ('party-child', 'fresh-r5-054',
         'Frühstück in Bülach für zwei Erwachsene und ein vierjähriges Kind.',
         'Es Zmorge z Bülach für zwöi Erwachseni und es vierjährigs Chind.',
         target([fact('location.destination', 'Bülach'), fact('food.meal', 'breakfast'),
                 fact('people.count', number(3), subjects=['g1']),
                 fact('people.count', number(2), subjects=['ga']),
                 fact('people.relationship', 'adult', 'CONTEXT', ['ga']),
                 fact('people.relationship', 'child', 'CONTEXT', ['p1']),
                 fact('people.age', number(4, unit='YEARS'), 'CONTEXT', ['p1'])],
                entities=[entity('a1', 'ACTIVITY'), entity('g1', 'GROUP', 'Gesamtgruppe', ['ga', 'p1']),
                          entity('ga', 'GROUP', 'Erwachsene'), entity('p1', label='Kind')]),
         'Frühstück Bülach für drei, davon Kind vier; keine Zweiergesamtgruppe.'),
        ('place-riehen', 'fresh-r5-061',
         'Ein Restaurant in Riehen, das ich auch ohne Reservierung besuchen kann.',
         'Es Restaurant z Rieche wo mer au ohni Reservierig ane cha.',
         target([fact('location.destination', 'Riehen'), fact('offer.kind', 'RESTAURANT'),
                 fact('participation.booking', 'spontaneous')]),
         'Restaurant Riehen mit spontanem Zugang; Zielort muss die Suche einschränken.'),
        ('shared-table', 'fresh-r5-074',
         'Wir sind zu viert in Gampel und möchten einen gemeinsamen Tisch für alle.',
         'Wier sii z viert z Gampel und wend en Tisch für alli zäme.',
         target([fact('location.destination', 'Gampel'),
                 fact('people.count', number(4), subjects=['g1']),
                 fact('offer.usage', 'Ein gemeinsamer Tisch für alle vier Personen')], entities=group),
         'Gampel, vier Personen und gemeinsamer Tisch; keine erfundene Reservierungspflicht.'),
        ('rain-branches', 'fresh-r5-084',
         'In Winterthur Tee trinken: bei Regen drinnen, sonst draussen.',
         'Z Winterthur Tee trinke: bi Räge dinne, suscht dusse.',
         target([fact('location.destination', 'Winterthur'), fact('food.drink', 'tea'),
                 fact('offer.area', 'indoor'), fact('offer.area', 'outdoor')],
                logic={'kind': 'ALL', 'children': [leaf(1), leaf(2),
                    {'kind': 'IF', 'conditionFactId': 'w1', 'then': leaf(3), 'else': leaf(4)}]},
                weatherConditions=[{'id': 'w1', 'basis': 'EXPLICIT', 'subjectIds': [],
                    'state': 'RAIN', 'detail': None, 'role': 'CONDITIONAL'}]),
         'Tee Winterthur; Regen innen, sonst aussen; keine unbedingte oder umgekehrte Bereichspflicht.'),
        ('place-einsiedeln', 'fresh-r5-097',
         'Ein Essen in Einsiedeln, für das keine Mitgliedschaft erforderlich ist.',
         'Z Einsiedle eis ässe, aber sicher ohni dass mer Mitglied muess sii.',
         target([fact('location.destination', 'Einsiedeln'), fact('food.meal', 'meal'),
                 fact('participation.permission', 'membership', 'NOT_REQUIRED')]),
         'Essen Einsiedeln ohne Mitgliedschaftspflicht; keine erfundene Einsamkeitsanforderung.'),
        ('diet-party', 'fresh-r5-093',
         'Ein Restaurant in Chur mit laktosefreien Gerichten für uns sechs; zwei brauchen diese Auswahl.',
         'Z Chur es Restaurant mit laktosefreie Gricht für eus sächs, zwöi devo bruuches.',
         target([fact('location.destination', 'Chur'), fact('offer.kind', 'RESTAURANT'),
                 fact('people.count', number(6), subjects=['g1']), fact('food.diet', 'lactose_free')], entities=group),
         'Restaurant Chur für sechs mit laktosefreiem Angebot; genaue Zweierzuordnung nachrangig.'),
        ('tomorrow', 'fresh-r5-058',
         'Morgen nach 20:05 ins Kino in Zofingen.',
         'Morn nach 20:05 is Kino z Zofinge.',
         target([fact('location.destination', 'Zofingen'), fact('experience.activity', 'cinema'),
                 fact('time.date', day('2028-11-07')), fact('time.clock_start', clock('20:05', 'GT'))]),
         'Kino Zofingen am 7. November 2028 strikt nach 20:05.'),
        ('course-polarity', 'fresh-r5-067',
         'In St. Gallen Salsa tanzen, ein Kurs ist nicht erforderlich.',
         'Z St. Galle möcht i Salsa tanze, en Kurs isch nöd nötig.',
         target([fact('location.destination', 'St. Gallen'), fact('experience.activity', 'salsa'),
                 fact('participation.format', 'course', 'NOT_REQUIRED')]),
         'Salsa St. Gallen verbindlich; Kurs nicht erforderlich statt ausgeschlossen oder bevorzugt.'),
        ('possessive-dog', 'fresh-r4-091',
         'Meine Hündin muss ins Café in Rolle mitdürfen; ihre Grösse ist unbekannt.',
         'Mini Hündin muess is Café z Rolle dörfe, d Grössi weiss mer nöd.',
         target([fact('location.destination', 'Rolle'), fact('offer.kind', 'CAFE'),
                 fact('participation.permission', 'dogs_allowed')]),
         'Café Rolle mit Hundeerlaubnis; mini ist meine, keine Grössen-/Altersklasse erfinden.'),
        ('absent-children', 'fresh-r5-057',
         'Wir gehen zu zweit in Sarnen essen, die Kinder bleiben zu Hause.',
         'Mir gönd z zweit z Sarnen go ässe, d Chind bliibed dehei.',
         target([fact('location.destination', 'Sarnen'), fact('food.meal', 'meal'),
                 fact('people.count', number(2), subjects=['g1'])], entities=group),
         'Essen Sarnen für zwei; abwesende Kinder nicht zählen, keine Adults-only-Pflicht.'),
    ]
    rows = []
    for family, source, de, ch, gold, rubric in specs:
        variants = [('de', de), ('ch', ch)]
        if family == 'place-riehen':
            variants += [('de-alias', de.replace('Riehen', 'Rieche')),
                         ('ch-canonical', ch.replace('Rieche', 'Riehen'))]
        if family == 'place-einsiedeln':
            variants += [('de-alias', de.replace('Einsiedeln', 'Einsiedle')),
                         ('ch-canonical', ch.replace('Einsiedle', 'Einsiedeln'))]
        for variant, query in variants:
            rows.append({'id': f'swiss-pair-{family}-{variant}', 'family': family,
                         'variant': variant, 'sourceCaseId': source, 'split': 'DIAGNOSTIC',
                         'query': query, 'reference': copy.deepcopy(ref), 'rubric': rubric,
                         'expected': copy.deepcopy(gold), 'independentTest': False,
                         'nativeDialectProvenanceVerified': False, 'trainingUse': 'FORBIDDEN'})
    return rows
