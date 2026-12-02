import {expect,test,type Page,type Route} from '@playwright/test';
import {emptyExperienceConditions,emptyExperienceProfile,type ExperienceProfile,type ExperienceOffer} from '@backyrd/world-knowledge-core';
import {mockOwner,spotId} from './helpers/spot-authoring';
const c=emptyExperienceConditions();
const answer=(value:unknown)=>({claimId:'seed',knowledgeState:'KNOWN_VALUE',visibility:'PUBLIC',value});
const offer=(kind:string,name:string,id=kind):ExperienceOffer=>({id,kind,name,areaIds:[],properties:[],prices:[],schedule:[],validFrom:null,validUntil:null});
const nav=(page:Page)=>page.getByRole('navigation',{name:'Spot und Angebote'});
const form=(page:Page)=>page.locator('.wk-open-form');
async function open(page:Page){await page.goto(`/owner/spots/${spotId}`);await expect(nav(page)).toBeVisible();}
async function noOverflow(page:Page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}

for(const width of [320,390,1280])test(`Offene Spotpflege: Museum mit Café und vollständiger Datenerhaltung bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:900});
 const visit={...offer('PERMANENT_EXHIBITION','Sammlung'),areaIds:['historic'],properties:[{key:'custom.detail',label:'Treffpunkt',state:'KNOWN' as const,value:'Eingang rechts',conditions:{...c,weekdays:[6]}},{key:'participation.booking',label:null,state:'UNKNOWN' as const,value:null,conditions:c},{key:'participation.age_suitability',label:null,state:'NOT_APPLICABLE' as const,value:null,conditions:c}],prices:[{label:'Eintritt',min:12,max:12,currency:'CHF',basis:'PER_PERSON' as const,minimumAge:null,maximumAge:null,mandatoryFeesIncluded:true,includes:'Eintritt',conditions:c}],schedule:[{weekday:2,start:'10:00',end:'17:00'}]};
 const profile:ExperienceProfile={...emptyExperienceProfile('MUSEUM'),reviewed:true,areas:[{id:'historic',kind:'EXHIBITION',name:'Saal mit Stufen',properties:[{key:'amenity.step_free',label:null,state:'KNOWN',value:false,conditions:c}]}],offers:[visit,offer('CAFE','Museumscafé')]};
 const owner=await mockOwner(page,'OWNER_PRO','ADMIN',{'identity.name':answer('Museum – Beispielprofil'),'classification.primary_category':answer('CULTURE_ARTS'),'classification.place_types':answer(['MUSEUM']),'experience.profile':answer(profile)});
 await open(page);await nav(page).getByRole('button',{name:'Sammlung',exact:true}).click();
 await expect(form(page).getByRole('heading',{name:'Preise (1)',exact:true})).toBeVisible();
 await expect(form(page).getByLabel('Preisbezeichnung',{exact:true})).toHaveValue('Eintritt');
 await expect(form(page).getByRole('heading',{name:'Wann ist dieses Angebot erhältlich?',exact:true})).toBeVisible();
 await expect(form(page).getByRole('region',{name:'Gerichte und Spezialitäten',exact:true})).toHaveCount(0);
 await expect(form(page).locator('details')).toHaveCount(0);
 await expect(form(page).getByRole('textbox',{name:'Treffpunkt Formulierung',exact:true})).toHaveValue('Eingang rechts');
 await form(page).getByLabel('Name des Angebots',{exact:true}).fill('Sammlung entdecken');
 await nav(page).getByRole('button',{name:'Gemeinsame Spotangaben',exact:true}).click();await expect(form(page).getByRole('alert')).toContainText('Speichere zuerst');
 await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();
 await expect(form(page).getByRole('status')).toHaveText('Angebotsangaben gespeichert');
 const saved=owner.submissions.find(row=>row.p_attribute_key==='experience.profile')?.p_value as ExperienceProfile;
 expect(saved.offers[0]).toEqual({...visit,name:'Sammlung entdecken'});expect(saved.areas).toEqual(profile.areas);expect(saved.offers[1]).toEqual(profile.offers[1]);
 await page.reload();await nav(page).getByRole('button',{name:'Sammlung entdecken',exact:true}).click();await expect(form(page).getByLabel('Preisbezeichnung',{exact:true})).toHaveValue('Eintritt');
 await noOverflow(page);await page.screenshot({path:info.outputPath(`museum-${width}.png`),fullPage:true});await page.screenshot({path:info.outputPath(`viewport-${info.title.includes("Museum")?page.viewportSize()?.width:info.title.includes("Ropolino")?"ropolino":"restaurant"}.png`)});
 await nav(page).getByRole('button',{name:'Museumscafé',exact:true}).click();await expect(form(page).getByRole('region',{name:'Getränke einschließlich alkoholfreier Auswahl',exact:true})).toBeVisible();
 await noOverflow(page);
});

test('Offene Spotpflege: Ropolino mit getrennten Angeboten und gezielter Verpflegung',async({page},info)=>{
 await page.setViewportSize({width:1280,height:900});
 const profile={...emptyExperienceProfile('ACTIVITIES_PLAY'),offers:[offer('MOVEMENT_PLAY','Freies Spielen'),offer('PRIVATE_CELEBRATION','Kindergeburtstag'),offer('CAFE','Bistro')]};
 await mockOwner(page,'OWNER_PRO','ADMIN',{'identity.name':answer('Ropolino – Beispielprofil'),'classification.primary_category':answer('ACTIVITIES_PLAY'),'experience.profile':answer(profile)});
 await open(page);await nav(page).getByRole('button',{name:'Kindergeburtstag',exact:true}).click();
 await expect(form(page).getByRole('heading',{name:'Essen & Getränke',exact:true})).toHaveCount(0);
 await form(page).getByRole('button',{name:'Ja, Angaben zu Essen und Getränken erfassen',exact:true}).click();
 await expect(form(page).getByRole('heading',{name:'Essen & Getränke',exact:true})).toBeVisible();
 await expect(form(page).getByRole('region',{name:'Küche',exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('ropolino-feier.png'),fullPage:true});await page.screenshot({path:info.outputPath(`viewport-${info.title.includes("Museum")?page.viewportSize()?.width:info.title.includes("Ropolino")?"ropolino":"restaurant"}.png`)});
 await nav(page).getByRole('button',{name:'Freies Spielen',exact:true}).click();await expect(form(page).getByRole('heading',{name:'Essen & Getränke',exact:true})).toHaveCount(0);
 await nav(page).getByRole('button',{name:'+ Angebot hinzufügen',exact:true}).click();await form(page).getByLabel('Angebot suchen',{exact:true}).fill('Kindergeburtstag');await expect(form(page).getByRole('button',{name:'+ Private Feier',exact:true})).toBeVisible();
});

test('Offene Spotpflege: Restaurant behält gemeinsame Preise, schützt Entwürfe und bietet Café als Zusatzleistung',async({page},info)=>{
 await page.setViewportSize({width:1280,height:900});
 const owner=await mockOwner(page,'OWNER_BASIC','VERIFIED_OWNER',{'identity.name':answer('Restaurant – Beispielprofil'),'classification.place_types':answer(['RESTAURANT']),'experience.profile':answer({...emptyExperienceProfile('RESTAURANT'),offers:[offer('LUNCH','Mittagessen'),offer('DINNER','Abendessen')]})});
 await open(page);await expect(page.locator('[id="field-operation.price_options"]')).toBeVisible();
 await page.locator('[id="field-identity.name"] input').fill('Entwurf im Spot');
 await nav(page).getByRole('button',{name:'Mittagessen',exact:true}).click();await expect(form(page).getByRole('alert')).toContainText('Speichere zuerst');
 await expect(page.locator('[id="field-identity.name"] input')).toHaveValue('Entwurf im Spot');
 await page.locator('[id="field-identity.name"]').getByRole('button',{name:'Übernehmen',exact:true}).click();
 await expect.poll(()=>owner.submissions.length).toBe(1);
 await nav(page).getByRole('button',{name:'Mittagessen',exact:true}).click();await expect(form(page).getByRole('region',{name:'Küche',exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('restaurant-mittagessen.png'),fullPage:true});await page.screenshot({path:info.outputPath(`viewport-${info.title.includes("Museum")?page.viewportSize()?.width:info.title.includes("Ropolino")?"ropolino":"restaurant"}.png`)});
 await nav(page).getByRole('button',{name:'+ Angebot hinzufügen',exact:true}).click();await form(page).getByLabel('Angebot suchen',{exact:true}).fill('Café');await form(page).getByRole('button',{name:'+ Café / Bistro',exact:true}).click();
 await expect(form(page).getByLabel('Name des Angebots',{exact:true})).toHaveValue('Café / Bistro');
});

for(const failure of ['write','readback'] as const)test(`Offene Spotpflege: ${failure} Fehler erhält den Entwurf`,async({page})=>{
 const owner=await mockOwner(page,'OWNER_BASIC','VERIFIED_OWNER',{'experience.profile':answer({...emptyExperienceProfile('RESTAURANT'),offers:[offer('LUNCH','Mittagessen')]})});
 const failing=(route:Route)=>failure==='write'?route.fulfill({status:503,json:{message:'temporarily unavailable'}}):route.fulfill({json:{manifestHash:'a'.repeat(64)}});
 await page.route('**/rest/v1/rpc/world_product_save_and_publish_claim_v1',failing);
 await open(page);await nav(page).getByRole('button',{name:'Mittagessen',exact:true}).click();await form(page).getByLabel('Name des Angebots',{exact:true}).fill('Mein Entwurf');await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();
 await expect(form(page).getByRole('alert')).toBeVisible();await expect(form(page).getByLabel('Name des Angebots',{exact:true})).toHaveValue('Mein Entwurf');await expect(form(page).getByRole('status')).toHaveText('Ungespeicherte Angebotsangaben');expect(owner.submissions).toHaveLength(0);
 await page.unroute('**/rest/v1/rpc/world_product_save_and_publish_claim_v1',failing);
 await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect(form(page).getByRole('status')).toHaveText('Angebotsangaben gespeichert');expect(owner.submissions).toHaveLength(1);
});

test('Offene Spotpflege: fremder Spot bleibt gesperrt',async({page})=>{
 await mockOwner(page,'OWNER_BASIC');await page.route('**/rest/v1/rpc/world_product_authoring_detail_v1',route=>route.fulfill({status:403,json:{message:'forbidden'}}));await page.goto(`/owner/spots/${spotId}`);await expect(nav(page)).toHaveCount(0);await expect(page.locator('.wk-toast[role=alert]')).toBeVisible();await expect(page.locator('.wk-open-editor')).toHaveCount(0);
});

for(const width of [390,1280])test(`Eigene Antworten: Fragebezug, Entwurfsschutz und Reload bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:900});
 const profile={...emptyExperienceProfile('RESTAURANT'),reviewed:true,areas:[{id:'room',kind:'DINING_AREA',name:'Offene Küche',properties:[]}],offers:[{...offer('CAFE','Café'),properties:[{key:'food.drink',label:null,state:'KNOWN' as const,value:'Kaffee',conditions:c},{key:'participation.booking',label:null,state:'KNOWN' as const,value:'Nicht erforderlich',conditions:c},{key:'participation.booking',label:null,state:'KNOWN' as const,value:'Erforderlich',conditions:{...c,weekdays:[6]}}]}]};
 const owner=await mockOwner(page,'OWNER_PRO','VERIFIED_OWNER',{'classification.place_types':answer(['RESTAURANT']),'experience.profile':answer(profile)});
 await open(page);await nav(page).getByRole('button',{name:'Café',exact:true}).click();
 const drink=form(page).getByRole('region',{name:'Getränke einschließlich alkoholfreier Auswahl',exact:true});
 await drink.getByRole('textbox',{name:'Getränke einschließlich alkoholfreier Auswahl eigene Antwort',exact:true}).fill('Hausgemachte Holunderlimonade');
 await expect(form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true})).toBeDisabled();
 await nav(page).getByRole('button',{name:'Offene Küche',exact:true}).click();await expect(form(page).getByRole('alert')).toBeVisible();
 await expect(drink.getByRole('textbox',{name:'Getränke einschließlich alkoholfreier Auswahl eigene Antwort',exact:true})).toHaveValue('Hausgemachte Holunderlimonade');
 await drink.getByRole('button',{name:'Antwort übernehmen',exact:true}).click();
 for(const [label,text] of [['Küche','Peruanisch'],['Vollständige Mahlzeit oder nur Snacks?','Warmes Frühstück bis 11 Uhr'],['Reservation erforderlich?','Nach telefonischer Absprache']] as const){
  const region=form(page).getByRole('region',{name:label,exact:true});await region.getByRole('textbox',{name:`${label} eigene Antwort`,exact:true}).fill(text);await region.getByRole('button',{name:'Antwort übernehmen',exact:true}).click();
 }
 await nav(page).getByRole('button',{name:'Offene Küche',exact:true}).click();
 const feature=form(page).getByRole('region',{name:'Ausstattung in diesem Bereich',exact:true});await feature.getByRole('textbox',{name:'Ausstattung in diesem Bereich eigene Antwort',exact:true}).fill('Holzofen und offene Küche');await feature.getByRole('button',{name:'Antwort übernehmen',exact:true}).click();
 await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect(form(page).getByRole('status')).toHaveText('Angebotsangaben gespeichert');
 const saved=owner.submissions.at(-1)?.p_value as ExperienceProfile;expect(saved.areas[0].properties).toContainEqual({key:'offer.feature',label:null,state:'KNOWN',value:'Holzofen und offene Küche',conditions:c});
 for(const [key,value] of [['food.cuisine','Peruanisch'],['food.drink','Hausgemachte Holunderlimonade'],['food.meal_extent','Warmes Frühstück bis 11 Uhr'],['participation.booking','Nach telefonischer Absprache']])expect(saved.offers[0].properties).toContainEqual({key,label:null,state:'KNOWN',value,conditions:c});
 expect(saved.offers[0].properties).not.toContainEqual(profile.offers[0].properties[1]);expect(saved.offers[0].properties).toContainEqual(profile.offers[0].properties[2]);expect(saved.offers[0].properties).toContainEqual(profile.offers[0].properties[0]);
 await page.reload();await nav(page).getByRole('button',{name:'Café',exact:true}).click();await expect(form(page).getByRole('textbox',{name:/Getränke einschließlich alkoholfreier Auswahl zusätzliche Formulierung/})).toHaveValue('Hausgemachte Holunderlimonade');
 await noOverflow(page);await page.screenshot({path:info.outputPath(`eigene-antworten-${width}.png`),fullPage:true});
 const booking=form(page).getByRole('region',{name:'Reservation erforderlich?',exact:true});await booking.getByRole('button',{name:'Nicht erforderlich',exact:true}).click();await expect(booking.getByRole('textbox',{name:/zusätzliche Formulierung/})).toHaveCount(0);
 await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect(form(page).getByRole('status')).toHaveText('Angebotsangaben gespeichert');const updated=owner.submissions.at(-1)?.p_value as ExperienceProfile;expect(updated.offers[0].properties.filter(p=>p.key==='participation.booking')).toEqual([profile.offers[0].properties[2],profile.offers[0].properties[1]]);
});

