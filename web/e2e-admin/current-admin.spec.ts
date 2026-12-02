import { test, expect, type Page } from '@playwright/test';
const adminId='ac612002-0000-4000-8000-000000000001';
async function admin(page:Page){
 const user={id:adminId,aud:'authenticated',role:'authenticated',email:'admin@fixture.invalid',app_metadata:{},user_metadata:{}};
 const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');const exp=Math.floor(Date.now()/1000)+3600;
 const session={access_token:`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:adminId,role:'authenticated',exp})}.fixture`,refresh_token:'fixture',expires_at:exp,expires_in:3600,token_type:'bearer',user};
 await page.addInitScript(s=>localStorage.setItem('sb-127-auth-token',JSON.stringify(s)),session);
 await page.route('**/auth/v1/user',route=>route.fulfill({json:user}));
 await page.route('**/rest/v1/rpc/admin_is_admin_v1',route=>route.fulfill({json:true}));
 await page.route('**/rest/v1/rpc/admin_list_product_feedback_v2',route=>route.fulfill({status:503,json:{error:'fixture_no_inbox'}}));
}
const overview=()=>({contractVersion:'backyrd.founder-live-product-overview@2.0',generatedAt:new Date().toISOString(),freshForSeconds:90,
 product:{effectiveState:'ON',generation:1,route:'decision-v13',singleRoute:true,legacyFallback:false,releaseHash:null,artifactHash:null,sourceSetHash:null,authorityExpiresAt:null},
 activity:{successfulDecisions24h:7,activeDecisionUsers24h:2,zeroResultDecisions24h:0,zeroResultRate24h:0,personalizedDecisions24h:1,lastSuccessfulDecisionAt:new Date().toISOString(),lastCurrentBindingSuccessAt:null,errorTelemetry:{status:'NOT_CANONICALLY_AVAILABLE',explanation:'Nicht als Null interpretieren'}},
 world:{approvedSpots:20,approvedBaselSpots:20,spotsWithClaims:18,spotsWithCanonicalSnapshot:18,spotsWithoutCanonicalSnapshot:2,snapshotCoveragePercent:90,openReviewItems:2,failedRebuilds:0,lastCanonicalRebuildAt:null,adminAuthoringActive:true},
 users:{registeredUsers:3,consentedUsers:1,usersWithIntelligenceProfile:1,learningEvents24h:2,learningEvents7d:4,lastLearningEventAt:null},
 trust:{needs_human_review:2,governance:{platform_health:{status:'healthy',open_incidents:0,critical_incidents:0,overdue_escalations:0},break_glass:{active_count:0}}},attention:[]});
