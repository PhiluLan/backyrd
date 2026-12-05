import type {LibrarianFact,LibrarianRequest} from "./product-luna-librarian.js";
/** Select one explicit total without summing subgroups or choosing the largest
 * number. Nested adult/child/diet groups do not invalidate a known party total. */
export function librarianTotalParticipantCount(facts:readonly LibrarianFact[],request:LibrarianRequest):number|null {
    const counts=facts.filter(f=>f.key === "people.count" && !["EXCLUDED","PREFERRED","NOT_REQUIRED"].includes(f.modality)
        && f.value.kind === "COUNT" && f.value.operator === "EQ" && f.value.unit === "PEOPLE");
    const global=counts.filter(f=>!f.subjectIds.length);
    const memberGroups=new Set(request.entities.filter(e=>e.kind === "GROUP").flatMap(e=>e.members)
        .filter(id=>request.entities.some(e=>e.id===id && e.kind === "GROUP")));
    const activeActivities=new Set(facts.flatMap(f=>f.subjectIds).filter(id=>request.entities.some(e=>e.id===id && e.kind === "ACTIVITY")));
    const roots=counts.filter(f=>f.subjectIds.length===1 && request.entities.some(e=>e.id===f.subjectIds[0] && e.kind === "GROUP")
        && !memberGroups.has(f.subjectIds[0]!));
    const soleActivity=activeActivities.size===1 ? counts.filter(f=>f.subjectIds.length===1 && activeActivities.has(f.subjectIds[0]!)) : [];
    const totals=global.length ? global : roots.length ? roots : soleActivity;
    if(!totals.length)return null;
    const values=totals.flatMap(f=>f.value.kind === "COUNT" ? [f.value.amount] : []);
    if(new Set(values).size!==1 || !global.length && new Set(totals.flatMap(f=>f.subjectIds)).size!==1)return null;
    const total=values[0]!;
    if(counts.some(f=>f.value.kind === "COUNT" && f.value.amount>total))return null;
    const named=totals.flatMap(f=>f.subjectIds.flatMap(id=>request.entities.find(e=>e.id===id)?.members??[]));
    return new Set(named).size>total ? null : total;
}
