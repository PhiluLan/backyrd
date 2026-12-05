import { test, expect, type Page } from "@playwright/test";
const caseId="a5050000-0000-4000-8000-000000000040",userId="a5050000-0000-4000-8000-000000000001";
async function setup(page:Page,withImage=false,held=false){
 const user={id:userId,aud:"authenticated",role:"authenticated",email:"admin@example.invalid",app_metadata:{},user_metadata:{}};
 const encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString("base64url"),exp=Math.floor(Date.now()/1000)+3600;
 await page.addInitScript(s=>{for(const key of ["sb-127-auth-token","sb-example-auth-token"])localStorage.setItem(key,JSON.stringify(s));},{access_token:`${encode({alg:"HS256",typ:"JWT"})}.${encode({sub:userId,role:"authenticated",exp})}.fixture`,refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer",user});
 await page.route("**/auth/v1/user",r=>r.fulfill({json:user}));
 await page.route("**/rest/v1/rpc/admin_is_admin_v1",r=>r.fulfill({json:true}));
 await page.route("**/rest/v1/rpc/admin_list_product_feedback_v2",r=>r.fulfill({status:503,json:{}}));
 let version=1,attempt=0;const writes:Record<string,unknown>[]=[];
 await page.route("**/rest/v1/rpc/safety_admin_case_detail_v1",r=>r.fulfill({json:{case:{id:caseId,priority:60,case_status:"needs_review",final_action:held?"temporary_hide":"allow",final_category:"harassment",final_severity:3,final_confidence:.5,explanation_code:held?"DIRECT_PERSONAL_ABUSE_PREPUBLICATION":null},content:{id:caseId,lifecycle_status:held?"hidden":"live",entity_type:"review",entity_id:caseId,text_content:`Synthetischer Inhalt ${version}`,content_hash:`snapshot-${version}`,actor_user_id:userId,image_urls:withImage?[`${caseId}/fixture.jpg`]:[]},actor:null,signals:[{id:"signal",flagged:true,source_content_hash:null,provider:"backyrd_local_policy"}],decision_events:[],reports:[],appeals:[],text_jobs:[],image_jobs:[]}}));
 await page.route("**/rest/v1/rpc/distribution_trust_admin_detail_v1",r=>r.fulfill({json:{}}));
 await page.route("**/rest/v1/rpc/safety_admin_decide_user_content_v2",r=>{writes.push(r.request().postDataJSON());attempt++;if(attempt===1){version=2;return r.fulfill({status:409,json:{message:"content_changed_review_again",code:"40001"}});}if(attempt===2)return r.fulfill({json:{ok:false}});return r.fulfill({json:{ok:true,case_id:caseId}});});
 return writes;
}
for(const width of [390,1280])test(`Moderation bindet Belege und zeigt Speicherfehler bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:900});const writes=await setup(page);await page.goto(`/safety-integrity/${caseId}`);
 await expect(page.getByText("Historische Prüfung · Inhaltsstand nicht nachweisbar")).toBeVisible();
 await page.getByRole("button",{name:"Entfernen",exact:false}).click();
 const save=page.getByRole("button",{name:"Entscheidung speichern",exact:true});await expect(save).toBeDisabled();
 await page.getByLabel("Grund der Maßnahme",{exact:true}).selectOption("harassment");
 const note=page.getByPlaceholder("Begründe die Entscheidung für die betroffene Person (mindestens 10 Zeichen) …");
 await note.fill("Dieser synthetische Inhalt enthält eine Beschimpfung.");await save.click();
 await expect(page.getByText("Der Inhalt wurde inzwischen geändert. Lade den Fall neu und prüfe den aktuellen Stand.")).toBeVisible();await expect(save).toBeDisabled();expect(writes[0].p_expected_content_hash).toBe("snapshot-1");
 await page.getByRole("button",{name:"Aktuellen Stand laden",exact:true}).click();await expect(note).toHaveValue("");
 await page.getByRole("button",{name:"Entfernen",exact:false}).click();await page.getByLabel("Grund der Maßnahme",{exact:true}).selectOption("harassment");await note.fill("Der neue Inhaltsstand wurde erneut menschlich geprüft.");await save.click();
 await expect(page.getByText("Die Speicherung wurde nicht bestätigt. Bitte lade den Fall neu und prüfe den Stand.")).toBeVisible();await expect(note).toHaveValue("Der neue Inhaltsstand wurde erneut menschlich geprüft.");expect(writes[1].p_expected_content_hash).toBe("snapshot-2");
 await page.screenshot({path:info.outputPath(`moderation-${width}.png`),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('Nicht verfügbare geschützte Bildbelege blockieren eine Moderationsentscheidung',async({page})=>{
 const writes=await setup(page,true);
 await page.route('**/functions/v1/content-media',r=>r.fulfill({status:403,json:{error:'authentication_required'}}));
 await page.goto(`/safety-integrity/${caseId}`);
 await expect(page.getByRole('alert').filter({hasText:'Bildbelege konnten nicht vollständig geladen werden'})).toBeVisible();
 await page.getByRole('button',{name:'Entfernen',exact:false}).click();
 await page.getByLabel('Grund der Maßnahme',{exact:true}).selectOption('harassment');
 await page.getByPlaceholder('Begründe die Entscheidung für die betroffene Person (mindestens 10 Zeichen) …').fill('Der Text ist synthetisch, die Bilder sind noch nicht prüfbar.');
 await expect(page.getByRole('button',{name:'Entscheidung speichern',exact:true})).toBeDisabled();expect(writes).toHaveLength(0);
});


test('Bildbelege müssen tatsächlich geladen sein; private Vorschau nutzt keine Storage-Signierung',async({page})=>{
 const writes=await setup(page,true);let storageSigns=0;let releaseImage:()=>void=()=>{};
 const held=new Promise<void>(resolve=>{releaseImage=resolve;});
 const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,x-client-info','access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
 await page.route('**/storage/v1/object/sign/**',r=>{storageSigns++;return r.fulfill({status:403});});
 await page.route('**/functions/v1/content-media**',async r=>{
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:cors});
  if(r.request().method()==='POST'){
   expect(r.request().headers().authorization).toMatch(/^Bearer /);
   const refs=r.request().postDataJSON().references as {value:string}[];
   return r.fulfill({headers:cors,json:{ok:true,expiresInSeconds:1800,assets:refs.map(ref=>({requested:ref.value,accessUrl:ref.value+'&cap=synthetic'}))}});
  }
  await held;
  return r.fulfill({headers:cors,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=','base64')});
 });
 await page.goto(`/safety-integrity/${caseId}`);
 await page.getByRole('button',{name:'Entfernen',exact:false}).click();await page.getByLabel('Grund der Maßnahme',{exact:true}).selectOption('harassment');
 await page.getByPlaceholder('Begründe die Entscheidung für die betroffene Person (mindestens 10 Zeichen) …').fill('Die Bildbelege müssen vor dieser menschlichen Entscheidung sichtbar sein.');
 const save=page.getByRole('button',{name:'Entscheidung speichern',exact:true});await expect(save).toBeDisabled();expect(writes).toHaveLength(0);
 releaseImage();const image=page.getByAltText('Zu prüfendes Bild 1',{exact:true});
 await expect.poll(()=>image.evaluate((img:HTMLImageElement)=>img.complete&&img.naturalWidth>0)).toBe(true);await expect(save).toBeEnabled();expect(storageSigns).toBe(0);expect(writes).toHaveLength(0);
});

test('Zurückgehaltene Beleidigung zeigt menschliche Prüfung statt Veröffentlichung',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});await setup(page,false,true);
 await page.goto(`/safety-integrity/${caseId}`);
 await expect(page.getByText('Automatisch zurückgehalten',{exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('held-review-390.png'),fullPage:true});
 await expect(page.getByRole('button',{name:'Entscheidung speichern',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
