import {test,expect,type Page} from '@playwright/test';
const adminId='ba612002-0000-4000-8000-000000000001';
const ids=[3,4,5,6].map(n=>`ba612002-0000-4000-8000-${String(n).padStart(12,'0')}`);
async function setup(page:Page){
 const user={id:adminId,aud:'authenticated',role:'authenticated',email:'admin@fixture.invalid',app_metadata:{},user_metadata:{}};
 const encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600;
 await page.addInitScript(s=>localStorage.setItem('sb-127-auth-token',JSON.stringify(s)),{access_token:`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:adminId,role:'authenticated',exp})}.fixture`,refresh_token:'fixture',expires_at:exp,expires_in:3600,token_type:'bearer',user});
 await page.route('**/auth/v1/user',r=>r.fulfill({json:user}));await page.route('**/rest/v1/rpc/admin_is_admin_v1',r=>r.fulfill({json:true}));await page.route('**/rest/v1/rpc/admin_list_product_feedback_v2',r=>r.fulfill({status:503,json:{}}));
 const names=['Restaurant vollständig','Restaurant offen','Café offen','Nicht prüfbar'];
 await page.route('**/rest/v1/rpc/admin_spots_intelligence_v1',r=>r.fulfill({json:{summary:{spots:4},spots:ids.map((id,i)=>({spot_id:id,name:names[i],city:'Basel',status:i===3?'pending':'approved',primary_category:'EAT'}))}}));
 const mutations:string[]=[];let retried=false;
 await page.route('**/api/admin/spot-profile-operations',async r=>{const body=r.request().postDataJSON();
  if(body.action==='status')return r.fulfill({json:{rows:ids.map((id,i)=>({id,name:names[i],city:'Basel',status:'approved',category:'EAT',placeTypes:[i===2?'CAFE':'RESTAURANT'],available:i!==3,profile:i===3?null:{state:'available',label:i===0?'Vollständig beantwortet':'Angaben offen',completeness:{completed:i===0?10:5,total:10,percent:i===0?100:50,sections:[{id:'hours',label:'Zeiten',checks:[{id:'hours.regular',label:'Öffnungszeiten',complete:i===0}]}]}},missing:i===0||i===3?[]:[{key:'hours.regular',label:'Öffnungszeiten'}],image:i===0?'chosen':i===2?'placeholder':'missing',checkedAt:new Date().toISOString()}))}});
  if(body.action==='preview')return r.fulfill({json:{rows:body.ids.map((id:string)=>({id,name:names[ids.indexOf(id)],action:body.change.kind==='IMAGE'&&id===ids[0]?'SKIP':'APPLY',reason:body.change.kind==='IMAGE'&&id===ids[0]?'Vorhandenes Titelbild bleibt erhalten.':'Fehlende Angabe wird ergänzt.',before:'Keine Angabe',after:'10',token:id}))}});
  if(body.action==='apply'){mutations.push(body.token);if(body.token===ids[1]&&!retried){retried=true;return r.fulfill({status:503,json:{error:'Verbindung unterbrochen'}});}return r.fulfill({json:{status:'APPLIED',replayed:false}});}
  return r.abort();
 });return mutations;
}
for(const width of [390,1280])test(`Profilstand und sichere Massenänderung bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});const writes=await setup(page);await page.goto('/spots/profile-status');
 await expect(page.getByText('4 von 4 Profilen geprüft · 3 auswertbar.')).toBeVisible();
 await page.getByRole('combobox',{name:'Ortstyp',exact:true}).selectOption('RESTAURANT');
 await expect(page.getByRole('region',{name:'Angaben im Überblick'})).toContainText('1 von 2');
 await expect(page.getByRole('checkbox',{name:'Café offen auswählen'})).toHaveCount(0);
 await expect(page.getByRole('checkbox',{name:'Nicht prüfbar auswählen'})).toBeDisabled();
 await page.getByRole('button',{name:'Alle 2 passenden auswählen',exact:true}).click();
 await page.getByRole('button',{name:'Angaben ändern',exact:true}).click();
 await expect(page.getByText('Eine Änderung. 2 ausgewählte Spots.')).toBeVisible();
 await page.getByRole('combobox',{name:'Was möchtest du ändern?',exact:true}).selectOption('capacity.seats_indoor');
 const bulk=page.getByRole('region',{name:'Massenänderung'});
 await bulk.locator('input[type=number]').fill('10');
 await bulk.getByRole('button',{name:'Übernehmen',exact:true}).click();
 await expect(page.getByText('Angabe vorgemerkt. Jetzt Vorschau prüfen.')).toBeVisible();
 expect(writes).toEqual([]);
 await page.getByRole('button',{name:'Änderungen zuerst ansehen',exact:true}).click();
 await expect(page.getByText('Vorschau bereit. Noch kein Spot wurde verändert.')).toBeVisible();expect(writes).toEqual([]);
 await page.screenshot({path:info.outputPath(`profile-preview-${width}.png`),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 await page.getByRole('button',{name:'2 Änderungen jetzt speichern',exact:true}).click();
 await expect(page.getByText('Nicht bestätigt',{exact:true})).toBeVisible();await expect(page.getByText('Gespeichert',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Nicht bestätigte erneut versuchen',exact:true}).click();
 await expect(page.getByText('Gespeichert',{exact:true})).toHaveCount(2);
 expect(writes.filter(id=>id===ids[0])).toHaveLength(1);expect(writes.filter(id=>id===ids[1])).toHaveLength(2);
});
test('Lückenfilter und Bilder unterscheiden sich von Vollständigkeit',async({page})=>{
 await setup(page);await page.goto('/spots/profile-status');await expect(page.getByText('4 von 4 Profilen geprüft · 3 auswertbar.')).toBeVisible();
 await page.getByRole('combobox',{name:'Fehlende Angabe hinzufügen',exact:true}).selectOption('hours.regular');await expect(page.getByRole('checkbox',{name:/auswählen$/})).toHaveCount(2);
 await page.getByRole('combobox',{name:'Titelbild',exact:true}).selectOption('placeholder');await expect(page.getByRole('checkbox',{name:'Café offen auswählen'})).toBeVisible();await expect(page.getByRole('checkbox',{name:/auswählen$/})).toHaveCount(1);
 await page.getByRole('checkbox',{name:'Café offen auswählen'}).check();await page.getByRole('combobox',{name:'Titelbild',exact:true}).selectOption('missing');await expect(page.getByText('1 davon außerhalb des Filters')).toBeVisible();
});

test('Gemeinsamer Platzhalter: ein Upload, sichere Standardwahl, keine Änderung ohne Speichern',async({page})=>{
 const writes=await setup(page);let uploads=0;const changes:unknown[]=[];
 page.on('request',r=>{if(r.url().includes('/api/admin/spot-profile-operations')){const b=r.postDataJSON();if(b.action==='preview')changes.push(b.change);}});
 await page.route('**/storage/v1/object/spot-photos/**',r=>{uploads++;return r.fulfill({json:{Key:'synthetic-upload'}});});
 await page.goto('/spots/profile-status');await expect(page.getByText('4 von 4 Profilen geprüft · 3 auswertbar.')).toBeVisible();
 await page.getByRole('combobox',{name:'Ortstyp',exact:true}).selectOption('RESTAURANT');
 await page.getByRole('button',{name:'Alle 2 passenden auswählen',exact:true}).click();await page.getByRole('button',{name:'Angaben ändern',exact:true}).click();
 await page.locator('input[type=file]').setInputFiles({name:'placeholder.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6xuEAAAAASUVORK5CYII=','base64')});
 await page.getByRole('button',{name:'Änderungen zuerst ansehen',exact:true}).click();
 await expect(page.getByText('Vorhandenes Titelbild bleibt erhalten.',{exact:true})).toBeVisible();expect(uploads).toBe(1);expect(writes).toEqual([]);
 expect(changes[0]).toMatchObject({kind:'IMAGE',placeholder:true,mode:'MISSING'});
 await page.getByRole('button',{name:'Änderungen zuerst ansehen',exact:true}).click();await expect(page.getByText('Vorschau bereit. Noch kein Spot wurde verändert.')).toBeVisible();expect(uploads).toBe(1);expect(writes).toEqual([]);
});
test('Zurücksetzen auf den leeren Ausgangswert verwirft auch eine fertige Vorschau',async({page})=>{
 const writes=await setup(page);await page.goto('/spots/profile-status');await expect(page.getByText('4 von 4 Profilen geprüft · 3 auswertbar.')).toBeVisible();
 await page.getByRole('checkbox',{name:'Restaurant offen auswählen'}).check();await page.getByRole('button',{name:'Angaben ändern',exact:true}).click();
 await page.getByRole('combobox',{name:'Was möchtest du ändern?',exact:true}).selectOption('capacity.seats_indoor');
 const input=page.getByRole('region',{name:'Massenänderung'}).locator('input[type=number]');await input.fill('99');await page.getByRole('region',{name:'Massenänderung'}).getByRole('button',{name:'Übernehmen',exact:true}).click();
 await page.getByRole('button',{name:'Änderungen zuerst ansehen',exact:true}).click();await expect(page.getByRole('button',{name:'1 Änderungen jetzt speichern',exact:true})).toBeVisible();
 await input.fill('');await expect(page.getByRole('button',{name:'1 Änderungen jetzt speichern',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Änderungen zuerst ansehen',exact:true})).toBeDisabled();expect(writes).toEqual([]);
});

for(const width of [390,1280])test(`Gespeicherte Ansichten, Listenauswahl und Aktionsleiste bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});const writes=await setup(page);await page.goto('/spots/profile-status?image=missing');
 await expect(page.getByText('4 von 4 Profilen geprüft · 3 auswertbar.')).toBeVisible();
 await expect(page.getByRole('combobox',{name:'Titelbild',exact:true})).toHaveValue('missing');
 await page.getByRole('combobox',{name:'Ortstyp',exact:true}).selectOption('RESTAURANT');
 await page.getByRole('textbox',{name:'Name der Ansicht',exact:true}).fill('Restaurants ohne Bild');
 await page.getByRole('button',{name:'Aktuelle Filter speichern',exact:true}).click();
 await expect(page.getByRole('button',{name:'Restaurants ohne Bild',exact:true})).toBeVisible();
 await page.getByRole('checkbox',{name:'Restaurant offen auswählen'}).check();
 const actions=page.getByRole('region',{name:'Aktionen für ausgewählte Spots'});
 await expect(actions).toContainText('1 Spots ausgewählt');
 if(width<800){await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));const rect=await actions.boundingBox();expect(rect?.y).toBeGreaterThan(0);expect((rect?.y??0)+(rect?.height??0)).toBeLessThan(930);}
 await page.getByRole('checkbox',{name:'Offene Angaben',exact:true}).uncheck();
 await page.reload();await expect(page.getByText('4 von 4 Profilen geprüft · 3 auswertbar.')).toBeVisible();
 await expect(page.getByRole('checkbox',{name:'Offene Angaben',exact:true})).not.toBeChecked();
 await expect(actions).toHaveCount(0);
 await page.getByRole('button',{name:'Restaurants ohne Bild',exact:true}).click();
 await expect(page.getByRole('combobox',{name:'Ortstyp',exact:true})).toHaveValue('RESTAURANT');
 await expect(page.getByRole('combobox',{name:'Titelbild',exact:true})).toHaveValue('missing');
 await page.getByRole('checkbox',{name:'Restaurant offen auswählen'}).check();
 await actions.getByRole('button',{name:'Bild setzen',exact:true}).click();
 await expect(page.getByRole('combobox',{name:'Was möchtest du ändern?',exact:true})).toHaveValue('IMAGE');
 await expect(page.getByRole('region',{name:'Massenänderung'})).toBeVisible();
 await page.getByRole('button',{name:'Schließen',exact:true}).click();
 await actions.getByRole('button',{name:'Auswahl aufheben',exact:true}).click();await expect(actions).toHaveCount(0);
 await page.getByRole('button',{name:'Ansicht löschen',exact:true}).click();await expect(page.getByRole('button',{name:'Restaurants ohne Bild',exact:true})).toHaveCount(0);
 expect(writes).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:info.outputPath(`workspace-${width}.png`),fullPage:true});
});