test('Eigene Regel wird bedingt gespeichert und ist keine pauschale Erlaubnis oder Verbot',async({page})=>{
 const owner=await mockOwner(page,'OWNER_PRO');await open(page);const rule=page.locator('[id="field-rule.external_food"]');
 await rule.getByRole('button',{name:'Eigene Regel / unter Bedingungen',exact:true}).click();await rule.getByLabel('Eigene Regel, Bedingungen oder Ausnahmen',{exact:true}).fill('Geburtstagskuchen nach vorheriger Absprache');await rule.getByRole('button',{name:'Regel übernehmen',exact:true}).click();
 await expect.poll(()=>owner.submissions.length).toBe(1);expect(owner.submissions[0].p_value).toEqual({policy:'CONDITIONAL',exceptions:['Geburtstagskuchen nach vorheriger Absprache']});
 await page.reload();await expect(rule.getByLabel('Eigene Regel, Bedingungen oder Ausnahmen',{exact:true})).toHaveValue('Geburtstagskuchen nach vorheriger Absprache');await expect(rule.getByRole('button',{name:'Eigene Regel / unter Bedingungen',exact:true})).toHaveAttribute('aria-pressed','true');
 const pets=page.locator('[id="field-rule.pet_access"]');await pets.getByRole('button',{name:'Eigene Regel ohne pauschale Erlaubnis oder Verbot',exact:true}).click();await pets.getByLabel('Eigene Regel oder Hinweis',{exact:true}).fill('Individuelle Abklärung vor dem Besuch');await pets.getByRole('button',{name:'Regel übernehmen',exact:true}).click();await expect.poll(()=>owner.submissions.length).toBe(2);expect(owner.submissions[1].p_value).toEqual({indoor:'UNKNOWN',outdoor:'UNKNOWN',assistanceAnimals:'UNKNOWN',notes:'Individuelle Abklärung vor dem Besuch'});
});

