type ObjectValue = Record<string, unknown>;
const object = (value: unknown): value is ObjectValue => value !== null && typeof value === "object" && !Array.isArray(value);
export const NUKNUK_UNREFERENCED_SYMBOL_POLICY = "backyrd.unreferenced-fact-symbols@1" as const;
/** Opaque fact IDs carry no meaning when nothing references them. Canonicalize
 * collisions only in that closed case; never guess a referenced duplicate,
 * remove a fact or change its value, polarity, basis or entity scope. */
export function normalizeUnreferencedFactIds(meaning: ObjectValue): ObjectValue {
    if (!Array.isArray(meaning.facts) || !meaning.facts.length || meaning.facts.length > 256
        || !meaning.facts.every(f=>object(f) && typeof f.id === "string" && Array.isArray(f.subjectIds))
        || meaning.logic != null
        || !["bindings","extensions","weatherConditions"].every(key=>meaning[key] === undefined || Array.isArray(meaning[key]) && meaning[key].length === 0)
        || meaning.uncertainties !== undefined && (!Array.isArray(meaning.uncertainties)
            || !meaning.uncertainties.every(u=>object(u) && Array.isArray(u.relatedIds) && u.relatedIds.length === 0))) return meaning;
    const facts=meaning.facts as ObjectValue[];
    if (new Set(facts.map(f=>f.id)).size === facts.length) return meaning;
    const entities=meaning.entities??[];
    if (!Array.isArray(entities) || !entities.every(e=>object(e) && typeof e.id === "string")) return meaning;
    const uncertainties=Array.isArray(meaning.uncertainties)?meaning.uncertainties:[];
    const occupied=new Set([...entities,...uncertainties].filter(object).map(e=>e.id));
    const normalized=facts.map((fact,index)=>{
        let id=`sourceFact${index+1}`;while(occupied.has(id))id+="_";occupied.add(id);
        return {...fact,id};
    });
    return {...meaning,facts:normalized};
}