test('Schnellsuche: bestehende Admin-Grenzen, direkte Profile, Teilfehler und veraltete Antworten',async({page})=>{
 const writes=await setup(page);const calls:{path:string;query:string}[]=[];
 for(const [rpc,key] of [['admin_spots_intelligence_v1','spots'],['admin_users_intelligence_v1','users'],['admin_partners_intelligence_v1','partners']]){
  await page.route(`**/rest/v1/rpc/${rpc}`,async route=>{
   const body=route.request().postDataJSON();
   if(!body.p_search)return route.fallback();
   calls.push({path:rpc,query:body.p_search});
   if(body.p_search==='langsam')await new Promise(r=>setTimeout(r,1200));
   if(key==='partners'&&body.p_search!=='Owner')return route.fulfill({status:503,json:{message:'fixture unavailable'}});
   return route.fulfill({json:{metricsVersion:'current-product@1.0',generatedAt:new Date().toISOString(),[key]:key==='spots'?[{spot_id:ids[0],name:body.p_search+' Spot',city:'Basel'}]:key==='users'?[{user_id:adminId,display_name:body.p_search+' Person',email:'fixture@invalid'}]:[{spot_id:ids[1],owner_name:'Owner Beispiel',name:'Partner-Restaurant'}]}});
  });
 }
 await page.goto('/spots/profile-status');await expect(page.getByText('4 von 4 Profilen geprüft · 3 auswertbar.')).toBeVisible();
 const input=page.getByRole('searchbox',{name:'Schnellsuche',exact:true});await input.fill('V');await page.waitForTimeout(350);expect(calls).toHaveLength(0);
 await input.fill('langsam');await expect.poll(()=>calls.length).toBe(3);await input.fill('Volta');
 await expect(page.getByRole('link',{name:/Volta Spot/})).toHaveAttribute('href',`/spots/${ids[0]}/edit`);
 await expect(page.getByRole('link',{name:/Volta Person/})).toHaveAttribute('href',`/users/${adminId}`);
 await expect(page.getByText('Dieser Bereich konnte nicht durchsucht werden.')).toBeVisible();
 await page.waitForTimeout(1400);await expect(page.getByRole('link',{name:/langsam/})).toHaveCount(0);
 await input.fill('Owner');await expect(page.getByRole('link',{name:/Owner Beispiel/})).toHaveAttribute('href',`/spots/${ids[1]}/owner`);
 await input.press('Escape');await expect(input).toHaveValue('');await expect(page.locator('#admin-search-results')).toHaveCount(0);expect(writes).toEqual([]);
});