test('Eigenes Angebot und Ausstellungsthema bleiben frei formuliert und nach Reload erhalten',async({page})=>{
 const owner=await mockOwner(page,'OWNER_PRO','VERIFIED_OWNER',{'classification.primary_category':answer('CULTURE_ARTS'),'classification.place_types':answer(['MUSEUM']),'experience.profile':answer({...emptyExperienceProfile('MUSEUM'),offers:[offer('SPECIAL_EXHIBITION','Sonderausstellung')]})});
 await open(page);await nav(page).getByRole('button',{name:'Sonderausstellung',exact:true}).click();await form(page).getByRole('textbox',{name:'Themen, Tiere oder Sammlungen Wert',exact:true}).fill('Basler Alltagsgeschichte');
 await nav(page).getByRole('button',{name:'+ Angebot hinzufügen',exact:true}).click();await form(page).getByLabel('Angebot suchen',{exact:true}).fill('Bastelwerkstatt im Atelier');await form(page).getByRole('button',{name:'+ „Bastelwerkstatt im Atelier“ als eigenes Angebot',exact:true}).click();
 await expect(form(page).getByLabel('Name des Angebots',{exact:true})).toHaveValue('Bastelwerkstatt im Atelier');await form(page).getByRole('textbox',{name:'Was kann man hier machen? Wert',exact:true}).fill('Mit Ton und Papier gestalten');await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect(form(page).getByRole('status')).toHaveText('Angebotsangaben gespeichert');
 const saved=owner.submissions.at(-1)?.p_value as ExperienceProfile;expect(saved.offers[0].properties).toContainEqual({key:'experience.theme',label:null,state:'KNOWN',value:'Basler Alltagsgeschichte',conditions:c});expect(saved.offers[1].kind).toBe('OTHER');expect(saved.offers[1].properties).toContainEqual({key:'experience.activity',label:null,state:'KNOWN',value:'Mit Ton und Papier gestalten',conditions:c});
 await page.reload();await nav(page).getByRole('button',{name:'Bastelwerkstatt im Atelier',exact:true}).click();await expect(form(page).getByRole('textbox',{name:'Was kann man hier machen? Wert',exact:true})).toHaveValue('Mit Ton und Papier gestalten');
});


