"use client";
import { experienceSaveErrorMessage } from "./authoring-rpc-errors";
import { useRef, useState } from "react";
import { offerLabel } from "./experience-offer-guidance";
import { ExperienceReferences } from "./ExperienceReferences";
import { categoryOfferChoices, experienceQuestionSections, getExperienceAdditionalQuestions, getExperienceCareQuestions, getExperienceAuthoringQuestions, setSimpleOfferSetting, simpleOfferSetting, type ExperienceWorkspace } from "./experience-authoring";
import { Conditions, Properties } from "./ExperienceProperties";
import { experiencePriceIncludes } from "./experience-answer-guidance";
import { SPOT_TYPE_CATALOG, OFFER_CATALOG, AREA_CATALOG, EXPERIENCE_QUESTIONS, experienceCategoryFromAnswers, EXPERIENCE_TEMPLATES, emptyExperienceProfile, emptyExperienceConditions, parseAttributeValue, WEEKDAYS, type WeeklyScheduleDay, experienceReuseSuggestions, reuseExperienceProperty, parseExperienceProfile, type ExperienceCategory, type ExperienceProfile, type ExperienceProperty, type ExperienceScope, type ExperienceOffer, type ExperiencePrice } from "@backyrd/world-knowledge-core/browser";
const weekdays=["Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag","Sonntag"];
const nullableNumber=(v:string)=>v===""?null:Number(v);
const displayValue=(v:unknown)=>v===true?"Ja":v===false?"Nein":String(v);
function Choice({label,value,options,onChange}:{label:string;value:string;options:readonly {value:string;label:string}[];onChange:(value:string)=>void}){
 return <fieldset className="wk-setting-choice"><legend>{label}</legend><div className="wk-choices" aria-label={label}>{options.map(option=><button type="button" key={option.value} aria-pressed={value===option.value} className={value===option.value?"selected":"wk-secondary"} onClick={()=>onChange(option.value)}>{option.label}</button>)}</div></fieldset>;
}
function AreaSearch({label,disabled,onSelect}:{label:string;disabled?:boolean;onSelect:(kind:string,name:string)=>void}){
 const [query,setQuery]=useState("");
 const matches=query.trim()?AREA_CATALOG.filter(area=>area.label.toLocaleLowerCase("de-CH").includes(query.trim().toLocaleLowerCase("de-CH"))):[];
 return <div className="wk-property-picker"><label>{label}<input className="wk-input" placeholder="Zum Beispiel Terrasse oder Becken" value={query} disabled={disabled} onChange={event=>setQuery(event.target.value)}/></label><div className="wk-choices">{matches.map(area=><button type="button" className="wk-secondary" key={area.kind} disabled={disabled} onClick={()=>{onSelect(area.kind,area.label);setQuery("");}}>{area.label}</button>)}</div>{query&&!matches.length&&<p>Kein passender Bereich gefunden. Du kannst einen eigenen Bereich anlegen.</p>}</div>;
}
function Prices({category,offerKind,values,onChange}:{category:ExperienceCategory;offerKind:string;values:readonly ExperiencePrice[];onChange:(value:readonly ExperiencePrice[])=>void}){
  const update=(i:number,patch:Partial<ExperiencePrice>)=>onChange(values.map((v,j)=>i===j?{...v,...patch}:v));
  const purposes=experiencePriceIncludes(category,offerKind);
  return <section className="wk-stack"><h3>Preise ({values.length})</h3><p>Ein „ab“-Preis hat keine bestätigte Obergrenze. Altersgrenzen hier gelten nur für den Preis. Sie sind keine Zutrittsregeln.</p>{values.map((p,i)=><section key={i} className="wk-experience-card">
    <label>Preisbezeichnung<input className="wk-input" maxLength={160} placeholder={category==="SPORT"?"Zum Beispiel Einzeleintritt Erwachsene":category==="ZOO"||category==="MUSEUM"?"Zum Beispiel Eintritt Erwachsene":"Zum Beispiel Apéro pro Person"} value={p.label} onChange={e=>update(i,{label:e.target.value})}/></label>
    <div className="wk-grid"><label>Von<input aria-label={`Preis ${i+1} Von`} className="wk-input" type="number" min={0} max={100000} step="0.01" value={Number.isFinite(p.min)?p.min:""} onChange={e=>update(i,{min:e.target.value===""?Number.NaN:Number(e.target.value)})}/></label><label>Bis (leer = ab-Preis)<input aria-label={`Preis ${i+1} Bis`} className="wk-input" type="number" min={0} max={100000} step="0.01" value={p.max??""} onChange={e=>update(i,{max:nullableNumber(e.target.value)})}/></label>
    <Choice label="Währung" value={p.currency} options={["CHF","EUR","USD","GBP"].map(value=>({value,label:value}))} onChange={currency=>update(i,{currency})}/><Choice label="Berechnung" value={p.basis} options={[{value:"PER_PERSON",label:"Pro Person"},{value:"PER_GROUP",label:"Gesamte Gruppe"},{value:"PER_ITEM",label:"Pro Artikel"},{value:"PER_ROOM_NIGHT",label:"Pro Zimmer / Nacht"},{value:"PER_PERSON_NIGHT",label:"Pro Person / Nacht"},{value:"PER_SITE_NIGHT",label:"Pro Stellplatz / Nacht"}]} onChange={basis=>update(i,{basis:basis as ExperiencePrice["basis"]})}/>
    <label>Ab Alter<input className="wk-input" type="number" min={0} max={130} value={p.minimumAge??""} onChange={e=>update(i,{minimumAge:nullableNumber(e.target.value)})}/></label><label>Bis Alter<input className="wk-input" type="number" min={0} max={130} value={p.maximumAge??""} onChange={e=>update(i,{maximumAge:nullableNumber(e.target.value)})}/></label></div>
    <Choice label="Alle Pflichtkosten enthalten?" value={p.mandatoryFeesIncluded===null?"unknown":String(p.mandatoryFeesIncluded)} options={[{value:"true",label:"Ja"},{value:"false",label:"Nein, es kommt etwas dazu"},{value:"unknown",label:"Noch offen"}]} onChange={value=>update(i,{mandatoryFeesIncluded:value==="unknown"?null:value==="true"})}/>
    <Choice label="Preis gilt für" value={p.includes} options={[...new Set([...purposes,...(p.includes?[p.includes]:[])])].map(value=>({value,label:value}))} onChange={includes=>update(i,{includes})}/><p>Wähle den Zweck dieses Preises, für ein Paket zum Beispiel Apéro. In der Preisbezeichnung kannst du das Paket benennen. Ein Gesamtpreis bleibt ein Gesamtpreis.</p><Conditions value={p.conditions} onChange={conditions=>update(i,{conditions})}/><button type="button" className="wk-secondary" onClick={()=>onChange(values.filter((_,j)=>j!==i))}>Preis entfernen</button>
  </section>)}<button type="button" className="wk-secondary" disabled={values.length>=30} onClick={()=>onChange([...values,{label:"",currency:"CHF",min:Number.NaN,max:null,basis:"PER_PERSON",minimumAge:null,maximumAge:null,mandatoryFeesIncluded:null,includes:"",conditions:emptyExperienceConditions()}])}>+ Preis hinzufügen</button></section>;
}