test('Ansichten bleiben kontogebunden; beschädigter oder gesperrter Browserspeicher wird ehrlich behandelt',async({page})=>{
 await setup(page);await page.addInitScript(()=>{
  localStorage.setItem('backyrd.admin.other-admin.spot-views.v1',JSON.stringify([{id:'other',name:'Fremde Ansicht',filters:{search:'',category:'all',placeType:'all',state:'all',image:'all',missing:[],match:'any'}}]));
  localStorage.setItem('backyrd.admin.ba612002-0000-4000-8000-000000000001.spot-views.v1','{broken');
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){if(key.startsWith('backyrd.admin.'))throw new DOMException('fixture quota','QuotaExceededError');return original.call(this,key,value);};
 });
 await page.goto('/spots/profile-status');await expect(page.getByText('4 von 4 Profilen geprüft · 3 auswertbar.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Fremde Ansicht',exact:true})).toHaveCount(0);
 await page.getByRole('textbox',{name:'Name der Ansicht',exact:true}).fill('Testansicht');await page.getByRole('button',{name:'Aktuelle Filter speichern',exact:true}).click();
 await expect(page.getByRole('region',{name:'Gespeicherte Ansichten'}).getByRole('alert')).toContainText('Dieser Browser kann die Ansicht gerade nicht speichern.');await expect(page.getByRole('button',{name:'Testansicht',exact:true})).toHaveCount(0);
});