test('Gemeinsame Küchenrichtung: Owner speichert eigene Antwort am gewählten Angebot',async({page})=>{
 const profile={...emptyExperienceProfile('RESTAURANT'),reviewed:true,offers:[offer('LUNCH','Mittagessen'),offer('DINNER','Abendessen')]};
 const owner=await mockOwner(page,'OWNER_BASIC','VERIFIED_OWNER',{'classification.place_types':answer(['RESTAURANT']),'offering.cuisines':{claimId:'cuisine',knowledgeState:'UNKNOWN',visibility:'PUBLIC',value:null},'experience.profile':answer(profile)});
 await open(page);const own=page.locator('[id="wk-editor-offering.cuisines"]').getByRole('group',{name:'Eigene Angaben: Küchenrichtungen',exact:true});
 await expect(own.getByRole('textbox',{name:'Küchenrichtungen eigene Antwort',exact:true})).toBeVisible();
 await own.getByRole('button',{name:'Abendessen',exact:true}).click();await own.getByRole('textbox').fill('Regionale Brauhausküche');await own.getByRole('button',{name:'Antwort übernehmen',exact:true}).click();
 const fail=(route:Route)=>route.fulfill({status:503,json:{message:'temporarily unavailable'}});await page.route('**/rest/v1/rpc/world_product_save_and_publish_claim_v1',fail);await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect(form(page).getByRole('alert')).toBeVisible();await expect(own).toContainText('Regionale Brauhausküche');expect(owner.submissions).toHaveLength(0);await page.unroute('**/rest/v1/rpc/world_product_save_and_publish_claim_v1',fail);await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();
 await expect(form(page).getByRole('status').filter({hasText:/^Angebotsangaben gespeichert$/})).toBeVisible();
 const saved=owner.submissions[0].p_value as ExperienceProfile;expect(saved.offers[0]).toEqual(profile.offers[0]);expect(saved.offers[1].properties).toEqual([{key:'food.cuisine',label:null,state:'KNOWN',value:'Regionale Brauhausküche',conditions:c}]);
 await page.reload();await expect(own).toContainText('Regionale Brauhausküche');
});

