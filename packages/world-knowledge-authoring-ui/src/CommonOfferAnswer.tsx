"use client";
import {useState} from "react";
import {EXPERIENCE_QUESTIONS,type ExperienceCategory,type ExperienceProfile} from "@backyrd/world-knowledge-core/browser";
import {OwnAnswer} from "./ExperienceProperties";
import {getOfferQuestionSections} from "./question-matrix";
import {addOwnExperienceAnswer} from "./own-answer";

const mapping:Readonly<Record<string,{key:string;label:string}>>={
 "offering.cuisines":{key:"food.cuisine",label:"Küchenrichtungen"},
 "offering.food_specialities":{key:"food.dish",label:"Spezialitäten"},
};
export const commonOfferAnswerQuestion=(attributeKey:string)=>mapping[attributeKey];

/** The common enum remains unchanged; own text belongs to confirmed services. */
export function CommonOfferAnswer({attributeKey,category,profile,onChange,onPendingChange,onOpenOffer,disabled}:{attributeKey:string;category:ExperienceCategory;profile:ExperienceProfile;onChange:(profile:ExperienceProfile)=>void;onPendingChange:(pending:boolean)=>void;onOpenOffer:(id:string)=>void;disabled?:boolean}){
 const [selected,setSelected]=useState<readonly string[]|null>(null);
 const spec=mapping[attributeKey];
 if(!spec)return null;
 const question=EXPERIENCE_QUESTIONS.find(q=>q.key===spec.key)!;
 const offers=profile.offers.filter(offer=>getOfferQuestionSections(category,offer.kind,offer.properties).some(section=>section.questions.some(q=>q.key===spec.key)));
 const selectedIds=selected??(offers.length===1?[offers[0]!.id]:[]);
 const createNew=selectedIds.includes("new-meal");
 const add=(text:string)=>{
  const ids=selectedIds.filter(id=>offers.some(offer=>offer.id===id));
  if(!ids.length&&!createNew)throw Error("offer_required");
  if(createNew&&profile.offers.length>=30)throw Error("experience_offer_limit");
  const next=createNew?{...profile,offers:[...profile.offers,{id:crypto.randomUUID(),kind:"FULL_MEAL",name:"Essensangebot",areaIds:[],properties:[],prices:[],schedule:[],validFrom:null,validUntil:null}]}:profile;
  const targets=createNew?[next.offers.at(-1)!.id]:ids;
  const updated={...next,offers:next.offers.map(offer=>targets.includes(offer.id)?{...offer,properties:addOwnExperienceAnswer(offer.properties,question,text,true)}:offer)};
  onChange(updated);setSelected(targets);
 };
 return <fieldset className="wk-common-own-answer" disabled={disabled} aria-label={`Eigene Angaben: ${spec.label}`}>
  <legend>Eigene Antwort zu {spec.label}</legend>
  <p>Trage hier deine eigene Formulierung ein. Wähle, für welches Angebot sie gilt. Die vorhandene allgemeine Auswahl bleibt erhalten.</p>
  <div className="wk-choices" role="group" aria-label={`Angebote für ${spec.label}`}>
   {offers.map(offer=><button type="button" className={selectedIds.includes(offer.id)?"selected":"wk-secondary"} aria-pressed={selectedIds.includes(offer.id)} key={offer.id} onClick={()=>setSelected(current=>{const active=current??selectedIds;return active.includes(offer.id)?active.filter(id=>id!==offer.id):[...active.filter(id=>id!=="new-meal"),offer.id];})}>{offer.name}</button>)}
   {offers.length>1&&<button type="button" className="wk-secondary" onClick={()=>setSelected(offers.map(offer=>offer.id))}>Für alle angezeigten Angebote</button>}
   {offers.length===0&&<button type="button" className={createNew?"selected":"wk-secondary"} aria-pressed={createNew} disabled={profile.offers.length>=30} onClick={()=>setSelected(["new-meal"])}>Für ein neues Essensangebot</button>}
  </div>
  {offers.length===0&&<p>Beim Übernehmen wird ein Essensangebot mit deiner Antwort angelegt. Preise und Zeiten bleiben offen.</p>}
  {!selectedIds.length&&<p>Wähle zuerst ein Angebot.</p>}
  <OwnAnswer label={spec.label} multiple canAdd={createNew||selectedIds.some(id=>offers.some(offer=>offer.id===id))} onAdd={add} onPendingChange={onPendingChange} />
  <p>Mit „Antwort übernehmen“ ergänzt du den Entwurf. Danach oben „Angebotsangaben speichern“ wählen.</p>
  {offers.flatMap(offer=>{const answers=offer.properties.filter(p=>p.key===spec.key&&p.state==="KNOWN"&&typeof p.value==="string");return answers.length?[<div className="wk-common-offer-answer" key={offer.id}><strong>{offer.name}</strong><span>{answers.map(p=>String(p.value)).join(" · ")}</span><button type="button" className="wk-secondary" onClick={()=>onOpenOffer(offer.id)}>Im Angebot bearbeiten</button></div>]:[];})}
 </fieldset>;
}
