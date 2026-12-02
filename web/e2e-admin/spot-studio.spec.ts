import { expect, test, type Page } from '@playwright/test';
import {emptyExperienceProfile} from '@backyrd/world-knowledge-core';

const spotId='41000000-0000-4000-8000-000000000001';
async function mockAdmin(page:Page){
 const encode=(value:object)=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const user={id:'41000000-0000-4000-8000-000000000099',aud:'authenticated',role:'authenticated',email:'admin@backyrd.test',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-10-15T00:00:00Z'};
 const expires=Math.floor(Date.now()/1000)+3600;
 const session={access_token:`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:user.id,role:'authenticated',exp:expires})}.synthetic`,refresh_token:'synthetic',expires_at:expires,expires_in:3600,token_type:'bearer',user};
 await page.addInitScript(session=>localStorage.setItem('sb-127-auth-token',JSON.stringify(session)),session);
 const reply=(value:unknown)=>({status:200,contentType:'application/json',body:JSON.stringify(value)});
 await page.route('**/auth/v1/user',route=>route.fulfill(reply(user)));
 await page.route('**/rest/v1/rpc/admin_is_admin_v1',route=>route.fulfill(reply(true)));
 await page.route('**/rest/v1/spots?**',route=>route.fulfill(reply({id:spotId,name:'Beispielhotel',city:'Zürich',status:'approved',category:'HOTEL',header_image_url:null,gallery_urls:[]})));
 await page.route('**/rest/v1/spot_hours?**',route=>route.fulfill(reply([])));
 await page.route('**/rest/v1/rpc/admin_spot_presentation_policy_v1',route=>route.fulfill(reply({fields:[]})));
 await page.route('**/rest/v1/rpc/world_product_authoring_detail_v1',route=>route.fulfill(reply({
  contractVersion:'backyrd.world-knowledge.product-authoring-detail@1.0',spotId,name:'Beispielhotel',status:'approved',
  actor:{role:'ADMIN',entitlement:'ADMIN',allowedAttributeKeys:['identity.name','classification.primary_category','classification.place_types','experience.profile']},
  answers:{'identity.name':{claimId:'name',knowledgeState:'KNOWN_VALUE',value:'Beispielhotel'},'classification.primary_category':{claimId:'category',knowledgeState:'KNOWN_VALUE',value:'STAY'}},openConflicts:[],manifest:null,
 })));
}
for(const width of [390,1280])test(`Admin bearbeitet Profil und Medien getrennt bei ${width}px`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:900});await mockAdmin(page);
 await page.goto(`/spots/${spotId}/edit`);
 await expect(page.getByRole('heading',{name:'Gemeinsame Spotangaben',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Beispielhotel',exact:true})).toHaveCount(1);
 await expect(page.locator('#spot-information')).toBeHidden();
 await expect(page.getByText('Veröffentlicht',{exact:true})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath(`admin-home-${width}.png`),fullPage:true});
 const main=page.getByRole('navigation',{name:'Spot und Angebote'});
 await expect(main.getByRole('button',{name:'Gemeinsame Spotangaben',exact:true})).toBeVisible();
 await expect(page.getByRole('combobox',{name:'Bereich auswählen'})).toHaveCount(0);
 await main.getByRole('button',{name:'+ Angebot hinzufügen',exact:true}).click();
 await page.getByRole('button',{name:'+ Übernachtung',exact:true}).click();
 await page.getByLabel('Name des Angebots',{exact:true}).fill('Übernachten im Doppelzimmer');
 await expect(page.getByRole('heading',{name:'Preise (0)',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Wann ist dieses Angebot erhältlich?',exact:true})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'Angebot bearbeiten'})).toHaveCount(0);
 await page.getByRole('button',{name:'Bilder & Verwaltung',exact:true}).click();
 await expect(page.locator('#spot-understanding')).toBeHidden();
 await expect(page.locator('#spot-information')).toBeVisible();
 await page.getByRole('button',{name:'Profil & Angebote',exact:true}).click();
 await expect(page.getByLabel('Name des Angebots',{exact:true})).toHaveValue('Übernachten im Doppelzimmer');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:testInfo.outputPath(`admin-offer-${width}.png`),fullPage:true});
});

test('Spotliste nutzt aktuelle Profilangaben statt Gold-Prozenten und aktualisiert nach Änderungen',async({page})=>{
 await mockAdmin(page);let complete=false,legacyReads=0,unavailable=false;
 const reply=(value:unknown)=>({status:200,contentType:'application/json',body:JSON.stringify(value)});
 await page.route('**/rest/v1/rpc/admin_spots_intelligence_v1',route=>route.fulfill(reply({summary:{spots:1,viewed:0,partner_spots:0,views:0},spots:[{spot_id:spotId,name:'Beispielhotel',city:'Zürich',status:'approved',views:0,ctr:0,reviews:0}]})));
 await page.route('**/rest/v1/rpc/admin_spot_readiness_worklist_v1',route=>{legacyReads++;return route.fulfill(reply([{spot_id:spotId,coverage:58,gap_count:5}]));});
 await page.route('**/rest/v1/rpc/world_product_authoring_detail_v1',route=>unavailable?route.fulfill({status:503,json:{message:'unavailable'}}):route.fulfill(reply({contractVersion:'backyrd.world-knowledge.product-authoring-detail@1.0',spotId,actor:{allowedAttributeKeys:['identity.name','classification.primary_category','classification.place_types']},answers:{'identity.name':{knowledgeState:'KNOWN_VALUE',value:'Beispielhotel'},'classification.primary_category':{knowledgeState:'KNOWN_VALUE',value:'STAY'},...(complete?{'classification.place_types':{knowledgeState:'KNOWN_VALUE',value:['HOTEL']}}:{})},manifest:null})));
 await page.goto('/spots');await expect(page.getByRole('columnheader',{name:'Profilstand'})).toBeVisible();
 await expect(page.locator('.admin-desktopTable .admin-profileStatus')).toContainText('1 Pflichtangabe prüfen');
 await expect(page.getByText('58%',{exact:true})).toHaveCount(0);await expect(page.getByText('5 offene Punkte',{exact:true})).toHaveCount(0);expect(legacyReads).toBe(0);
 complete=true;await page.getByRole('button',{name:'Profilstatus aktualisieren',exact:true}).click();
 await expect(page.locator('.admin-desktopTable .admin-profileStatus')).toContainText('Grunddaten vorhanden');await expect(page.locator('.admin-desktopTable .admin-profileStatus')).toContainText('Noch keine Angebote erfasst');
 unavailable=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(page.locator('.admin-desktopTable .admin-profileStatus')).toContainText('Status nicht verfügbar');
});


test('Profilstand lädt nur die sichtbare Seite und begrenzt parallele Abfragen',async({page})=>{
 await mockAdmin(page);const ids=Array.from({length:26},(_,i)=>`41000000-0000-4000-8000-${String(i+100).padStart(12,'0')}`);const requests:string[]=[];let concurrent=0,maximum=0;
 await page.route('**/rest/v1/rpc/admin_spots_intelligence_v1',route=>route.fulfill({json:{summary:{spots:26,viewed:0,partner_spots:0,views:0},spots:ids.map((id,i)=>({spot_id:id,name:`Spot ${i+1}`,city:'Basel',status:'approved',views:0,ctr:0,reviews:0}))}}));
 await page.route('**/rest/v1/rpc/world_product_authoring_detail_v1',async route=>{
  const id=route.request().postDataJSON().p_spot_id as string;requests.push(id);concurrent++;maximum=Math.max(maximum,concurrent);
  await new Promise(resolve=>setTimeout(resolve,20));await route.fulfill({json:{contractVersion:'backyrd.world-knowledge.product-authoring-detail@1.0',spotId:id,actor:{allowedAttributeKeys:['identity.name']},answers:{'identity.name':{knowledgeState:'KNOWN_VALUE',value:'Beispiel'}},manifest:null}});concurrent--;
 });
 await page.goto('/spots');await expect(page.locator('.admin-desktopTable .admin-profileStatus').filter({hasText:'Grunddaten vorhanden'})).toHaveCount(25);expect(requests).toHaveLength(25);expect(maximum).toBeLessThanOrEqual(4);
 await page.getByRole('button',{name:'Weiter',exact:true}).click();await expect(page.locator('.admin-desktopTable .admin-profileStatus').filter({hasText:'Grunddaten vorhanden'})).toHaveCount(1);expect(requests).toHaveLength(26);
});

for(const failure of ['none','gallery','header'] as const)test(`Medienupload bestätigt Titelbild und Galerie oder meldet Fehler: ${failure}`,async({page})=>{
 await page.setViewportSize({width:390,height:844});await mockAdmin(page);let header:string|null=null,sequence=0,uploads=0;const photos:Array<{id:number;spot_id:string;url:string}>=[];const patches:Array<Record<string,unknown>>=[];
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
 await page.route('**/rest/v1/rpc/backyrd_admin_save_spot_basics_v1',route=>{
  const patch=route.request().postDataJSON().p_patch as Record<string,unknown>;patches.push(patch);
  if(failure==='header'&&typeof patch.header_photo_path==='string'&&patch.header_photo_path) return route.fulfill({status:403,json:{message:'forbidden'}});
  if('header_photo_path' in patch)header=typeof patch.header_photo_path==='string'&&patch.header_photo_path.trim()?patch.header_photo_path:null;
  return route.fulfill({json:{spot:{id:spotId,name:'Beispielhotel',city:'Zürich',status:'approved',header_photo_path:header}}});
 });
 await page.route('**/storage/v1/object/spot-photos/**',route=>{uploads++;return route.fulfill({json:{Key:'spot-photos/test-image.png'}});});
 await page.route('**/rest/v1/spot_photos?**',route=>{
  if(route.request().method()==='GET')return route.fulfill({json:photos});
  if(failure==='gallery')return route.fulfill({status:403,json:{message:'RLS denied'}});
  const body=route.request().postDataJSON();const row={...body,id:++sequence};photos.push(row);return route.fulfill({json:row});
 });
 await page.goto(`/spots/${spotId}/edit`);await page.getByRole('button',{name:'Bilder & Verwaltung',exact:true}).click();
 await page.getByLabel('Titelbild auswählen',{exact:true}).setInputFiles({name:'cover.png',mimeType:'image/png',buffer:bytes});
 await page.getByLabel('Galeriebilder auswählen',{exact:true}).setInputFiles({name:'gallery.png',mimeType:'image/png',buffer:bytes});
 await page.locator('#spot-information').getByRole('button',{name:'Speichern',exact:true}).click();
 if(failure==='none'){
  await expect(page.getByText('2 Bilder und Verwaltungsangaben gespeichert.',{exact:true})).toBeVisible();expect(uploads).toBe(2);expect(photos).toHaveLength(2);expect(header).toContain('/storage/v1/object/public/spot-photos/header-');
  const committed=header;await page.locator('#spot-information').getByRole('button',{name:'Speichern',exact:true}).click();await expect(page.getByText('Verwaltungsangaben gespeichert. Es waren keine neuen Bilder ausgewählt.',{exact:true})).toBeVisible();expect(uploads).toBe(2);expect(header).toBe(committed);
 }else{
  await expect(page.locator('.by-alert').getByText(failure==='gallery'?'Das Bild wurde hochgeladen, konnte aber nicht dem Spot zugeordnet werden. Es wird noch kein Erfolg bestätigt.':'Das Foto ist in der Galerie gespeichert, konnte aber nicht als Titelbild bestätigt werden. Bitte versuche die Auswahl erneut.',{exact:true})).toBeVisible();await expect(page.getByText(/Bilder und Verwaltungsangaben gespeichert/)).toHaveCount(0);expect(header).toBeNull();
 }
 expect(patches.some(patch=>typeof patch.header_photo_path==='string'&&!!patch.header_photo_path)).toBe(failure!=='gallery');
});

async function mockVoltaCommon(page:Page,empty=false){
 await mockAdmin(page);
 const conditions={weekdays:[],dayparts:[],event:null,validFrom:null,validUntil:null};
 const service=(id:string,kind:string,name:string)=>({id,kind,name,areaIds:[],properties:[],prices:[],schedule:[],validFrom:null,validUntil:null});
 const profile={...emptyExperienceProfile('EAT'),reviewed:true,offers:empty?[service('tour','GUIDED_TOUR','Führung')]:[service('tasting','TASTING','Degustation'),service('meal','FULL_MEAL','Essen (ohne Trennung nach Mahlzeit)'),service('snacks','APERITIF','Apéro / Snacks'),service('tour','GUIDED_TOUR','Führung')]};
 const answers:Record<string,unknown>={'identity.name':{claimId:'name',knowledgeState:'KNOWN_VALUE',value:'Volta Bräu'},'classification.primary_category':{claimId:'category',knowledgeState:'KNOWN_VALUE',value:'EAT'},'classification.place_types':{claimId:'types',knowledgeState:'KNOWN_VALUE',value:['BAR','BREWERY','PUB','RESTAURANT']},'offering.cuisines':{claimId:'cuisines',knowledgeState:'UNKNOWN',value:null},'offering.food_specialities':{claimId:'dishes',knowledgeState:'KNOWN_VALUE',value:['BURGER','PIZZA','VEGETARIAN_DISHES']},'experience.profile':{claimId:'profile',knowledgeState:'KNOWN_VALUE',visibility:'PUBLIC',value:profile}};
 let manifest:unknown=null;const submissions:Array<Record<string,unknown>>=[];
 await page.route('**/rest/v1/spots?**',route=>route.fulfill({json:{id:spotId,name:'Volta Bräu',city:'Basel',status:'approved',category:'RESTAURANT',header_image_url:null,gallery_urls:[]}}));
 await page.route('**/rest/v1/rpc/world_product_authoring_detail_v1',route=>route.fulfill({json:{contractVersion:'backyrd.world-knowledge.product-authoring-detail@1.0',spotId,name:'Volta Bräu',status:'approved',actor:{role:'ADMIN',entitlement:'ADMIN',allowedAttributeKeys:Object.keys(answers)},answers,openConflicts:[],manifest}}));
 await page.route('**/rest/v1/rpc/world_product_save_and_publish_claim_v1',route=>{const body=route.request().postDataJSON() as Record<string,unknown>;submissions.push(body);answers[String(body.p_attribute_key)]={claimId:'saved-'+submissions.length,knowledgeState:body.p_knowledge_state,value:body.p_value,visibility:'PUBLIC'};manifest={manifestHash:'a'.repeat(64),worldSnapshot:{spotId,conflicts:[]}};return route.fulfill({json:{manifestHash:'a'.repeat(64)}});});
 return{profile,conditions,submissions,answers};
}

for(const width of [390,1280])test(`Volta Bräu: freie Küchenrichtung direkt bei gemeinsamen Angaben bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:900});const fixture=await mockVoltaCommon(page);await page.goto(`/spots/${spotId}/edit`);
 const field=page.locator('[id="wk-editor-offering.cuisines"]');const own=field.getByRole('group',{name:'Eigene Angaben: Küchenrichtungen',exact:true});
 await expect(own.getByRole('textbox',{name:'Küchenrichtungen eigene Antwort',exact:true})).toBeVisible();await own.getByRole('button',{name:'Essen (ohne Trennung nach Mahlzeit)',exact:true}).click();
 // An ordinary enum draft reset must not erase the separate own-text draft.
 const canonical=page.locator('[id="field-offering.cuisines"]');await canonical.getByRole('button',{name:'Italienisch',exact:true}).click();await own.getByRole('textbox',{name:'Küchenrichtungen eigene Antwort',exact:true}).fill('Westfälische Brauhausküche');
 await canonical.getByRole('button',{name:'Änderungen verwerfen',exact:true}).click();await expect(own.getByRole('textbox',{name:'Küchenrichtungen eigene Antwort',exact:true})).toBeEnabled();await expect(own.getByRole('textbox',{name:'Küchenrichtungen eigene Antwort',exact:true})).toHaveValue('Westfälische Brauhausküche');
 await page.getByRole('navigation',{name:'Spot und Angebote'}).getByRole('button',{name:'Degustation',exact:true}).click();await expect(page.locator('.wk-open-form').getByRole('alert')).toContainText('Übernimm');
 await own.getByRole('button',{name:'Antwort übernehmen',exact:true}).click();await page.getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect(page.locator('.wk-open-form').getByRole('status').filter({hasText:/^Angebotsangaben gespeichert$/})).toBeVisible();
 expect(fixture.submissions).toHaveLength(1);expect(fixture.submissions[0].p_attribute_key).toBe('experience.profile');const saved=fixture.submissions[0].p_value as typeof fixture.profile;
 expect(saved.offers.find(o=>o.id==='meal')?.properties).toEqual([{key:'food.cuisine',label:null,state:'KNOWN',value:'Westfälische Brauhausküche',conditions:fixture.conditions}]);expect(saved.offers.filter(o=>o.id!=='meal')).toEqual(fixture.profile.offers.filter(o=>o.id!=='meal'));expect(fixture.answers['offering.cuisines']).toEqual({claimId:'cuisines',knowledgeState:'UNKNOWN',value:null});
 await page.reload();await expect(own).toContainText('Westfälische Brauhausküche');await expect(own.getByRole('textbox',{name:'Küchenrichtungen eigene Antwort',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath(`volta-common-cuisine-${width}.png`),fullPage:true});
});

test('Gemeinsame freie Antwort kann ausdrücklich mehreren Angeboten zugeordnet werden',async({page})=>{
 const fixture=await mockVoltaCommon(page);await page.goto(`/spots/${spotId}/edit`);const own=page.getByRole('group',{name:'Eigene Angaben: Küchenrichtungen',exact:true});await own.getByRole('button',{name:'Für alle angezeigten Angebote',exact:true}).click();await own.getByRole('textbox',{name:'Küchenrichtungen eigene Antwort',exact:true}).fill('Regionale Brauhausküche');await own.getByRole('button',{name:'Antwort übernehmen',exact:true}).click();await page.getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect.poll(()=>fixture.submissions.length).toBe(1);const saved=fixture.submissions[0].p_value as typeof fixture.profile;for(const id of ['tasting','meal','snacks'])expect(saved.offers.find(o=>o.id===id)?.properties).toHaveLength(1);expect(saved.offers.find(o=>o.id==='tour')?.properties).toEqual([]);
});

test('Ohne Essensangebot erzeugt erst die ausdrückliche Bestätigung ein Angebot für den freien Text',async({page})=>{
 const fixture=await mockVoltaCommon(page,true);await page.goto(`/spots/${spotId}/edit`);const own=page.getByRole('group',{name:'Eigene Angaben: Küchenrichtungen',exact:true});await own.getByRole('button',{name:'Für ein neues Essensangebot',exact:true}).click();await own.getByRole('textbox',{name:'Küchenrichtungen eigene Antwort',exact:true}).fill('Brauhausküche');await own.getByRole('button',{name:'Antwort übernehmen',exact:true}).click();expect(fixture.submissions).toHaveLength(0);await page.getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect.poll(()=>fixture.submissions.length).toBe(1);const saved=fixture.submissions[0].p_value as typeof fixture.profile;expect(saved.offers).toHaveLength(2);expect(saved.offers[0]).toEqual(fixture.profile.offers[0]);expect(saved.offers[1]).toMatchObject({kind:'FULL_MEAL',prices:[],schedule:[],properties:[{key:'food.cuisine',value:'Brauhausküche'}]});
});

for(const width of [390,1280])test(`Gemeinsame Spotangaben sind klar gegliedert bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});await mockAdmin(page);
 const value=(value:unknown)=>({claimId:'seed',knowledgeState:'KNOWN_VALUE',visibility:'PUBLIC',value});
 const answers:Record<string,unknown>={
  'identity.name':value('Beispielhotel'),'classification.primary_category':value('STAY'),'classification.place_types':value(['HOTEL']),
  'location.address_line1':value('Beispielstrasse 12'),'location.locality':value('Basel'),
  'contact.website':value('https://example.invalid'),'operation.price_options':{claimId:'price',knowledgeState:'UNKNOWN',value:null},
  'operation.payment_methods':{claimId:'payment',knowledgeState:'UNKNOWN',value:null},
  'hours.regular':{claimId:'hours',knowledgeState:'UNKNOWN',value:null},'state.current':{claimId:'state',knowledgeState:'UNKNOWN',value:null},
  'amenity.features':value(['TOILET']),'accessibility.step_free_entrance':value(true),
  'rule.pet_access':{claimId:'pets',knowledgeState:'UNKNOWN',value:null},
  'experience.profile':value({...emptyExperienceProfile('STAY'),reviewed:true}),
 };
 const submissions:Record<string,unknown>[]=[];let manifest:unknown=null;
 await page.route('**/rest/v1/rpc/world_product_authoring_detail_v1',route=>route.fulfill({json:{contractVersion:'backyrd.world-knowledge.product-authoring-detail@1.0',spotId,name:'Beispielhotel',status:'approved',actor:{role:'ADMIN',entitlement:'ADMIN',allowedAttributeKeys:Object.keys(answers)},answers,openConflicts:[],manifest}}));
 await page.route('**/rest/v1/rpc/world_product_save_and_publish_claim_v1',route=>{const body=route.request().postDataJSON() as Record<string,unknown>;submissions.push(body);answers[String(body.p_attribute_key)]={claimId:'saved',knowledgeState:body.p_knowledge_state,value:body.p_value,visibility:'PUBLIC'};manifest={manifestHash:'a'.repeat(64),worldSnapshot:{spotId,conflicts:[]}};return route.fulfill({json:{manifestHash:'a'.repeat(64)}});});
 await page.goto(`/spots/${spotId}/edit`);
 const sections=page.locator('.wk-common-section');
 await expect(sections.locator('.wk-common-section-heading h3')).toHaveText(['Über den Spot','Adresse & Standort','Kontakt & Links','Öffnungszeiten & Betrieb','Preise & Bezahlung','Platz & Ausstattung','Zugänglichkeit','Besuch & Regeln','Weitere gemeinsame Angaben']);
 for(const key of Object.keys(answers).filter(key=>key!=='experience.profile'))await expect(page.locator(`[id="wk-editor-${key}"]`)).toHaveCount(1);
 await expect(page.getByRole('region',{name:'Preise & Bezahlung',exact:true}).locator('[id="wk-editor-operation.price_options"]')).toHaveCount(1);
 await expect(page.getByRole('region',{name:'Öffnungszeiten & Betrieb',exact:true}).locator('[id="wk-editor-state.current"]')).toHaveCount(1);
 await expect(page.getByRole('region',{name:'Adresse & Standort',exact:true}).getByRole('heading',{name:'Adresse suchen',exact:true})).toHaveCount(1);
 await expect(sections.locator('details')).toHaveCount(0);
 const field=page.locator('[id="field-identity.name"]');await field.locator('input').fill('Beispielhotel am Rhein');await field.getByRole('button',{name:'Übernehmen',exact:true}).click();
 await expect.poll(()=>submissions.length).toBe(1);expect(submissions[0]).toMatchObject({p_attribute_key:'identity.name',p_value:'Beispielhotel am Rhein'});
 await expect(field.getByText('Bestätigt',{exact:true})).toBeVisible();
 await expect(page.locator('.wk-toast.error')).toHaveCount(0);
 await page.reload();await expect(page.locator('[id="field-identity.name"] input')).toHaveValue('Beispielhotel am Rhein');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath(`common-sections-${width}.png`),fullPage:true});
 await page.getByRole('region',{name:'Preise & Bezahlung',exact:true}).evaluate(node=>node.scrollIntoView({block:'start',behavior:'instant'}));
 await expect(page.getByRole('region',{name:'Preise & Bezahlung',exact:true}).getByRole('heading',{name:'Preise & Bezahlung',exact:true})).toBeInViewport();
 await page.screenshot({path:info.outputPath(`common-prices-${width}.png`)});
});