test('Owner übernimmt gemeinsame Preise und Zeiten ausdrücklich in den Angebotsentwurf',async({page})=>{
 const sharedHours=[{day:'MONDAY',intervals:[{start:'10:00',end:'18:00'}]}];
 const sharedPrices=[{purposes:['ADMISSION'],allOfferingsCovered:true,currency:'CHF',min:15,max:20,basis:'PER_PERSON',minimumAge:null,maximumAge:null,mandatoryFeesIncluded:true,conditions:{days:[],dayparts:[],area:null,occasion:null,groupSize:null,ageContext:null,accompaniment:null,eventMode:null}}];
 const profile={...emptyExperienceProfile('MUSEUM'),reviewed:true,offers:[offer('WORKSHOP','Mein Workshop')]};
 const owner=await mockOwner(page,'OWNER_PRO','VERIFIED_OWNER',{'classification.primary_category':answer('CULTURE_ARTS'),'experience.profile':answer(profile),'hours.regular':answer(sharedHours),'operation.price_options':answer(sharedPrices)});
 await open(page);await nav(page).getByRole('button',{name:'Mein Workshop',exact:true}).click();
 await form(page).getByRole('region',{name:'Preise aus gemeinsamen Angaben',exact:true}).getByRole('button',{name:'Preis übernehmen',exact:true}).click();
 await form(page).getByRole('region',{name:'Öffnungszeiten aus gemeinsamen Angaben',exact:true}).getByRole('button',{name:'Öffnungszeiten übernehmen',exact:true}).click();
 expect(owner.submissions).toHaveLength(0);await form(page).getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect(form(page).getByRole('status').filter({hasText:/^Angebotsangaben gespeichert$/})).toBeVisible();
 expect(owner.submissions).toHaveLength(1);expect(owner.submissions[0].p_attribute_key).toBe('experience.profile');const saved=owner.submissions[0].p_value as ExperienceProfile;
 expect(saved.offers[0].prices[0]).toMatchObject({min:15,max:20,mandatoryFeesIncluded:true});expect(saved.offers[0].schedule).toEqual([{weekday:1,start:'10:00',end:'18:00'}]);
});
