import { WEEKDAYS, parseAttributeValue, type WeeklyScheduleDay, type PriceOption } from "./contracts.js";
import { PRICE_PURPOSE_LABELS } from "./registry.js";
import { formatPriceOptionsSummary } from "./authoring.js";
import { WORLD_VALUE_LABELS } from "./experience-language.js";
import { emptyExperienceConditions, getExperienceQuestions, type ExperienceProperty, type ExperienceProfile, type ExperienceScope, type ExperiencePrice, type ExperienceSchedule } from "./experience-profile.js";
/** Draft-only reuse. The editor must select a real scope and confirm before saving. */
export type ExperienceReuseSuggestion = { readonly id:string; readonly sourceKey:string; readonly label:string; readonly property:ExperienceProperty };
const mappings:Readonly<Record<string,string>>={"offering.cuisines":"food.cuisine","offering.food_specialities":"food.dish","accessibility.step_free_entrance":"amenity.step_free"};
const amenities:Readonly<Record<string,string>>={TOILET:"amenity.toilet",HIGH_CHAIR:"amenity.high_chair",CHANGING_TABLE:"amenity.changing_table",PARKING:"amenity.parking",PLAY_AREA:"amenity.playground",COVERED_OUTDOOR:"condition.weather_protection"};

export function experienceReuseSuggestions(answers:Readonly<Record<string,unknown>>,now:string):readonly ExperienceReuseSuggestion[]{
 const suggestions:ExperienceReuseSuggestion[]=[];
 for(const [sourceKey,raw] of Object.entries(answers)){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))continue;
  const row=raw as Record<string,unknown>;
  if(row.knowledgeState!=="KNOWN_VALUE")continue;
  const day=now.slice(0,10);
  if(typeof row.validFrom==="string"&&row.validFrom.slice(0,10)>day||typeof row.validUntil==="string"&&row.validUntil.slice(0,10)<day)continue;
  if(!mappings[sourceKey]&&sourceKey!=="amenity.features")continue;
  let parsed:unknown;try{parsed=parseAttributeValue(sourceKey,row.value);}catch{continue;}
  const values=Array.isArray(parsed)?parsed:[parsed];
  for(const [i,value] of values.entries()){
   const key=sourceKey==="amenity.features"&&typeof value==="string"?amenities[value]:mappings[sourceKey];if(!key)continue;
   const propertyValue=sourceKey==="amenity.features"?true:typeof value==="string"?WORLD_VALUE_LABELS[value]??value:value;
   if(typeof propertyValue!=="string"&&typeof propertyValue!=="boolean")continue;
   suggestions.push({id:`${sourceKey}:${i}`,sourceKey,label:`${sourceKey=== "amenity.features"?String(value):String(propertyValue)}`,property:{key,label:null,state:"KNOWN",value:propertyValue,conditions:{...emptyExperienceConditions(),validFrom:typeof row.validFrom==="string"?row.validFrom.slice(0,10):null,validUntil:typeof row.validUntil==="string"?row.validUntil.slice(0,10):null}}});
  }
 }
 return suggestions;
}
export function reuseExperienceProperty(profile:ExperienceProfile,suggestion:ExperienceReuseSuggestion,target:{readonly scope:ExperienceScope;readonly id:string|null}):ExperienceProfile{
 const offer=profile.offers.find(o=>o.id===target.id);
 if(target.scope==="OFFER"&&!offer||target.scope==="AREA"&&!profile.areas.some(a=>a.id===target.id))throw new Error("experience_reuse_target_invalid");
 if(!getExperienceQuestions(profile.category,target.scope,offer?.kind,profile.areas.find(a=>a.id===target.id)?.kind).some(q=>q.key===suggestion.property.key))throw new Error("experience_reuse_scope_invalid");
 const append=(values:readonly ExperienceProperty[])=>values.some(v=>JSON.stringify(v)===JSON.stringify(suggestion.property))?values:[...values,suggestion.property];
 return {...profile,reviewed:false,properties:target.scope==="SPOT"?append(profile.properties):profile.properties,areas:profile.areas.map(a=>target.scope==="AREA"&&a.id===target.id?{...a,properties:append(a.properties)}:a),offers:profile.offers.map(o=>target.scope==="OFFER"&&o.id===target.id?{...o,properties:append(o.properties)}:o)};
}

export type CommonOfferPrice = {
  readonly id: string;
  readonly label: string;
  readonly price: ExperiencePrice | null;
  readonly unavailableReason: string | null;
};

