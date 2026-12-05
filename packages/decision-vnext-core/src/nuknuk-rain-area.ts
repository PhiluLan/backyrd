import {librarianConcept} from "@backyrd/world-knowledge-core";
type Value=Record<string,unknown>;
const object=(v:unknown):v is Value=>v!==null && typeof v === "object" && !Array.isArray(v);
export const NUKNUK_RAIN_AREA_POLICY="backyrd.explicit-rain-area-branch@1" as const;
/** Repair the finite 'bei Regen drinnen, sonst draussen' handoff, independently
 * of venue category. Source fixes branch meaning; actual weather stays unknown.
 * All non-area facts and scopes are retained. Arbitrary IF graphs are untouched. */
export function normalizeExplicitRainArea(query:string,meaning:Value):Value {
    const source=/^(.+),\s*bei Regen\s+(drinnen|draussen|draußen),?\s+sonst\s+(drinnen|draussen|draußen)[.!?]?$/iu.exec(query.trim());
    if(!source || source[2]===source[3] || /["„“«»]|\b(?:nicht|kein\w*|wenn|falls|bei Regen|früher|damals)\b/iu.test(source[1]!)
        || !Array.isArray(meaning.facts) || !meaning.facts.every(object)
        || !Array.isArray(meaning.entities) || !Array.isArray(meaning.weatherConditions)
        || !["bindings","extensions","uncertainties"].every(key=>Array.isArray(meaning[key]) && meaning[key].length===0)) return meaning;
    const facts=[...meaning.facts] as Value[], areas=facts.filter(f=>f.key==="offer.area");
    if(areas.length!==2 || areas.some(f=>f.modality!=="REQUIRED" || typeof f.id!=="string" || !object(f.value) || typeof f.value.text!=="string")
        || new Set(facts.map(f=>f.id)).size!==facts.length) return meaning;
    const desired=(text:string)=>text==="drinnen"?"indoor":"outdoor";
    const wet=areas.find(f=>librarianConcept((f.value as Value).text as string)===desired(source[2]!.toLocaleLowerCase("de-CH")));
    const dry=areas.find(f=>librarianConcept((f.value as Value).text as string)===desired(source[3]!.toLocaleLowerCase("de-CH")));
    if(!wet || !dry || wet===dry || !object(meaning.logic))return meaning;
    const nodes=meaning.logic.kind==="ALL" && Array.isArray(meaning.logic.children) ? meaning.logic.children : [meaning.logic];
    const conditionals=nodes.filter(n=>object(n)&&n.kind==="IF");
    if(conditionals.length!==1 || nodes.some(n=>!object(n)||!["FACT","IF"].includes(String(n.kind)))) return meaning;
    const branch=conditionals[0] as Value;
    const then=branch.then, otherwise=branch.else;
    if(!object(then)||!object(otherwise)||then.kind!=="FACT"||otherwise.kind!=="FACT"
        || !areas.some(f=>f.id===then.factId)||!areas.some(f=>f.id===otherwise.factId))return meaning;
    const weather=meaning.weatherConditions;
    if(weather.length>1 || weather.some(w=>!object(w)||w.state!=="RAIN"||w.detail!==null))return meaning;
    const occupied=new Set([...facts,...meaning.entities,...weather].filter(object).map(f=>f.id));
    const unique=(base:string)=>{let id=base;while(occupied.has(id))id+="_";occupied.add(id);return id;};
    const conditionId=unique("sourceAreaRain");
    const core=facts.filter(f=>["experience.activity","offer.kind","food.meal","food.drink","condition.children"].includes(String(f.key))&&f.modality==="REQUIRED");
    if(!core.length){
        if(!/\betwas\s+unternehmen\b/iu.test(source[1]!))return meaning;
        const children=/\b(?:Kindern?|Tochter|Sohn)\b/iu.test(source[1]!);
        facts.push({id:unique("sourceSharedVisit"),key:children?"condition.children":"experience.activity",value:{text:children?"children_activity":"open_discovery"},modality:"REQUIRED",basis:"INFERRED",subjectIds:[]});
    }
    if(/\bmit\s+meinen\s+Kindern\b/iu.test(source[1]!) && !facts.some(f=>f.key==="people.relationship"&&object(f.value)&&f.value.text==="adult_accompanied"))
        facts.push({id:unique("sourceFamilyCompany"),key:"people.relationship",value:{text:"adult_accompanied"},modality:"CONTEXT",basis:"INFERRED",subjectIds:[]});
    const shared=facts.filter(f=>f!==wet&&f!==dry&&!["CONTEXT","NOT_REQUIRED"].includes(String(f.modality))).map(f=>({kind:"FACT",factId:f.id}));
    return {...meaning,facts,logic:{kind:"ALL",children:[...shared,{kind:"IF",conditionFactId:conditionId,then:{kind:"FACT",factId:wet.id},else:{kind:"FACT",factId:dry.id}}]},
        weatherConditions:[{id:conditionId,basis:"EXPLICIT",subjectIds:[],role:"CONDITIONAL",state:"RAIN",detail:null}]};
}
