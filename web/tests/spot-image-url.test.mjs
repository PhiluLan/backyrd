import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdtemp,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
const dir=await mkdtemp(join(tmpdir(),'web-cover-'));
const path=join(dir,'cover.mjs');
await writeFile(path,ts.transpileModule(await readFile(new URL('../lib/spot-image-url.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText);
const {spotImageUrl}=await import(pathToFileURL(path));
test('shared placeholder keys and existing absolute covers resolve to the same selected source',()=>{
 const base='https://project.supabase.co';const key='bulk-placeholders/actor/asset.jpg';
 const expected=base+'/storage/v1/object/public/spot-photos/'+key;
 assert.equal(spotImageUrl(key,base),expected);assert.equal(spotImageUrl(expected,base),expected);
 assert.equal(spotImageUrl('header-spot.jpg',base),base+'/storage/v1/object/public/spot-photos/header-spot.jpg');
 assert.equal(spotImageUrl(null,base),null);
});
test('unsafe or unresolvable covers stay absent instead of creating a broken relative web URL',()=>{
 for(const key of ['../asset.jpg','folder/../asset.jpg','/asset.jpg','folder\\asset.jpg','folder//asset.jpg','\u0000asset'])assert.equal(spotImageUrl(key,'https://project.supabase.co'),null);
 assert.equal(spotImageUrl('https://user:password@foreign.invalid/a.jpg'),null);
 assert.equal(spotImageUrl('key','invalid'),null);assert.equal(spotImageUrl('key',''),null);
});
const {createRequire}=await import('node:module');const require=createRequire(import.meta.url);
let component=ts.transpileModule(await readFile(new URL('../components/canonical-spot-image.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
for(const module of ['react','react/jsx-runtime'])component=component.replaceAll(JSON.stringify(module),JSON.stringify(pathToFileURL(require.resolve(module)).href));
component=component.replace('"@/lib/spot-image-url"',JSON.stringify(pathToFileURL(path).href));
await writeFile(join(dir,'component.mjs'),component);
const {CanonicalSpotImage}=await import(pathToFileURL(join(dir,'component.mjs')));
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
test('the actual public image component renders the shared placeholder from Storage',()=>{
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://project.supabase.co';
 const html=renderToStaticMarkup(React.createElement(CanonicalSpotImage,{spotId:'fixture',spotName:'Fixture',ownerAdminImageUrl:'bulk-placeholders/actor/asset.jpg'}));
 assert.match(html,/src="https:\/\/project.supabase.co\/storage\/v1\/object\/public\/spot-photos\/bulk-placeholders\/actor\/asset.jpg"/);
 assert.doesNotMatch(html,/class="b-spot-fallback"/);
});