for(const width of [390,1280])test(`Aktueller Überblick und klare Arbeitsbereiche bei ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});await admin(page);let fail=false;const calls:string[]=[];
 await page.route('**/rest/v1/rpc/founder_live_product_overview_v2',route=>{calls.push('current');return fail?route.fulfill({status:503,json:{message:'fixture unavailable'}}):route.fulfill({json:overview()});});
 await page.route('**/rest/v1/rpc/admin_founder_overview_v1',route=>{calls.push('legacy');return route.abort();});
 await page.goto('/dashboard');await expect(page.getByRole('heading',{name:'Dein Überblick'})).toBeVisible();
 await expect(page.getByText('Technisch abgeschlossene Decisions · 24 h',{exact:true})).toHaveCount(0);
 await expect(page.getByRole('link',{name:/Bilder ergänzen/})).toHaveAttribute('href','/spots/profile-status?image=missing');
 await expect(page.getByRole('link',{name:/Profilangaben ergänzen/})).toHaveAttribute('href','/spots/profile-status?state=missing');
 await expect(page.getByRole('link',{name:/Neue Spots prüfen/})).toHaveAttribute('href','/spots?status=pending');
 await expect(page.getByRole('region',{name:'Deine nächsten Schritte'})).toBeVisible();
 await expect(page.getByRole('link',{name:/Launch-Archiv/})).toHaveCount(0);
 await expect(page.getByText('Recommendation Funnel',{exact:true})).toHaveCount(0);
 const nav=width<700?page.getByRole('navigation',{name:'Mobile Admin-Navigation',exact:true}):page.getByRole('navigation',{name:'Admin-Navigation',exact:true});
 if(width<700)await page.getByRole('button',{name:'Menü öffnen',exact:true}).click();
 await expect(nav.locator('a.bi-navItem')).toHaveCount(8);
 await expect(nav.getByRole('link',{name:'Launch-Status',exact:true})).toHaveCount(0);
 await expect(nav.getByRole('link',{name:'Spot Health (historisch)',exact:true})).toHaveCount(0);
 if(width<700){await page.getByRole('button',{name:'Menü schließen',exact:true}).last().click();await expect.poll(()=>page.locator('.bi-mobileDrawer').evaluate(e=>e.getBoundingClientRect().left)).toBeGreaterThanOrEqual(width);}
 await page.screenshot({path:info.outputPath(`overview-${width}.png`),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 fail=true;await page.getByRole('button',{name:'Jetzt aktualisieren',exact:true}).click();await expect(page.getByText('Daten sind älter als erwartet',{exact:true})).toBeVisible();expect(calls).not.toContain('legacy');
});
test('Archivierte Ansichten laden keine historischen Gate- oder Score-Daten',async({page})=>{
 await admin(page);const forbidden:string[]=[];page.on('request',r=>{if(/founder_launch_(risks|gate_detail)|admin_spot_quality/.test(r.url()))forbidden.push(r.url());});
 for(const path of ['/spot-quality','/founder/launch-readiness','/founder/launch-readiness/old-gate']){
  await page.goto(path);await expect(page.getByText('Archiviert',{exact:true})).toBeVisible();await expect(page.getByText('Launch-ready',{exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:/aktualisieren|speichern/i})).toHaveCount(0);
 }
 expect(forbidden).toEqual([]);
});
test('Nutzerkennzahlen akzeptieren nur den aktuellen Datenvertrag',async({page})=>{
 await admin(page);let current=false;
 await page.route('**/rest/v1/rpc/admin_users_intelligence_v1',route=>route.fulfill({json:{...(current?{metricsVersion:'current-product@1.0',generatedAt:new Date().toISOString()}:{}),summary:{registered:1,active:1,activated:1,sessions:2},total:1,users:[{user_id:adminId,display_name:'Aktueller Testnutzer',email:'fixture@invalid',registered_at:new Date().toISOString(),last_active_at:null,sessions:2,screen_views:3,spot_opens:1,decisions:7,reviews:0,activated:true}]}}));
 await page.goto('/users');await expect(page.getByText(/Historische Kennzahlen werden hier nicht/)).toBeVisible();await expect(page.getByText('Aktueller Testnutzer',{exact:true})).toHaveCount(0);
 current=true;await page.reload();await expect(page.getByText('Aktueller Testnutzer',{exact:true})).toBeVisible();await expect(page.getByLabel('Datenquelle und Messabdeckung')).toContainText('gemessene vNext');
});

for(const width of [390,1280])test(`Spotliste zeigt gewählte Angaben nach erneutem Öffnen bei ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});await admin(page);
 await page.route('**/rest/v1/rpc/admin_spots_intelligence_v1',r=>r.fulfill({json:{metricsVersion:'current-product@1.0',generatedAt:new Date().toISOString(),categorySource:'WORLD_AUTHORING_CURRENT_V1',summary:{spots:1,viewed:1,partner_spots:0,views:7},spots:[{spot_id:adminId,name:'Beispielspot',city:'Basel',status:'pending',partner:false,primary_category:'EAT',views:7,decision_opens:2,reviews:1}]}}));
 await page.route('**/rest/v1/rpc/world_product_authoring_detail_v1',r=>r.fulfill({status:503,json:{}}));
 await page.goto('/spots?status=pending');await expect(page.getByRole('checkbox',{name:'Aufrufe',exact:true})).not.toBeChecked();
 await page.getByRole('checkbox',{name:'Aufrufe',exact:true}).check();await page.getByRole('checkbox',{name:'Profilstand',exact:true}).uncheck();
 await page.reload();await expect(page.getByRole('checkbox',{name:'Aufrufe',exact:true})).toBeChecked();await expect(page.getByRole('checkbox',{name:'Profilstand',exact:true})).not.toBeChecked();
 await expect(page.getByRole('combobox',{name:'Status filtern',exact:true})).toHaveValue('pending');
 if(width>800){await expect(page.getByRole('columnheader',{name:'Aufrufe',exact:true})).toBeVisible();await expect(page.getByRole('columnheader',{name:'Profilstand',exact:true})).toHaveCount(0);}
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