/** An explicit draft copy, not live inheritance. Never discard a price condition
 * that the offer contract cannot express. Unknown/held/expired facts aren't sources. */
export function commonOfferValues(answers: Readonly<Record<string, unknown>>, now: string) {
  const instant = Date.parse(now);
  const source = (key: string): Record<string, unknown> | null => {
    const raw = answers[key];
    if (!Number.isFinite(instant) || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const row = raw as Record<string, unknown>;
    if (row.knowledgeState !== "KNOWN_VALUE" || row.visibility !== undefined && row.visibility !== "PUBLIC") return null;
    for (const [field, end] of [["validFrom", false], ["validUntil", true]] as const) {
      const value = row[field];
      if (value === null || value === undefined) continue;
      if (typeof value !== "string") return null;
      const stamp = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T${end ? "23:59:59.999" : "00:00:00.000"}Z` : value);
      if (!Number.isFinite(stamp) || (end ? stamp < instant : stamp > instant)) return null;
    }
    return row;
  };
  const hours = source("hours.regular");
  let schedule: readonly ExperienceSchedule[] = [];
  let scheduleNotice = "Speichere die allgemeinen Öffnungszeiten zuerst unter Gemeinsame Spotangaben.";
  if (hours) {
    // Offer schedules have no independent validity window. Don't silently widen
    // a bounded source or change the lifetime of the whole offer to fit it.
    if (hours.validFrom || hours.validUntil) scheduleNotice = "Die allgemeinen Öffnungszeiten sind zeitlich begrenzt. Bitte erfasse die passenden Angebotszeiten direkt.";
    else try {
      const days = parseAttributeValue("hours.regular", hours.value) as readonly WeeklyScheduleDay[];
      schedule = days.flatMap(day => day.intervals.map(interval => ({ weekday: WEEKDAYS.indexOf(day.day) + 1, start: interval.start, end: interval.end })));
      scheduleNotice = schedule.length ? "Kopiert die regulären Zeiten. Sonderöffnungszeiten des Spots gelten weiterhin." : "In den allgemeinen Angaben sind keine offenen Zeitfenster gespeichert.";
    } catch { scheduleNotice = "Die gespeicherten Öffnungszeiten lassen sich nicht sicher übernehmen. Bitte prüfe sie bei den gemeinsamen Angaben."; }
  }
  const prices: CommonOfferPrice[] = [];
  const priceSource = source("operation.price_options");
  if (priceSource) try {
    const options = parseAttributeValue("operation.price_options", priceSource.value) as readonly PriceOption[];
    for (const [index, option] of options.entries()) {
      const c = option.conditions;
      const hasOtherConditions = c.area !== null || c.occasion !== null || c.groupSize !== null || c.ageContext !== null || c.accompaniment !== null || c.eventMode !== null;
      const boundedTimestamp = [priceSource.validFrom, priceSource.validUntil].some(value => value !== null && value !== undefined && (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)));
      const unavailableReason = !option.allOfferingsCovered ? "Der Umfang dieses Preises ist noch offen. Bitte kläre ihn zuerst bei den gemeinsamen Angaben."
        : hasOtherConditions || boundedTimestamp ? "Dieser Preis hat zusätzliche Bedingungen und lässt sich hier nicht vollständig übernehmen. Er bleibt bei den gemeinsamen Angaben erhalten." : null;
      const label = option.purposes.map(purpose => PRICE_PURPOSE_LABELS[purpose]).join(" + ");
      prices.push({ id: `operation.price_options:${index}`, label: formatPriceOptionsSummary([option]), unavailableReason,
        price: unavailableReason ? null : {
          label, currency: option.currency, min: option.min, max: option.max,
          basis: option.basis === "PER_PERSON_PER_NIGHT" ? "PER_PERSON_NIGHT" : option.basis,
          minimumAge: option.minimumAge, maximumAge: option.maximumAge,
          mandatoryFeesIncluded: option.mandatoryFeesIncluded, includes: label,
          conditions: { weekdays: c.days.map(day => WEEKDAYS.indexOf(day) + 1), dayparts: [...c.dayparts], event: null,
            validFrom: typeof priceSource.validFrom === "string" ? priceSource.validFrom : null,
            validUntil: typeof priceSource.validUntil === "string" ? priceSource.validUntil : null },
        },
      });
    }
  } catch { /* Invalid saved values remain in the shared editor; never invent a price. */ }
  return { schedule, scheduleNotice, prices };
}
