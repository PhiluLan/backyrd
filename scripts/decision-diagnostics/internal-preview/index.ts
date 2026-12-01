import {timingSafeEqual} from 'node:crypto';
import {createInternalMeaningPreviewHandler} from '../../../packages/decision-vnext-core/dist/internal-meaning-preview.js';
import identity from './build-identity.json' with {type:'json'};

const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const apiKey=Deno.env.get('BACKYRD_NUKNUK_API_KEY');
const endpoint=Deno.env.get('BACKYRD_NUKNUK_ENDPOINT');
const model=Deno.env.get('BACKYRD_NUKNUK_MODEL');
if(!key||!apiKey||!endpoint||!model||identity.mode!=='INTERNAL_PREVIEW_CURRENT_BUILD')throw Error('internal_preview_configuration_missing');
const expected=new TextEncoder().encode(key);
Deno.serve(createInternalMeaningPreviewHandler({apiKey,endpoint,model,codeIdentity:identity,authorize(token){
    const actual=new TextEncoder().encode(token);
    return actual.length===expected.length&&timingSafeEqual(actual,expected);
}}));