for(const width of [390,1280])test(`Allgemeine Preise und Zeiten gezielt in fünf Angebote übernehmen bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});await mockAdmin(page);
 const conditions={weekdays:[],dayparts:[],event:null,validFrom:null,validUntil:null};
 const originalPrice={label:'Individueller Workshop',currency:'CHF',min:99,max:99,basis:'PER_PERSON',minimumAge:null,maximumAge:null,mandatoryFeesIncluded:true,includes:'Workshop',conditions};
 const profile={...emptyExperienceProfile('MUSEUM'),reviewed:true,offers:Array.from({length:5},(_,i)=>({id:`workshop-${i+1}`,kind:'WORKSHOP',name:`Workshop ${i+1}`,areaIds:[],properties:[],prices:i===0?[originalPrice]:[],schedule:i===0?[{weekday:2,start:'10:00',end:'12:00'}]:[],validFrom:null,validUntil:null}))};
 const sharedHours=[{day:'MONDAY',intervals:[{start:'09:00',end:'12:00'},{start:'14:00',end:'18:00'}]},{day:'TUESDAY',intervals:[]}];
 const sharedPrices=[{purposes:['ADMISSION'],allOfferingsCovered:true,currency:'CHF',min:12,max:18,basis:'PER_PERSON',minimumAge:6,maximumAge:12,mandatoryFeesIncluded:false,conditions:{days:['MONDAY'],dayparts:['MIDDAY'],area:null,occasion:null,groupSize:null,ageContext:null,accompaniment:null,eventMode:null}}];
 const value=(value:unknown)=>({claimId:'seed',knowledgeState:'KNOWN_VALUE',visibility:'PUBLIC',value});
 const answers:Record<string,unknown>={'identity.name':value('Museum – Testprofil'),'classification.primary_category':value('CULTURE_ARTS'),'classification.place_types':value(['MUSEUM']),'experience.profile':value(profile),'hours.regular':value(sharedHours),'operation.price_options':value(sharedPrices)};
 let manifest:unknown=null;const submissions:Record<string,unknown>[]=[];
 await page.route('**/rest/v1/rpc/world_product_authoring_detail_v1',route=>route.fulfill({json:{contractVersion:'backyrd.world-knowledge.product-authoring-detail@1.0',spotId,name:'Museum – Testprofil',status:'approved',actor:{role:'ADMIN',entitlement:'ADMIN',allowedAttributeKeys:Object.keys(answers)},answers,openConflicts:[],manifest}}));
 await page.route('**/rest/v1/rpc/world_product_save_and_publish_claim_v1',route=>{const body=route.request().postDataJSON() as Record<string,unknown>;submissions.push(body);answers[String(body.p_attribute_key)]=value(body.p_value);manifest={manifestHash:'a'.repeat(64),worldSnapshot:{spotId,conflicts:[]}};return route.fulfill({json:{manifestHash:'a'.repeat(64)}});});
 await page.goto(`/spots/${spotId}/edit`);
 const nav=page.getByRole('navigation',{name:'Spot und Angebote'}),form=page.locator('.wk-open-form');
 await nav.getByRole('button',{name:'Workshop 1',exact:true}).click();
 await form.getByRole('button',{name:'+ Preis hinzufügen',exact:true}).click();await expect(form.getByRole('heading',{name:'Preise (2)',exact:true})).toBeVisible();await form.getByRole('button',{name:'Preis entfernen',exact:true}).nth(1).click();
 const priceCopy=form.getByRole('region',{name:'Preise aus gemeinsamen Angaben',exact:true}),hoursCopy=form.getByRole('region',{name:'Öffnungszeiten aus gemeinsamen Angaben',exact:true});
 await priceCopy.getByRole('button',{name:'Preis übernehmen',exact:true}).click();await expect(form.getByRole('heading',{name:'Preise (2)',exact:true})).toBeVisible();await expect(priceCopy.getByRole('button',{name:'Bereits im Angebot',exact:true})).toBeDisabled();
 await hoursCopy.getByRole('button',{name:'Öffnungszeiten übernehmen',exact:true}).click();await expect(form.getByLabel('Beginn',{exact:true})).toHaveValue('10:00');
 await hoursCopy.getByRole('button',{name:'Abbrechen',exact:true}).click();await expect(form.getByLabel('Beginn',{exact:true})).toHaveValue('10:00');
 await hoursCopy.getByRole('button',{name:'Öffnungszeiten übernehmen',exact:true}).click();await hoursCopy.getByRole('button',{name:'Zeiten ersetzen',exact:true}).click();
 await expect(form.getByLabel('Beginn',{exact:true}).first()).toHaveValue('09:00');await expect(form.getByLabel('Beginn',{exact:true}).nth(1)).toHaveValue('14:00');await form.getByLabel('Ende',{exact:true}).nth(1).fill('17:00');
 for(let i=2;i<=5;i++){await nav.getByRole('button',{name:`Workshop ${i}`,exact:true}).click();await priceCopy.getByRole('button',{name:'Preis übernehmen',exact:true}).click();await hoursCopy.getByRole('button',{name:'Öffnungszeiten übernehmen',exact:true}).click();await expect(hoursCopy.getByRole('button',{name:'Öffnungszeiten bereits übernommen',exact:true})).toBeDisabled();}
 expect(submissions).toHaveLength(0);expect(answers['hours.regular']).toEqual(value(sharedHours));expect(answers['operation.price_options']).toEqual(value(sharedPrices));
 await form.getByRole('button',{name:'Angebotsangaben speichern',exact:true}).click();await expect(form.getByRole('status').filter({hasText:/^Angebotsangaben gespeichert$/})).toBeVisible();
 expect(submissions).toHaveLength(1);expect(submissions[0].p_attribute_key).toBe('experience.profile');
 const saved=submissions[0].p_value as {offers:Array<{prices:Array<Record<string,unknown>>;schedule:Array<{weekday:number;start:string;end:string}>}>};expect(saved.offers[0].prices[0]).toEqual(originalPrice);
 for(let i=0;i<5;i++){expect(saved.offers[i].prices.at(-1)).toMatchObject({min:12,max:18,currency:'CHF',basis:'PER_PERSON',minimumAge:6,maximumAge:12,mandatoryFeesIncluded:false,conditions:{weekdays:[1],dayparts:['MIDDAY']}});expect(saved.offers[i].schedule).toEqual([{weekday:1,start:'09:00',end:'12:00'},{weekday:1,start:'14:00',end:i===0?'17:00':'18:00'}]);}
 await page.reload();await nav.getByRole('button',{name:'Workshop 1',exact:true}).click();await expect(form.getByLabel('Preis 2 Von',{exact:true})).toHaveValue('12');await expect(form.getByLabel('Ende',{exact:true}).nth(1)).toHaveValue('17:00');
 await priceCopy.evaluate(node=>node.scrollIntoView({block:'start',behavior:'instant'}));await expect(priceCopy.getByRole('heading',{name:'Preise vom Spot übernehmen',exact:true})).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath(`copy-common-${width}.png`)});
});
