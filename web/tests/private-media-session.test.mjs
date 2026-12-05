import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const base='https://media.example.invalid';
function load(path,dependencies){const exports={};const source=readFileSync(new URL(path,import.meta.url),'utf8');const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require','process',js)(exports,name=>{if(name in dependencies)return dependencies[name];throw Error('Unexpected dependency '+name);},{env:{NEXT_PUBLIC_SUPABASE_URL:base}});return exports;}
const contract=load('../../packages/shared/src/protected-media.ts',{});
const source=base+'/storage/v1/object/public/review-photos/example/a.jpg';
const request=[{value:source}];
for(const path of ['../lib/media-access.ts','../../mobile/lib/storage.ts','../../admin-dashboard/lib/mediaAccess.ts']){
 function setup({before='user-a',after=before,switchToken=false,fail=false,mutate=x=>x}={}){
  let sessions=0;const calls=[];
  const supabase={auth:{getSession:async()=>{sessions++;const id=sessions===1?before:after;return {data:{session:id?{user:{id},access_token:switchToken&&sessions>1?'token-b':'token-a'}:null},error:null};}},functions:{invoke:async(name,options)=>{calls.push({name,options});return {error:fail?Error('synthetic'):null,data:mutate({ok:true,expiresInSeconds:1800,assets:options.body.references.map(r=>({requested:r.value,accessUrl:contract.protectedMediaUrl(contract.protectedMediaReference(r.value,base,r.defaultBucket),base)+'&cap=synthetic'}))})};}}};
  const api=load(path,{'./supabase':{supabase,supabaseRuntimeUrl:base},'./supabaseClient':{supabase},'@/lib/supabase/client':{supabase},'../../packages/shared/src/protected-media':contract});return {api,calls};
 }
 test(path+': media request uses captured real session and rejects account changes',async()=>{
  const ok=setup();assert.ok((await ok.api.privateMediaAccess(request)).get(source));assert.equal(ok.calls[0].options.headers.Authorization,'Bearer token-a');
  for(const configuration of [{after:'user-b'},{after:null},{switchToken:true}])await assert.rejects(setup(configuration).api.privateMediaAccess(request),/Anmeldung/);
  const anon=setup({before:null});await assert.rejects(anon.api.privateMediaAccess(request),/melde/);assert.equal(anon.calls.length,0);
 });
 test(path+': partial or forged responses never become successful image access',async()=>{
  for(const mutate of [r=>({...r,expiresInSeconds:86400}),r=>({...r,assets:[]}),r=>({...r,assets:[{requested:source,accessUrl:'https://evil.invalid/private.jpg'}]}),r=>({...r,assets:[{requested:'another',accessUrl:null}]})])await assert.rejects(setup({mutate}).api.privateMediaAccess(request));
  await assert.rejects(setup({fail:true}).api.privateMediaAccess(request),/Fotos/);
 });
}

// Rendering must not treat a capability from props as the current viewer's grant.
const React=await import('react');const {renderToStaticMarkup}=await import('react-dom/server');
const {createRequire}=await import('node:module');const require=createRequire(import.meta.url);
const deps={'react':React,'react/jsx-runtime':require('react/jsx-runtime'),'@/lib/supabase/client':{supabase:{}},'@/lib/supabaseClient':{supabase:{}},'./media-access':{privateMediaAccess:()=>{throw Error('not rendered');}},'@/lib/mediaAccess':{privateMediaAccess:()=>{throw Error('not rendered');}},'../../packages/shared/src/protected-media':contract};
for(const path of ['../lib/use-private-image.ts','../../admin-dashboard/components/ProtectedImage.tsx'])test(path+': initial rendering never trusts a previous viewer capability',()=>{
 const exports={};const js=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 new Function('exports','require','process',js)(exports,name=>{if(name in deps)return deps[name];throw Error('Unexpected '+name);},{env:{NEXT_PUBLIC_SUPABASE_URL:base}});
 const old=contract.protectedMediaUrl(contract.protectedMediaReference(source,base),base)+'&cap=previous-viewer';
 const Element=exports.ProtectedImage??function Probe(){return React.createElement('img',{src:exports.usePrivateImage(old,'review-photos').src});};
 const html=renderToStaticMarkup(React.createElement(Element,{src:old,bucket:'review-photos',alt:'Fixture'}));assert.match(html,/functions\/v1\/content-media/);assert.doesNotMatch(html,/previous-viewer/);
});

test('Admin deletion resolves only the same own-project immutable Spot object across transports',()=>{
 const api=load('../../admin-dashboard/lib/server/spotPhotoDeletion.ts',{'../../../packages/shared/src/protected-media':contract});
 const raw=base+'/storage/v1/object/public/spot-photos/header-id.jpg';
 const alias=contract.protectedMediaUrl(contract.protectedMediaReference(raw,base),base);
 assert.equal(api.spotPhotoStoragePath(raw,base),'header-id.jpg');assert.equal(api.spotPhotoStoragePath(alias,base),'header-id.jpg');
 for(const bad of ['https://foreign.invalid/storage/v1/object/public/spot-photos/header-id.jpg',source,base+'/storage/v1/object/public/spot-photos/x/%2e%2e/y.jpg'])assert.equal(api.spotPhotoStoragePath(bad,base),null);
});
