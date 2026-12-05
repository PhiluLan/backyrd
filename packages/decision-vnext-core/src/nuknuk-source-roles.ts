import { librarianConcept } from "@backyrd/world-knowledge-core";
type Value = Record<string,unknown>;
const object=(v:unknown):v is Value=>v!==null && typeof v === "object" && !Array.isArray(v);
export const NUKNUK_SOURCE_ROLE_POLICY="backyrd.explicit-source-role-compatibility@1" as const;
/** Compatibility for observed R14 tags, mapped to existing canonical roles.
 * This is not a second interpreter: preserve all values/scopes/constraints;
 * source-ground any family change and leave ambiguous/negative text alone. */
export function normalizeNuknukSourceRoles(query:string,meaning:Value):Value {
    if(!Array.isArray(meaning.facts))return meaning;
    const original=meaning.facts;
    const perPerson=/\b(?:pro (?:Person|Kopf|Chopf)|je Person|per person|par personne)\b/iu.test(query);
    const plain=!/["„“«»]|\b(?:nicht|kein\w*|ohne|nöd|nid|statt|früher|damals|wollte|sagte|wenn|falls)\b/iu.test(query);
    const work=plain && /\b(?:Laptop|Notebook|Computer)\b/iu.test(query) && /\barbeiten\b/iu.test(query);
    const overnight=plain && /(?:^|[^\p{L}\p{M}])(?:übernachten|Übernachtung)(?![\p{L}\p{M}])/iu.test(query);
    const singleUnit=/\b(?:ein(?:e[nmrs]?)?|1|gemeinsame[nrs]?)\s+(?:Hotelzimmer|Familienzimmer|Zimmer|Tisch|Bahn|Raum|Escape[- ]?Room|Boot|Auto)\b/iu.test(query);
    const simpleLogic=meaning.logic==null || object(meaning.logic) && meaning.logic.kind==="ALL" && Array.isArray(meaning.logic.children)
        && meaning.logic.children.every(c=>object(c)&&c.kind==="FACT");
    const independentVisit=simpleLogic && (!Array.isArray(meaning.entities)
        || meaning.entities.filter(e=>object(e)&&e.kind==="ACTIVITY").length<=1);
    const selfGuided=independentVisit && /\b(?:ohne\s+(?:eine\s+)?Führung|auf eigene Faust|selbst(?:ständig|ändig) besichtigen)\b/iu.test(query)
        && !/["„“«»]|\b(?:nicht|wahlweise|optional|egal|oder|wenn|falls)\b/iu.test(query);
    const facts=original.map(f=>{
        // Company remains exact input context. Known capacity limits and
        // pricing still use it; explicit shared units retain mandatory proof.
        if(object(f)&&f.key==="people.count"&&f.modality==="REQUIRED"&&object(f.value)&&f.value.unit==="PEOPLE"&&f.value.operator==="EQ"
            && plain&&simpleLogic&&!singleUnit)return {...f,modality:"CONTEXT"};
        if(!object(f)||!object(f.value)||typeof f.value.text!=="string")return f;
        const text=f.value.text.trim().toLocaleLowerCase("de-CH");
        if(f.key==="budget.coverage"&&text==="per_person"&&perPerson)
            return {...f,key:"budget.scope",modality:"CONTEXT",value:{scope:"PER_PERSON"}};
        if(f.key==="experience.activity"&&["working","work","remote_work"].includes(text))
            return {...f,value:{text:"coworking"}};
        if(f.key==="experience.activity"&&text==="hiking")return {...f,value:{text:"hike"}};
        if(plain&&independentVisit&&f.key==="experience.activity"
            && (text==="indoor_activity"||librarianConcept(text)==="open_discovery")
            && /\b(?:drinnen|dinne|innen)\b/iu.test(query)
            && !/\b(?:möglichst|bevorzugt|optional|wahlweise)\b/iu.test(query))
            return {...f,key:/\b(?:Kind(?:er[n]?)?|Sohn|Tochter)\b/iu.test(query)?"condition.children":"experience.activity",
                value:{text:/\b(?:Kind(?:er[n]?)?|Sohn|Tochter)\b/iu.test(query)?"children_activity":"open_discovery"}};
        if(f.key==="participation.permission"&&["hounds_allowed","dog_allowed"].includes(text)
            && /\bHund(?:e)?\b/iu.test(query))return {...f,value:{text:"dogs_allowed"}};
        if(selfGuided&&f.key==="participation.format"&&text==="guided"&&f.modality==="REQUIRED")
            return {...f,value:{text:"self_guided"}};
        if(work&&f.key==="participation.accessibility"&&text==="remote_work")
            return {...f,key:"experience.activity",value:{text:"coworking"}};
        if(plain&&f.key==="participation.permission"&&librarianConcept(f.value.text)==="wifi"
            && /\b(?:WLAN|Wi-?Fi)\b/iu.test(query) && !/\b(?:darf|dürfen|erlaub\w*|gestatt\w*|Zugangsdaten|Nutzungsrecht)\b/iu.test(query))
            return {...f,key:"offer.facility",value:{text:"wifi"}};
        if(overnight&&f.key==="offer.kind"&&text==="accommodation")
            return {...f,key:"experience.activity",value:{text:"overnight_stay"}};
        if(plain&&f.key==="participation.format"&&text==="private_room"&&/\bHotelzimmer\b/iu.test(query))
            return {...f,key:"offer.kind"};
        if(plain&&f.key==="experience.purpose"&&librarianConcept(f.value.text)==="beginner"
            && /\bals\s+(?:Anfänger(?:in)?|Neuling)\b/iu.test(query))
            return {...f,key:"people.experience",modality:"CONTEXT"};
        return f;
    });
    // Literal compound intents must not collapse to a broader venue visit.
    // These additions are limited to one unqualified visit and preserve scope.
    if(selfGuided&&meaning.logic==null&&!facts.some(f=>object(f)&&f.key==='participation.format')
        &&(!Array.isArray(meaning.bindings)||!meaning.bindings.length)){
        const goals=facts.filter(f=>object(f)&&['experience.activity','offer.kind'].includes(String(f.key))&&f.modality==='REQUIRED');
        if(goals.length===1){
            const occupied=new Set([...facts,...(Array.isArray(meaning.entities)?meaning.entities:[])].filter(object).map(f=>f.id));
            let id='sourceIndependentVisit';while(occupied.has(id))id+='_';
            facts.push({id,key:'participation.format',value:{text:'self_guided'},subjectIds:(goals[0] as Value).subjectIds,modality:'REQUIRED',basis:'EXPLICIT'});
        }
    }
    if(plain&&independentVisit&&meaning.logic==null&&!/\b(?:oder|alternativ|wahlweise|egal|möglichst|bevorzugt|optional)\b/iu.test(query)){
        const occupied=new Set([...facts,...(Array.isArray(meaning.entities)?meaning.entities:[])].filter(object).map(f=>f.id));
        const add=(base:string,key:string,text:string,subjectIds:unknown)=>{
            let id=base;while(occupied.has(id))id+='_';occupied.add(id);
            facts.push({id,key,value:{text},subjectIds,modality:'REQUIRED',basis:'EXPLICIT'});
        };
        const indoor=facts.find(f=>object(f)&&object(f.value)&&['children_activity','open_discovery'].includes(String(f.value.text)));
        if(indoor&&/\b(?:drinnen|dinne|innen)\b/iu.test(query)&&!facts.some(f=>object(f)&&f.key==='offer.area'))
            add('sourceIndoorVisit','offer.area','indoor',(indoor as Value).subjectIds);
        const exhibition=facts.find(f=>object(f)&&object(f.value)&&f.key==='experience.activity'&&librarianConcept(String(f.value.text))==='exhibition');
        if(exhibition&&/\bKunstausstellung\w*\b/iu.test(query)&&!facts.some(f=>object(f)&&f.key==='experience.theme'))
            add('sourceExhibitionTheme','experience.theme','Kunst',(exhibition as Value).subjectIds);
    }
    return facts.length!==original.length||facts.some((f,index)=>f!==original[index]) ? {...meaning,facts} : meaning;
}
