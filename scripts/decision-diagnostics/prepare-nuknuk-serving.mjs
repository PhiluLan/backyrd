import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {buildNuknukR12SearchRequest} from '../../packages/decision-vnext-core/dist/nuknuk-r12-profile.js';
import {buildNuknukDialogueUpdate} from '../../packages/decision-vnext-core/dist/nuknuk-dialogue.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function servingModelConfiguration(previous,adapter){
 const reference={now:'2026-12-01T12:00:00Z',timezone:'Europe/Zurich'};
 const request=buildNuknukR12SearchRequest({query:'Kaffee trinken in Basel.',reference});
 if(!isDeepStrictEqual(previous.schema,request.outputSchema))throw Error('serving_primary_schema_changed');
 const meaning={entities:[],facts:[],logic:null,bindings:[],extensions:[],uncertainties:[],weatherConditions:[]};
 const atomic=buildNuknukDialogueUpdate(request,meaning,[{question:null,answer:'Morgen.'}],true).outputSchema;
 const additionalSchemas=[...(previous.additionalSchemas??[])];
 if(!additionalSchemas.some(schema=>isDeepStrictEqual(schema,atomic)))additionalSchemas.push(atomic);
 return {...previous,adapter,additionalSchemas};
}
const cleanup=`stop() {
  trap '' HUP INT TERM
  rm -f "$run/endpoint.env"
  owned_alive() { [ -n "$1" ] && [ "$(/bin/ps -p "$1" -o ppid= | /usr/bin/tr -d ' ')" = "$$" ] && kill -0 "$1" 2>/dev/null; }
  for owned_pid in "\${tunnel_pid:-}" "\${gateway_pid:-}" "\${model_pid:-}" "\${awake_pid:-}"; do
    if owned_alive "$owned_pid"; then kill "$owned_pid" 2>/dev/null || true; fi
  done
  stop_deadline=$((SECONDS+8))
  while [ "$SECONDS" -lt "$stop_deadline" ]; do
    still_owned=0
    for owned_pid in "\${tunnel_pid:-}" "\${gateway_pid:-}" "\${model_pid:-}" "\${awake_pid:-}"; do
      if owned_alive "$owned_pid"; then still_owned=1; fi
    done
    [ "$still_owned" = 1 ] || break
    sleep .1
  done
  for owned_pid in "\${tunnel_pid:-}" "\${gateway_pid:-}" "\${model_pid:-}" "\${awake_pid:-}"; do
    if owned_alive "$owned_pid"; then kill -KILL "$owned_pid" 2>/dev/null || true; fi
  done
  # No unbounded wait: the independent watchdog still owns model-group cleanup.
}
`;
export function servingLauncher(previous,source,target){
 const start=previous.indexOf('stop() {'),end=previous.indexOf('trap stop EXIT',start);
 if(start<0||end<0)throw Error('serving_launcher_contract_changed');
 return (previous.slice(0,start)+cleanup+previous.slice(end)).replaceAll(source,target);
}
function main(){
 const args=process.argv.slice(2);if(args.length!==3)throw Error('usage_sourceOperation_targetOperation_mainSha');
 const[sourceArgument,targetArgument,mainSha]=args,source=resolve(sourceArgument),target=resolve(targetArgument);
 if(!/^[a-f0-9]{40}$/.test(mainSha)||execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()!==mainSha)throw Error('serving_checkout_identity');
 execFileSync('git',['merge-base','--is-ancestor',mainSha,'origin/main'],{cwd:root});
 if(existsSync(target))throw Error('serving_operation_exists');
 const adapter=readFileSync(join(source,'adapter/adapters.safetensors'));
 if(sha(adapter)!=='b585b6cf18d6b6fdad63838ded18336d0c9dcacb52ab89e689b153c163db9edb')throw Error('serving_adapter_identity');
 const adapterConfig=readFileSync(join(source,'adapter/adapter_config.json'));
 if(sha(adapterConfig)!=='b31013cd9d43e92b94b6c23f8459f64cdd8de87eeeaa6eb2e813e8cd5590f68a')throw Error('serving_adapter_configuration');
 const config=servingModelConfiguration(JSON.parse(readFileSync(join(source,'model-config.json'),'utf8')),join(target,'adapter'));
 const launcher=servingLauncher(readFileSync(join(source,'serve.sh'),'utf8'),source,target);
 for(const directory of ['','adapter','runtime','state'])mkdirSync(join(target,directory),{recursive:true,mode:0o700});
 writeFileSync(join(target,'adapter/adapters.safetensors'),adapter,{mode:0o600});
 writeFileSync(join(target,'adapter/adapter_config.json'),adapterConfig,{mode:0o600});
 writeFileSync(join(target,'model-config.json'),JSON.stringify(config,null,2),{mode:0o600});
 writeFileSync(join(target,'serve.sh'),launcher,{mode:0o700});
 const files={};
 for(const name of ['nuknuk-http.py','nuknuk-resource-guard.py','nuknuk-http-gateway.mjs']){
  const from=join(root,'scripts/decision-diagnostics',name);copyFileSync(from,join(target,'runtime',name));files[name]=sha(readFileSync(from));
 }
 const receipt={mainSha,adapterSha256:sha(adapter),prefixSha256:config.prefixSha256,source,target,files};
 writeFileSync(join(target,'preparation.json'),JSON.stringify(receipt,null,2),{mode:0o600});console.log(JSON.stringify(receipt));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
