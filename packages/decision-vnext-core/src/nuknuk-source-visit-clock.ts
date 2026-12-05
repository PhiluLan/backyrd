import type { LunaMeaningOutput, LunaExpression } from "./product-luna-librarian.js";
export const NUKNUK_SOURCE_VISIT_CLOCK_POLICY = "backyrd.explicit-leading-visit-clock@1" as const;
function conjunctive(logic: LunaExpression | null): boolean {
    return logic === null || logic.kind === "FACT" || logic.kind === "ALL" && logic.children.every(conjunctive);
}
/** Recover only a single explicit start in a leading visit clause. Another
 * appointment, return deadline, alternative or negated time never enters this
 * rule. Calendar calculation and availability remain separate controls. */
export function protectLeadingVisitClock(query: string, meaning: LunaMeaningOutput): LunaMeaningOutput {
    if (!conjunctive(meaning.logic) || meaning.weatherConditions.length
        || meaning.entities.filter(e=>e.kind === "ACTIVITY").length > 1
        || /\b(?:nicht|kein\w*|nöd|nid|statt|oder|wenn|falls|termin|zurück|fertig|beenden|endet|losfahren|spätestens|frühestens|ab|vor|nach|gegen|ungefähr|etwa|möglichst|nachher|dänn|danach|vorher|hei|wiiter)\b/iu.test(query)) return meaning;
    const clocks=[...query.matchAll(/\bum\s+(\d{1,2})(?::([0-5]\d))?(?:\s*Uhr)?\b/giu)];
    const leading=/^(?:heute|morgen|übermorgen|am\s+(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag))\s+um\s+(\d{1,2})(?::([0-5]\d))?(?:\s*Uhr)?\s+möchte(?:n)?\s+(?:ich|wir)\b/iu.exec(query.trim());
    const spoken: Readonly<Record<string,number>>={eis:1,eini:1,zwoi:2,zwöi:2,zwei:2,drü:3,drei:3,vieri:4,vier:4,füfi:5,fünfi:5,sechsi:6,sibni:7,siebni:7,achti:8,nüni:9,zehni:10,elfi:11,zwölfi:12};
    const swiss=/^(?:mir\s+(?:wänd|wönd|wend|möchted)|ich\s+(?:möcht|möchte|will))\s+(?:hüt|huet|morn|übermorn)\s+(?:am|um)\s+(?:(halbi|halb)\s+)?(eis|eini|zwoi|zwöi|zwei|drü|drei|vieri|vier|füfi|fünfi|sechsi|sibni|siebni|achti|nüni|zehni|elfi|zwölfi)\s+(?:zobe|zabig|am\s+a?abig)\b/iu.exec(query.trim());
    const swissAfternoon=/^am\s+(?:Mäntig|Mändig|Zischtig|Mittwuch|Dunnschtig|Fritig|Samschtig|Sunntig|Sunndig)\s+am\s+(eis|eini|zwoi|zwöi|zwei|drü|drei|vieri|vier|füfi|fünfi)\s+am\s+Namittag\b/iu.exec(query.trim());
    const arrival=/\bAnkunft\s+(?:ist\s+)?um\s+(\d{1,2})(?::([0-5]\d))?(?:\s*Uhr)?\b/iu.exec(query);
    let time: string;
    if(leading && clocks.length===1 && Number(leading[1])<=23)time=`${leading[1]!.padStart(2,"0")}:${leading[2]??"00"}`;
    else if(swiss && clocks.length===0){
        const target=spoken[swiss[2]!.toLocaleLowerCase("de-CH")]!;
        if(target===12&&!swiss[1])return meaning; // midnight needs its own date semantics
        const hour=(swiss[1]?(target+11)%12:target%12)+12;
        time=`${String(hour).padStart(2,"0")}:${swiss[1]?"30":"00"}`;
    }else if(swissAfternoon&&clocks.length===0)time=`${String(spoken[swissAfternoon[1]!.toLocaleLowerCase('de-CH')]!+12).padStart(2,'0')}:00`;
    else if(arrival&&clocks.length===1&&Number(arrival[1])<=23)time=`${arrival[1]!.padStart(2,'0')}:${arrival[2]??'00'}`;
    else return meaning;
    const dates=meaning.facts.filter(f=>f.key === "time.date" && f.modality === "REQUIRED" && "date" in f.value && f.value.operator === "EQ");
    const starts=meaning.facts.filter(f=>f.key === "time.clock_start");
    if (dates.length !== 1 || starts.length > 1 || starts.some(f=>f.modality !== "REQUIRED" || !("time" in f.value) || f.value.operator !== "EQ")) return meaning;
    const value={time,operator:"EQ" as const,timezone:"Europe/Zurich"};
    if (starts.length) return {...meaning,facts:meaning.facts.map(f=>f.key === "time.clock_start" && f.id === starts[0]!.id ? {...f,value} : f)};
    const occupied=new Set([...meaning.facts,...meaning.entities,...meaning.extensions,...meaning.weatherConditions].map(row=>row.id));
    let id="sourceVisitClock";while(occupied.has(id)) id+="_";
    return {...meaning,facts:[...meaning.facts,{id,key:"time.clock_start",value,modality:"REQUIRED",basis:"EXPLICIT",subjectIds:[]}]};
}