// Compare draft contents, not the review marker or object-key insertion order.
const profileFingerprint=(profile:ExperienceProfile)=>JSON.stringify({...profile,reviewed:false},(_key,value:unknown)=>
 typeof value === "number" && !Number.isFinite(value) ? {$draftNumber:String(value)} : value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))) : value);

type Editor = {scope:"OFFER"|"AREA";id:string};
type Props = {
 existingAnswers?:Readonly<Record<string,unknown>>;
 value:unknown;
 onChange:(value:ExperienceProfile)=>void;
 onSave:(value:ExperienceProfile)=>Promise<void>;
 disabled?:boolean;
 onDirtyChange?:(dirty:boolean)=>void;
 onContinue?:()=>void;
 initialWorkspace?:ExperienceWorkspace;
 sharedFacilitiesManaged?:boolean;
};
export function ExperienceInput({value,onChange,onSave,disabled,existingAnswers={},onDirtyChange,onContinue,initialWorkspace="OFFERS",sharedFacilitiesManaged=false}:Props){
 const [initial]=useState(()=>{try{return {profile:parseExperienceProfile(value,false),invalid:false};}catch{return {profile:emptyExperienceProfile(experienceCategoryFromAnswers(existingAnswers)??"OTHER"),invalid:value!=null&&value!==""};}});
 const [baseline,setBaseline]=useState(initial.profile),[profile,setProfile]=useState(initial.profile);
 const workspace=initialWorkspace;
 const [editor,setEditor]=useState<Editor|null>(null);
 const [addingWorkspace,setAddingWorkspace]=useState<ExperienceWorkspace|null>(null);
 const adding=addingWorkspace===workspace||(workspace==="OFFERS"&&profile.offers.length===0);
 const setAdding=(next:boolean)=>setAddingWorkspace(next?workspace:null);
 const [busy,setBusy]=useState(false);
 const saving=useRef(false);
 const [error,setError]=useState<string|null>(null),[saved,setSaved]=useState(false),[dirty,setDirty]=useState(false);
 const [reuseTarget,setReuseTarget]=useState("");
 const top=useRef<HTMLDivElement>(null);
 const focus=()=>requestAnimationFrame(()=>{top.current?.scrollIntoView({block:"start",behavior:"instant"});top.current?.focus({preventScroll:true});});
 const change=(next:ExperienceProfile)=>{const changed=profileFingerprint(next)!==profileFingerprint(baseline);const draft=changed?{...next,reviewed:false}:baseline;setProfile(draft);onChange(draft);setSaved(false);setError(null);setDirty(changed);onDirtyChange?.(changed);};
 const category=experienceCategoryFromAnswers(existingAnswers)??profile.category;
 const templates=EXPERIENCE_TEMPLATES[category];
 const offerChoices=categoryOfferChoices(category);
 const [extraOpen,setExtraOpen]=useState(false);
 const [propertySearch,setPropertySearch]=useState("");
 const [offerTab,setOfferTab]=useState("details");
 const [expandedTopics,setExpandedTopics]=useState<string[]>([]);
 const updateOffer=(id:string,patch:Partial<ExperienceOffer>)=>change({...profile,offers:profile.offers.map(offer=>offer.id===id?{...offer,...patch}:offer)});
 const groupsFor=(scope:ExperienceScope,kind?:string,values:readonly ExperienceProperty[]=[])=>{
  const questions=getExperienceCareQuestions(category,scope,scope==="OFFER"?kind:undefined,scope==="AREA"?kind:undefined,existingAnswers,sharedFacilitiesManaged,values);
  return [...questions.map(question=>question.label),...(values.some(value=>!questions.some(question=>question.key===value.key))?["Zusätzliche Hinweise"]:[])];
 };
 const additionalControl=(scope:ExperienceScope,kind:string|undefined,values:readonly ExperienceProperty[],onPropertiesChange:(properties:readonly ExperienceProperty[])=>void)=>{
  const candidates=[...getExperienceCareQuestions(category,scope,scope==="OFFER"?kind:undefined,scope==="AREA"?kind:undefined,existingAnswers,sharedFacilitiesManaged,values),...getExperienceAdditionalQuestions(category,scope,scope==="OFFER"?kind:undefined,scope==="AREA"?kind:undefined,existingAnswers,sharedFacilitiesManaged,values)];
  const primary=experienceQuestionSections(category,scope,scope==="OFFER"?kind:undefined,scope==="AREA"?kind:undefined,existingAnswers).primary;
  const choices=candidates.filter((q,i)=>candidates.findIndex(v=>v.key===q.key)===i&&(scope==="SPOT"||!primary.some(v=>v.key===q.key))&&!values.some(v=>v.key===q.key)&&q.label.toLocaleLowerCase("de-CH").includes(propertySearch.toLocaleLowerCase("de-CH")));
  const add=(key:string)=>{onPropertiesChange([...values,{key,label:key==="custom.detail"?"Zusätzlicher Hinweis":null,state:"UNKNOWN",value:null,conditions:emptyExperienceConditions()}]);setExpandedTopics(current=>[...new Set([...current,candidates.find(q=>q.key===key)?.label??"Zusätzliche Hinweise"])]);setExtraOpen(false);setPropertySearch("");};
  return <section className="wk-property-add"><button type="button" className="wk-secondary" aria-expanded={extraOpen} onClick={()=>setExtraOpen(!extraOpen)}>{extraOpen?"Auswahl schliessen":"+ Angabe ergänzen"}</button>{extraOpen&&<div className="wk-property-picker"><label>Welche Angabe möchtest du ergänzen?<input className="wk-input" placeholder="Zum Beispiel Dauer oder Altersgrenze" value={propertySearch} onChange={event=>setPropertySearch(event.target.value)}/></label><div className="wk-choices">{choices.map(q=><button type="button" className="wk-secondary" disabled={values.length>=100} key={q.key} onClick={()=>add(q.key)}>{q.label}</button>)}</div>{!choices.length&&<p>Keine weitere passende Suchangabe gefunden.</p>}<button type="button" className="wk-secondary" disabled={values.length>=100} onClick={()=>add("custom.detail")}>Freien Hinweis ergänzen</button><small>Freier Text bleibt als Hinweis erhalten. Suchmerkmale bitte gezielt auswählen.</small></div>}</section>;
 };
 const addArea=(kind:string,name:string,offerId?:string)=>{const id=crypto.randomUUID();change({...profile,areas:[...profile.areas,{id,kind,name,properties:[]}],offers:profile.offers.map(offer=>offer.id===offerId?{...offer,areaIds:[...offer.areaIds,id]}:offer)});setAdding(false);if(!offerId){setEditor({scope:"AREA",id});focus();}};
 const addOffer=(kind:string,name:string,properties:readonly ExperienceProperty[]=[])=>{const id=crypto.randomUUID();change({...profile,offers:[...profile.offers,{id,kind,name,areaIds:[],properties,prices:[],schedule:[],validFrom:null,validUntil:null}]});setAdding(false);setEditor({scope:"OFFER",id});setOfferTab("details");setExtraOpen(false);setExpandedTopics([]);focus();};
 const edit=(scope:"OFFER"|"AREA",id:string)=>{setEditor({scope,id});setOfferTab("details");setExtraOpen(false);setExpandedTopics([]);setAdding(false);focus();};
 const save=async():Promise<boolean>=>{
  if(saving.current)return false;
  if(!dirty)return !initial.invalid;
  let checked:ExperienceProfile;
  try{if(initial.invalid)throw Error("invalid_existing_profile");checked=parseExperienceProfile({...profile,reviewed:true});}
  catch{setError("Bitte prüfe Namen, Werte, Preisgrenzen und Verknüpfungen. Deine Eingaben bleiben erhalten.");return false;}
  saving.current=true;setBusy(true);setError(null);
  try{await onSave(checked);setProfile(checked);onChange(checked);setBaseline(checked);setDirty(false);onDirtyChange?.(false);setSaved(true);return true;}
  catch(cause){setError(experienceSaveErrorMessage(cause));return false;}
  finally{saving.current=false;setBusy(false);}
 };
 const continueNext=async()=>{if(await save())onContinue?.();};
 const regularOfferSchedule=(()=>{
  const stored=existingAnswers["hours.regular"];
  if(!stored || typeof stored!=="object" || !("knowledgeState" in stored) || stored.knowledgeState!=="KNOWN_VALUE" || !("value" in stored))return [];
  try {const days=parseAttributeValue("hours.regular",stored.value) as readonly WeeklyScheduleDay[];return days.flatMap(day=>day.intervals.map(interval=>({weekday:WEEKDAYS.indexOf(day.day)+1,start:interval.start,end:interval.end})));}catch{return [];}
 })();
 // A main entrance or a global facility does not prove access to an individual
 // room. Keep those source claims as references, never as copy suggestions.
 const suggestions=experienceReuseSuggestions(existingAnswers,new Date().toISOString()).filter(suggestion=>suggestion.sourceKey.startsWith("offering."));
 const targets=profile.offers.map(offer=>({value:`OFFER:${offer.id}`,label:`Angebot: ${offer.name}`}));
 const selectedOffer=workspace==="OFFERS"&&editor?.scope==="OFFER"?profile.offers.find(offer=>offer.id===editor.id):undefined;
 const selectedArea=workspace==="AREAS"&&editor?.scope==="AREA"?profile.areas.find(area=>area.id===editor.id):undefined;
 const selectedProperties=selectedOffer?.properties??selectedArea?.properties??[];
 const selectedQuestions=getExperienceCareQuestions(category,selectedOffer?"OFFER":"AREA",selectedOffer?.kind,selectedArea?.kind,existingAnswers,sharedFacilitiesManaged,selectedProperties);
 const sharedGroups=groupsFor("SPOT",undefined,profile.properties);
 const questionSections=experienceQuestionSections(category,selectedOffer?"OFFER":"AREA",selectedOffer?.kind,selectedArea?.kind,existingAnswers);
 const primaryTopics=questionSections.primary.map(question=>question.label);
 const extraTopics=[...new Set(selectedQuestions.filter(question=>selectedProperties.some(property=>property.key===question.key)&&!primaryTopics.includes(question.label)).map(question=>question.label))];
 if(selectedProperties.some(property=>!selectedQuestions.some(question=>question.key===property.key)))extraTopics.push("Zusätzliche Hinweise");
 const renderTopic=(topic:string)=>selectedOffer?<Properties existingAnswers={existingAnswers} category={category} scope="OFFER" offerKind={selectedOffer.kind} group={topic} values={selectedOffer.properties} onChange={properties=>updateOffer(selectedOffer.id,{properties})}/>:selectedArea?<Properties existingAnswers={existingAnswers} category={category} scope="AREA" areaKind={selectedArea.kind} group={topic} values={selectedArea.properties} onChange={properties=>change({...profile,areas:profile.areas.map(area=>area.id===selectedArea.id?{...area,properties}:area)})}/>:null;
 const topicValues=(topic:string)=>selectedProperties.filter(property=>topic==="Zusätzliche Hinweise"?!selectedQuestions.some(question=>question.key===property.key):selectedQuestions.some(question=>question.key===property.key&&question.label===topic));
 const answerSummary=(property:ExperienceProperty)=>{
  const unit=selectedQuestions.find(question=>question.key===property.key)?.unit;
  const value=property.state==="UNKNOWN"?"Noch offen":property.state==="NOT_APPLICABLE"?"Nicht relevant":`${displayValue(property.value)}${typeof property.value==="number"&&unit?` ${unit}`:""}`;
  return property.key==="custom.detail"&&property.label?`${property.label}: ${value}`:value;
 };
 const setting=selectedOffer?simpleOfferSetting(profile,selectedOffer.id):null;
 const headings={OFFERS:"Was können Gäste hier machen?",AREAS:"Räume & Bereiche",SPOT:"Gemeinsame Angaben"};
 const reusePanel=workspace==="OFFERS"&&suggestions.length>0&&<section className="wk-reuse-details" aria-label="Vorhandene Küchenangaben zuordnen"><h3>Vorhandene Küchenangaben einem Angebot zuordnen</h3>
    <p>Diese Angaben sind bereits allgemein beim Spot gespeichert. Wähle das Angebot, für das sie tatsächlich gelten. Beispiel: Eine vegetarische Auswahl beim Mittagessen bestätigt noch keine vegetarische Auswahl beim Abendessen.</p>
    <p>Mit „Zum Angebot hinzufügen“ ergänzt du den Entwurf. Erst „Änderungen speichern“ speichert die Zuordnung.</p>
    {selectedOffer?<p>Gilt für: <strong>{selectedOffer.name}</strong></p>:targets.length?<label>Für welches Angebot gelten die Angaben?<select aria-label="Für welches Angebot gelten die Angaben?" className="wk-input" value={reuseTarget} onChange={event=>setReuseTarget(event.target.value)}><option value="">Angebot auswählen</option>{targets.map(target=><option key={target.value} value={target.value}>{target.label}</option>)}</select></label>:<p>Lege zuerst ein Angebot an. Danach kannst du passende Angaben zuordnen.</p>}
    {suggestions.map(suggestion=>{
      const id=selectedOffer?.id??reuseTarget.split(":")[1];
      const offer=profile.offers.find(offer=>offer.id===id);
      const allowed=!!offer&&getExperienceAuthoringQuestions(category,"OFFER",offer.kind).some(question=>question.key===suggestion.property.key);
      const included=offer?.properties.some(value=>JSON.stringify(value)===JSON.stringify(suggestion.property));
      return <div className="wk-reuse-row" key={suggestion.id}><span>{EXPERIENCE_QUESTIONS.find(question=>question.key===suggestion.property.key)?.label??"Vorhandene Angabe"}: {displayValue(suggestion.property.value)}</span><button type="button" disabled={!allowed||included} onClick={()=>{try{change(reuseExperienceProperty(profile,suggestion,{scope:"OFFER",id:id??null}));}catch{setError("Diese Angabe passt nicht zum ausgewählten Angebot.");}}}>{included?"Bereits zugeordnet":"Zum Angebot hinzufügen"}</button>{offer&&!allowed&&<small>Diese Angabe passt nicht zu diesem Angebotstyp.</small>}</div>;
    })}
   </section>;
 return <div ref={top} tabIndex={-1} className="wk-guided-authoring" data-workspace={workspace}>
  {initial.invalid&&<p role="alert">Das gespeicherte Angebotsprofil konnte nicht sicher geladen werden. Es wird nicht durch ein leeres Profil ersetzt.</p>}
  <fieldset disabled={disabled||busy||initial.invalid} className="wk-experience-editor"><legend>Angebote und Bereiche pflegen</legend>
   {(dirty||saved)&&<div className="wk-profile-savebar">
    <p className="wk-draft-state" role="status">{dirty?"Ungespeicherte Änderungen":saved?"Angebote und Bereiche gespeichert.":"Gespeicherter Stand"}</p>
    <button type="button" disabled={!dirty} onClick={()=>void save()}>{busy?"Wird gespeichert …":"Änderungen speichern"}</button>
    {dirty&&<small>Speichert alle bearbeiteten Angebote, Räume und gemeinsamen Angaben.</small>}
   </div>}
   {editor&&(selectedOffer||selectedArea)?<section className="wk-experience-card wk-guided-page">
    <button type="button" className="wk-secondary" onClick={()=>{setEditor(null);focus();}}>← Zur Übersicht</button>
    <h3 aria-label={`${selectedOffer?"Angebot":"Bereich"} ${selectedOffer?.name??selectedArea?.name} bearbeiten`}>{selectedOffer?.name??selectedArea?.name}</h3>
    <p className="wk-editor-context">{selectedOffer?"Nur Angaben für dieses Angebot. Gemeinsame Ausstattung und Regeln pflegst du einmal beim Spot.":"Drinnen oder draussen und tatsächliche Unterschiede."}</p>
    {selectedOffer&&<nav className="wk-care-subnav" aria-label="Angebot bearbeiten">{[{id:"details",label:"Merkmale"},{id:"prices",label:`Preise${selectedOffer.prices.length?` (${selectedOffer.prices.length})`:""}`},{id:"times",label:`Zeiten${selectedOffer.schedule.length?` (${selectedOffer.schedule.length})`:""}`}].map(tab=><button type="button" key={tab.id} aria-pressed={offerTab===tab.id} onClick={()=>setOfferTab(tab.id)}>{tab.label}</button>)}</nav>}
    <div hidden={!!selectedOffer&&offerTab!=="details"}>
    {selectedOffer&&<>
     <p className="wk-care-hint">{offerLabel(selectedOffer.kind,OFFER_CATALOG.find(offer=>offer.kind===selectedOffer.kind)?.label??"Eigenes Angebot")}</p>
     <label>Name des Angebots<input aria-label="Name des Angebots" className="wk-input" maxLength={160} value={selectedOffer.name} onChange={e=>updateOffer(selectedOffer.id,{name:e.target.value})}/></label>
     {reusePanel}
     {setting!==null&&<fieldset className="wk-setting-choice"><legend>Drinnen oder draussen?</legend><div className="wk-choices" aria-label="Drinnen oder draussen">{([{value:"INDOOR",label:"Drinnen"},{value:"OUTDOOR",label:"Draussen"},{value:"BOTH",label:"Beides"},{value:"UNKNOWN",label:"Noch offen"}] as const).map(choice=><button type="button" key={choice.value} className={setting===choice.value?"selected":"wk-secondary"} aria-pressed={setting===choice.value} onClick={()=>{try{change(setSimpleOfferSetting(profile,selectedOffer.id,choice.value));}catch{setError("Die Zuordnung konnte nicht geändert werden. Vorhandene Bereiche bleiben erhalten.");}}}>{choice.label}</button>)}</div></fieldset>}
     {setting===null&&<p>Verknüpfte Bereiche: {selectedOffer.areaIds.map(id=>profile.areas.find(area=>area.id===id)?.name??"Zuordnung prüfen").join(", ")}. Bestehende Zuordnungen bleiben erhalten.</p>}
     <details className="wk-area-assignment"><summary>Bestimmten Bereich zuordnen oder bearbeiten</summary>
     <fieldset><legend>In diesen Bereichen verfügbar</legend>{profile.areas.map(a=><label key={a.id}><input type="checkbox" checked={selectedOffer.areaIds.includes(a.id)} onChange={e=>updateOffer(selectedOffer.id,{areaIds:e.target.checked?[...selectedOffer.areaIds,a.id]:selectedOffer.areaIds.filter(id=>id!==a.id)})}/>{a.name}</label>)}{!profile.areas.length&&<p>Noch kein Raum zugeordnet. Lege ihn direkt hier an oder später unter „Räume & Bereiche“.</p>}</fieldset>
     <h4>Bereich direkt anlegen und zuordnen</h4><div className="wk-choices">{[...templates.areas,{kind:"OTHER",label:"Eigener Bereich"}].map(t=><button type="button" className="wk-secondary" key={t.kind} disabled={profile.areas.length>=30} onClick={()=>addArea(t.kind,t.label,selectedOffer.id)}>Bereich anlegen: {t.label}</button>)}</div>
     <AreaSearch label="Anderen Bereich suchen" disabled={profile.areas.length>=30} onSelect={(kind,name)=>addArea(kind,name,selectedOffer.id)}/>
     </details>
     <ExperienceReferences profile={profile} areaIds={selectedOffer.areaIds} existingAnswers={existingAnswers}/>

    </>}
    {selectedArea&&<>
     <label>Name des Bereichs<input aria-label="Name des Bereichs" className="wk-input" maxLength={160} value={selectedArea.name} onChange={e=>change({...profile,areas:profile.areas.map(a=>a.id===selectedArea.id?{...a,name:e.target.value}:a)})}/></label>
     <ExperienceReferences profile={profile} areaIds={[]} existingAnswers={existingAnswers}/>
     <p>Verknüpfte Angebote: {profile.offers.filter(o=>o.areaIds.includes(selectedArea.id)).map(o=>o.name).join(", ")||"Noch keine"}</p>
     <button type="button" className="wk-secondary" disabled={profile.offers.some(o=>o.areaIds.includes(selectedArea.id))} onClick={()=>{change({...profile,areas:profile.areas.filter(a=>a.id!==selectedArea.id)});setEditor(null);}}>Bereich entfernen</button>{profile.offers.some(o=>o.areaIds.includes(selectedArea.id))&&<p>Entferne zuerst die Angebotsverknüpfungen.</p>}
    </>}
    {primaryTopics.map(topic=><div className="wk-open-topic" key={topic}>{renderTopic(topic)}</div>)}
    {extraTopics.map(topic=>{
     const title=topic==="Zusätzliche Hinweise"?"Notizen":topic;
     const values=topicValues(topic);
     const restricted=values.some(value=>value.conditions.weekdays.length||value.conditions.dayparts.length||value.conditions.event||value.conditions.validFrom||value.conditions.validUntil);
     return expandedTopics.includes(topic)?<section className="wk-saved-fact-editor" key={topic}>{renderTopic(topic)}<button type="button" className="wk-secondary" aria-label={`Schliessen: ${title}`} onClick={()=>setExpandedTopics(current=>current.filter(value=>value!==topic))}>Eingabe schliessen</button></section>:<article className="wk-saved-fact" key={topic} aria-label={title}><div><h4>{title}</h4><p>{values.map(answerSummary).join(" · ")}</p>{restricted&&<small>Mit zeitlichen Bedingungen oder Ausnahmen</small>}</div><button type="button" className="wk-secondary" aria-label={`Bearbeiten: ${title}`} onClick={()=>setExpandedTopics(current=>[...current,topic])}>Bearbeiten</button></article>;
    })}
    {selectedOffer?additionalControl("OFFER",selectedOffer.kind,selectedOffer.properties,properties=>updateOffer(selectedOffer.id,{properties})):selectedArea?additionalControl("AREA",selectedArea.kind,selectedArea.properties,properties=>change({...profile,areas:profile.areas.map(area=>area.id===selectedArea.id?{...area,properties}:area)})):null}
    </div>
    {selectedOffer&&<div hidden={offerTab!=="prices"}><Prices category={category} offerKind={selectedOffer.kind} values={selectedOffer.prices} onChange={prices=>updateOffer(selectedOffer.id,{prices})}/></div>}
    {selectedOffer&&<section hidden={offerTab!=="times"} className="wk-stack"><h4>Wann ist dieses Angebot erhältlich?</h4><p>Die Öffnungszeiten gelten für den gesamten Spot. Hier trägst du ein, wann genau diese Leistung erhältlich ist: Ein Restaurant kann zum Beispiel von 11 bis 23 Uhr geöffnet sein, Mittagessen aber nur von 11 bis 14 Uhr anbieten.</p><p>Trage bestätigte Angebotszeiten ein oder übernimm die Öffnungszeiten, wenn diese Leistung tatsächlich während der gesamten Öffnungszeit erhältlich ist. Ohne Eintrag bleiben die Angebotszeiten unbekannt.</p>{regularOfferSchedule.length>0&&<button type="button" className="wk-secondary" disabled={selectedOffer.schedule.length>0} onClick={()=>updateOffer(selectedOffer.id,{schedule:regularOfferSchedule})}>Öffnungszeiten für dieses Angebot übernehmen</button>}{selectedOffer.schedule.length>0&&regularOfferSchedule.length>0&&<p>Bereits eingetragene Angebotszeiten bleiben erhalten. Bearbeite sie direkt in der Liste.</p>}{selectedOffer.schedule.map((s,i)=><div className="wk-grid" key={i}><label>Wochentag<select className="wk-input" value={s.weekday} onChange={e=>updateOffer(selectedOffer.id,{schedule:selectedOffer.schedule.map((v,j)=>i===j?{...v,weekday:Number(e.target.value)}:v)})}>{weekdays.map((d,j)=><option key={d} value={j+1}>{d}</option>)}</select></label><label>Beginn<input aria-label={`Angebotszeit ${i+1} Beginn`} className="wk-input" type="time" value={s.start} onChange={e=>updateOffer(selectedOffer.id,{schedule:selectedOffer.schedule.map((v,j)=>i===j?{...v,start:e.target.value}:v)})}/></label><label>Ende<input aria-label={`Angebotszeit ${i+1} Ende`} className="wk-input" type="time" value={s.end} onChange={e=>updateOffer(selectedOffer.id,{schedule:selectedOffer.schedule.map((v,j)=>i===j?{...v,end:e.target.value}:v)})}/></label><button type="button" className="wk-secondary" onClick={()=>updateOffer(selectedOffer.id,{schedule:selectedOffer.schedule.filter((_,j)=>j!==i)})}>Zeit entfernen</button></div>)}<button type="button" disabled={selectedOffer.schedule.length>=56} onClick={()=>updateOffer(selectedOffer.id,{schedule:[...selectedOffer.schedule,{weekday:1,start:"",end:""}]})}>+ Angebotszeit</button><label>Nur bei befristeten Angeboten: erster Tag<input className="wk-input" type="date" value={selectedOffer.validFrom??""} onChange={e=>updateOffer(selectedOffer.id,{validFrom:e.target.value||null})}/></label><label>Nur bei befristeten Angeboten: letzter Tag<input className="wk-input" type="date" value={selectedOffer.validUntil??""} onChange={e=>updateOffer(selectedOffer.id,{validUntil:e.target.value||null})}/></label></section>}

    <footer className="wk-guided-footer">{selectedOffer&&<button type="button" className="wk-secondary" onClick={()=>{change({...profile,offers:profile.offers.filter(o=>o.id!==selectedOffer.id)});setEditor(null);}}>Angebot entfernen</button>}<button type="button" className="wk-secondary" onClick={()=>{setEditor(null);focus();}}>Zur Übersicht</button></footer>
   </section>:<>
    <h3 className="wk-workspace-heading">{headings[workspace]}</h3>
    {workspace==="OFFERS"&&<p className="wk-spot-type-context">Spottyp: <strong>{(()=>{const raw=existingAnswers["classification.place_types"];return raw&&typeof raw==="object"&&"knowledgeState" in raw&&raw.knowledgeState==="KNOWN_VALUE"&&"value" in raw&&Array.isArray(raw.value)?raw.value.map(kind=>SPOT_TYPE_CATALOG.find(type=>type.kind===kind)?.label??String(kind)).join(", "):"Noch nicht festgelegt";})()}</strong></p>}
    <p className="wk-care-hint">{workspace==="OFFERS"?"Wähle, was Gäste hier tatsächlich machen können.":workspace==="AREAS"?"Nur Bereiche mit wichtigen Unterschieden erfassen. Für die einfache Lage genügt drinnen oder draussen beim Angebot.":"Diese Angaben gelten für den gesamten Spot."}</p>
    {workspace==="OFFERS"&&<>
     {!profile.offers.length&&<div className="wk-authoring-empty"><strong>Noch kein Angebot erfasst</strong><p>Beginne mit einer tatsächlich vorhandenen Leistung. Weitere kannst du jederzeit ergänzen.</p></div>}
     {profile.offers.map(offer=><article className="wk-experience-card wk-overview-card" key={offer.id}><strong>{offer.name}</strong><p>{offer.properties.length || offer.prices.length || offer.schedule.length ? "Details ergänzt · bei Bedarf weiter bearbeiten" : "Leistung erfasst · Preise, Zeiten und Bedingungen noch offen"}</p><small>{simpleOfferSetting(profile,offer.id)==="INDOOR"?"Drinnen":simpleOfferSetting(profile,offer.id)==="OUTDOOR"?"Draussen":simpleOfferSetting(profile,offer.id)==="BOTH"?"Drinnen & draussen":"Lage offen oder genauer zugeordnet"} · {offer.prices.length} Preise</small><button type="button" aria-label={`Angebot ${offer.name} bearbeiten`} onClick={()=>edit("OFFER",offer.id)}>{offer.name} bearbeiten</button></article>)}
     {!adding&&<button type="button" className="wk-add-offer" disabled={profile.offers.length>=30} onClick={()=>setAdding(true)}>Weiteres Angebot hinzufügen</button>}
     {adding&&<section className="wk-add-panel" aria-label="Angebot hinzufügen"><h4>Welche Leistung möchtest du hinzufügen?</h4><div className="wk-choices">{[...offerChoices.map(t=>({...t,label:offerLabel(t.kind,t.label)})),{kind:"OTHER",label:"Eigenes Angebot"}].map(template=><button type="button" className="wk-secondary" key={template.kind} disabled={profile.offers.length>=30} onClick={()=>addOffer(template.kind,template.label)}>+ {template.label}</button>)}</div>
      {offerChoices.some(offer=>["LUNCH","DINNER","FULL_MEAL"].includes(offer.kind))&&<p>Mittagessen und Abendessen sind konkrete Mahlzeiten. „Essen (ohne Trennung nach Mahlzeit)“ ist die Alternative dazu. Lege dieselbe Leistung nicht zusätzlich unter einem allgemeinen Begriff an.</p>}<p>„Eigenes Angebot“ ist für eine im Katalog fehlende Leistung. Der Name allein erzeugt keine automatisch erkannten Eigenschaften.</p>
      <button type="button" className="wk-secondary" onClick={()=>setAdding(false)}>Abbrechen</button>
     </section>}
    </>}
    {workspace==="OFFERS"&&suggestions.length>0&&<details className="wk-reuse-optional"><summary>Vorhandene Küchenangaben zuordnen</summary>{reusePanel}</details>}
    {workspace==="AREAS"&&<>
     {!profile.areas.length&&<div className="wk-authoring-empty"><strong>Noch kein Raum oder Bereich erfasst</strong><p>Zum Beispiel Terrasse, Innenraum oder Gästezimmer. Lege nur tatsächlich vorhandene Bereiche an.</p></div>}
     {profile.areas.map(area=><article className="wk-experience-card wk-overview-card" key={area.id}><strong>{area.name}</strong><p>Lage des Bereichs · besondere Eigenschaften optional</p><small>{profile.offers.filter(offer=>offer.areaIds.includes(area.id)).length} verknüpfte Angebote</small><button type="button" aria-label={`Bereich ${area.name} bearbeiten`} onClick={()=>edit("AREA",area.id)}>{area.name} bearbeiten</button></article>)}
     {!adding&&<button type="button" disabled={profile.areas.length>=30} onClick={()=>setAdding(true)}>Raum oder Bereich hinzufügen</button>}
     {adding&&<section className="wk-add-panel" aria-label="Bereich hinzufügen"><h4>Welchen Raum oder Bereich möchtest du hinzufügen?</h4><div className="wk-choices">{[...templates.areas,{kind:"OTHER",label:"Eigener Bereich"}].map(template=><button type="button" className="wk-secondary" key={template.kind} disabled={profile.areas.length>=30} onClick={()=>addArea(template.kind,template.label)}>+ {template.label}</button>)}</div>
      <AreaSearch label="Weiteren Bereich suchen" disabled={profile.areas.length>=30} onSelect={(kind,name)=>addArea(kind,name)}/><button type="button" className="wk-secondary" onClick={()=>setAdding(false)}>Abbrechen</button>
     </section>}
    </>}
    {workspace==="SPOT"&&<><ExperienceReferences profile={profile} areaIds={[]} existingAnswers={existingAnswers}/>
     {profile.properties.length>0?sharedGroups.filter(name=>name==="Zusätzliche Hinweise"||profile.properties.some(p=>getExperienceCareQuestions(category,"SPOT",undefined,undefined,existingAnswers,sharedFacilitiesManaged,[p]).some(q=>q.key===p.key&&q.label===name))).map(name=><Properties key={name} existingAnswers={existingAnswers} category={category} scope="SPOT" sharedFacilitiesManaged={sharedFacilitiesManaged} group={name} values={profile.properties} onChange={properties=>change({...profile,properties})}/>):<p>Die gemeinsamen Angaben sind bereits im Spotprofil erfasst.</p>}
     {additionalControl("SPOT",undefined,profile.properties,properties=>change({...profile,properties}))}
    </>}

    {onContinue&&<button type="button" className="wk-secondary" onClick={()=>void continueNext()}>{dirty?"Speichern & weiter":"Zum nächsten Bereich"}</button>}
   </>}
   {dirty&&<button type="button" className="wk-secondary" onClick={()=>{setProfile(baseline);onChange(baseline);setDirty(false);onDirtyChange?.(false);setEditor(null);setSaved(false);setError(null);}}>Ungespeicherten Entwurf verwerfen</button>}
   {error&&<p role="alert">{error}</p>}{saved&&<p role="status">Angebote und Bereiche gespeichert.</p>}
  </fieldset>
 </div>;
}
