import {test,expect,type Page} from '@playwright/test';
const id='a5060000-0000-4000-8000-000000000001';
const origin='https://example.invalid';
const original=origin+'/storage/v1/object/public/review-photos/'+id+'/0.jpg';
const gateway=origin+'/functions/v1/content-media?ref='+Buffer.from(JSON.stringify(['review-photos',id+'/0.jpg',original])).toString('base64url');
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,x-client-info','access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
async function setup(page:Page,allowed:boolean){
 const user={id,aud:'authenticated',role:'authenticated',email:'admin@example.invalid',app_metadata:{},user_metadata:{}};
 const encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600;
 await page.addInitScript(s=>localStorage.setItem('sb-example-auth-token',JSON.stringify(s)),{access_token:`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:id,role:'authenticated',exp})}.fixture`,refresh_token:'fixture',expires_at:exp,expires_in:3600,token_type:'bearer',user});
 await page.route('**/auth/v1/user',r=>r.fulfill({json:user}));
 await page.route('**/rest/v1/rpc/admin_is_admin_v1',r=>r.fulfill({json:true}));
 await page.route('**/rest/v1/rpc/admin_list_product_feedback_v2',r=>r.fulfill({status:503,json:{}}));
 await page.route('**/rest/v1/spots?*',r=>r.fulfill({json:{id,name:'Synthetischer Spot',city:'Basel'}}));
 await page.route('**/rest/v1/reviews?*',r=>r.fulfill({json:[{id,text:'Ein prüfbarer Bildbeleg',created_at:'2026-12-05T00:00:00Z',mood_a:null,mood_b:null,profiles:{first_name:'Beispiel'},mood_a_token:null,mood_b_token:null,review_photos:[{url:original}]}]}));
 const calls:{method:string;authenticated:boolean}[]=[];
 await page.route('**/functions/v1/content-media**',async r=>{
  const request=r.request(),method=request.method();
  if(method==='OPTIONS')return r.fulfill({status:204,headers:cors});
  calls.push({method,authenticated:Boolean(request.headers().authorization?.startsWith('Bearer '))});
  if(method==='POST')return r.fulfill({headers:cors,json:{ok:true,expiresInSeconds:1800,assets:[{requested:original,accessUrl:allowed?gateway+'&cap=synthetic':null}]}});
  if(allowed&&new URL(request.url()).searchParams.get('cap')==='synthetic')return r.fulfill({headers:cors,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=','base64')});
  return r.fulfill({status:404,headers:cors,json:{error:'media_not_available'}});
 });
 let rawStorageReads=0;
 await page.route('**/storage/v1/object/**',r=>{rawStorageReads++;return r.fulfill({status:403});});
 return {calls,get rawStorageReads(){return rawStorageReads;}};
}
for(const width of [390,1280]){
 test(`Admin prüft private Bildbelege mit tatsächlicher Sitzung bei ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:900});const fixture=await setup(page,true);await page.goto(`/reviews/${id}`);
  const image=page.locator('img[alt="Review-Aufnahme"]');await expect(image).toHaveAttribute('src',/cap=synthetic/);
  await expect.poll(()=>image.evaluate((img:HTMLImageElement)=>img.complete&&img.naturalWidth>0)).toBe(true);
  expect(fixture.calls.filter(c=>c.method==='POST')).toEqual([{method:'POST',authenticated:true}]);expect(fixture.rawStorageReads).toBe(0);
  await page.screenshot({path:info.outputPath(`private-review-${width}.png`),fullPage:true});
 });
 test(`Abgelehnte Bilder bleiben ohne Raw-URL-Ausweichpfad bei ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});const fixture=await setup(page,false);await page.goto(`/reviews/${id}`);
  await expect(page.getByText('Ein prüfbarer Bildbeleg',{exact:true})).toBeVisible();
  await expect(page.locator('img[alt="Review-Aufnahme"]')).toHaveCount(0);
  await expect(page.getByRole('img',{name:'Review-Aufnahme – Bild nicht verfügbar',exact:true})).toBeVisible();
  expect(fixture.calls.filter(c=>c.method==='POST')).toHaveLength(1);expect(fixture.rawStorageReads).toBe(0);
 });
}
