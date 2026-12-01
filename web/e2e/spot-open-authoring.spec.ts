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
