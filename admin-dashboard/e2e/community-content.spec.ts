import { test, expect, type Page } from "@playwright/test";
const id="a4040000-0000-4000-8000-000000000020", userId="a4040000-0000-4000-8000-000000000001";
async function setup(page:Page,admin=true){
 const user={id:userId,aud:"authenticated",role:"authenticated",email:"admin@fixture.invalid",app_metadata:{},user_metadata:{}};
 const encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString("base64url"),exp=Math.floor(Date.now()/1000)+3600;
 await page.addInitScript(s=>{localStorage.setItem("sb-127-auth-token",JSON.stringify(s));localStorage.setItem("sb-example-auth-token",JSON.stringify(s));},{access_token:`${encode({alg:"HS256",typ:"JWT"})}.${encode({sub:userId,role:"authenticated",exp})}.fixture`,refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer",user});
 await page.route("**/auth/v1/user",r=>r.fulfill({json:user}));
 await page.route("**/rest/v1/rpc/admin_is_admin_v1",r=>r.fulfill({json:admin}));
 await page.route("**/rest/v1/rpc/admin_list_product_feedback_v2",r=>r.fulfill({status:503,json:{}}));
 let removed=false,attempts=0;const writes:Record<string,unknown>[]=[],reads:Record<string,unknown>[]=[];
 await page.route("**/rest/v1/rpc/admin_moment_content_list_v1",r=>{const body=r.request().postDataJSON();reads.push(body);return r.fulfill({json:{items:removed?[]:[{id,caption:"Ein überprüfbarer Moment",creator_name:"Beispiel Person",status:"published",visibility:"public",created_at:"2026-12-04T10:00:00Z",spot_name:"Beispielspot",media:[]}],total:removed?0:42}});});
 await page.route("**/rest/v1/rpc/admin_remove_community_content_v1",r=>{const body=r.request().postDataJSON();writes.push(body);if(++attempts===1)return r.fulfill({status:503,json:{message:"temporary_failure"}});removed=true;return r.fulfill({json:{ok:true,kind:body.p_kind,id:body.p_id,status:"removed",audit_id:10}});});
 return {writes,reads};
}
for(const width of [390,1280]){
 test(`Moment löschen: Bestätigung, Fehler und Retry bei ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:900});const fixture=await setup(page);await page.goto("/moments");
  await expect(page.getByText("Ein überprüfbarer Moment",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Moment löschen",exact:true}).click();await page.getByRole("button",{name:"Abbrechen",exact:true}).click();expect(fixture.writes).toHaveLength(0);
  await page.getByRole("button",{name:"Moment löschen",exact:true}).click();const dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("button",{name:"Moment löschen",exact:true})).toBeDisabled();
  await dialog.getByLabel("Löschgrund (intern)").fill("Doppelt veröffentlichter Testinhalt");
  await dialog.screenshot({path:info.outputPath(`content-removal-dialog-${width}.png`)});
  await dialog.getByRole("button",{name:"Moment löschen",exact:true}).click();await expect(dialog.getByRole("alert")).toContainText("nicht bestätigt");
  await expect(dialog.getByLabel("Löschgrund (intern)")).toHaveValue("Doppelt veröffentlichter Testinhalt");await expect(page.locator("article")).toContainText("Ein überprüfbarer Moment");
  await dialog.getByRole("button",{name:"Moment löschen",exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.getByRole("status")).toContainText("Moment gelöscht");
  expect(fixture.writes).toHaveLength(2);expect(fixture.writes.every(w=>w.p_kind==="moment"&&w.p_id===id)).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 });
 test(`Review löschen bestätigt den Admin-Vertrag bei ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});const fixture=await setup(page);
  await page.route("**/rest/v1/spots?*",r=>r.fulfill({json:{id,name:"Beispielspot",city:"Basel"}}));
  await page.route("**/rest/v1/reviews?*",r=>r.fulfill({json:[{id,text:"Meine Erfahrung",created_at:"2026-12-04T09:00:00Z",mood_a:"cozy",mood_b:null,profiles:{first_name:"Person"},mood_a_token:null,mood_b_token:null,review_photos:[]}]}));
  await page.goto(`/reviews/${id}`);await expect(page.getByText("Meine Erfahrung",{exact:true})).toBeVisible();await page.getByRole("button",{name:"Review löschen",exact:true}).click();const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("daraus entstandene Moments");await dialog.getByLabel("Löschgrund (intern)").fill("Dieser Test wurde versehentlich geteilt");
  await dialog.getByRole("button",{name:"Review löschen",exact:true}).click();await expect(dialog.getByRole("alert")).toBeVisible();await dialog.getByRole("button",{name:"Review löschen",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("Review und zugehörige Moments gelöscht");await expect(page.getByText("Meine Erfahrung",{exact:true})).toHaveCount(0);expect(fixture.writes.every(w=>w.p_kind==="review"&&w.p_id===id)).toBe(true);
 });
}
test("Moments außerhalb der Analytics-Topliste paginieren und durchsuchen",async({page})=>{
 const fixture=await setup(page);await page.goto("/moments");await expect(page.getByText("42 Moments",{exact:false})).toBeVisible();await page.getByRole("button",{name:"Weiter",exact:true}).click();await expect(page.getByText("Seite 2")).toBeVisible();await expect.poll(()=>fixture.reads.some(r=>r.p_offset===20)).toBe(true);
 await page.getByLabel("Moments suchen").fill("Beispiel");await expect.poll(()=>fixture.reads.some(r=>r.p_query==="Beispiel"&&r.p_offset===0)).toBe(true);
});
test("Unbestätigte Löschantwort entfernt keine Karte",async({page})=>{
 await setup(page);await page.route("**/rest/v1/rpc/admin_remove_community_content_v1",r=>r.fulfill({json:{ok:true,kind:"review",id,status:"removed",audit_id:10}}));await page.goto("/moments");await page.getByRole("button",{name:"Moment löschen",exact:true}).click();const dialog=page.getByRole("dialog");await dialog.getByLabel("Löschgrund (intern)").fill("Doppelt gespeicherter Testinhalt");await dialog.getByRole("button",{name:"Moment löschen",exact:true}).click();await expect(dialog.getByRole("alert")).toBeVisible();await expect(page.locator("article")).toContainText("Ein überprüfbarer Moment");
});
test("Nicht-Admins bekommen keine Inhaltsverwaltung",async({page})=>{
 const fixture=await setup(page,false);await page.goto("/moments");await expect(page.getByText(/Zugriff verweigert/)).toBeVisible();await expect(page.getByRole("button",{name:"Moment löschen",exact:true})).toHaveCount(0);expect(fixture.writes).toHaveLength(0);expect(fixture.reads).toHaveLength(0);
});

test("Fehlgeschlagene neue Suche zeigt keine alten Treffer unter dem neuen Filter",async({page})=>{
 await setup(page);await page.goto("/moments");await expect(page.getByText("Ein überprüfbarer Moment",{exact:true})).toBeVisible();
 await page.route("**/rest/v1/rpc/admin_moment_content_list_v1",r=>r.fulfill({status:503,json:{message:"offline"}}));
 await page.getByLabel("Moments suchen").fill("Anderer Spot");await expect(page.getByRole("region",{name:"Moments verwalten"}).getByRole("alert")).toContainText("konnten nicht geladen werden");
 await expect(page.getByText("Ein überprüfbarer Moment",{exact:true})).toHaveCount(0);
});
