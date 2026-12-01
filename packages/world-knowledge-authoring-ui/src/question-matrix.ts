import { EXPERIENCE_QUESTIONS, hasOfferModule, type ExperienceCategory, type ExperienceProperty, type ExperienceQuestion } from '@backyrd/world-knowledge-core/browser';
import { getExperienceCareQuestions } from './experience-authoring';

export type OfferQuestionSection = {title:string; questions:readonly ExperienceQuestion[]};
const foodKeys=['food.cuisine','food.dish','food.diet','food.option','food.meal_extent','food.drink','offer.service','condition.children','participation.consumption_obligation'];
export const hasFoodAnswers=(properties:readonly ExperienceProperty[])=>properties.some(property=>foodKeys.includes(property.key));

/** UI composition only. A section, offer name or unanswered input proves no fact. */
export function getOfferQuestionSections(category:ExperienceCategory,kind:string,properties:readonly ExperienceProperty[],includeFood=false):readonly OfferQuestionSection[]{
 const available=getExperienceCareQuestions(category,'OFFER',kind,undefined,{},false,properties);
 const hasModule=(name:string)=>hasOfferModule(kind,name);
 const drink=['CAFE','DRINKS','APERITIF'].includes(kind);
 const meal=hasModule('food')&&!drink&&kind!=='PRIVATE_CELEBRATION';
 const catering=kind==='PRIVATE_CELEBRATION'&&(includeFood||hasFoodAnswers(properties));
 const sections:readonly [string,readonly string[]][]=[
  ['Das Erlebnis',[...(['OTHER','PRIVATE_CELEBRATION','WORKSHOP','MOVEMENT_PLAY'].includes(kind)?['experience.activity']:[]),...((hasModule('visit')||hasModule('instructed'))?['experience.theme']:[])]],
  ['Für wen & Teilnahme',['participation.audience','participation.booking',...(!meal&&!drink?['participation.age_suitability','participation.minimum_age','participation.entry_mode']:[]),...((hasModule('instructed')||hasModule('sport')||hasModule('play'))?['participation.group_access','participation.prerequisite','participation.subscription']:[]),...(hasModule('instructed')?['participation.format','participation.language']:[])]],
  ['Essen & Getränke',meal||catering?foodKeys:drink?['food.drink','offer.service','participation.consumption_obligation',...(kind==='CAFE'?['food.option']:[]),...(kind==='APERITIF'?['food.diet','food.dish','food.meal_extent']:[])]:[]],
  ['Sport & Ausrüstung',hasModule('sport')||hasModule('movement')||hasModule('play')?['sport.level','sport.equipment','sport.rental','sport.registration','sport.induction']:[]],
  ['Übernachten',hasModule('stay')?['stay.room_type','stay.maximum_occupancy','stay.minimum_nights','stay.check_in','stay.check_out','stay.minimum_booking_age','stay.meal_inclusion']:[]],
  ['Dauer & Gruppengrösse',['time.duration','offer.capacity']],
  ['Unterwegs',hasModule('route')?['route.length','condition.terrain']:[]],
 ];
 const used=new Set<string>();const result:OfferQuestionSection[]=[];
 for(const [title,keys] of sections){const questions=keys.flatMap(key=>available.filter(q=>q.key===key&&!used.has(key)));questions.forEach(q=>used.add(q.key));if(questions.length)result.push({title,questions});}
 // Preserve every stored structured answer at its original scope, including
 // exceptions and answers from an earlier category. No destructive migration.
 const remaining=available.filter(q=>!used.has(q.key) && (!(foodKeys.includes(q.key)&&((kind==='PRIVATE_CELEBRATION'&&!catering)||kind==='DRINKS')) || properties.some(p=>p.key===q.key))); 
 for(const group of new Set(remaining.map(q=>q.group)))result.push({title:group,questions:remaining.filter(q=>q.group===group)});
 return result;
}

/** Complete inventory, including storage boundaries and the search distinction. */
export const SPOT_QUESTION_MATRIX=EXPERIENCE_QUESTIONS.map(question=>({
 key:question.key,label:question.label,storageScopes:question.scopes,
 meaning:question.key.startsWith('food.')?'Konkretes Essens- oder Getränkeangebot':question.key.startsWith('stay.')?'Eignung der Übernachtung':question.key.startsWith('sport.')?'Sportart, Erfahrung oder Voraussetzung':question.key.startsWith('amenity.')||question.key==='participation.accessibility'?'Ausstattung oder tatsächlicher Zugang':question.key.startsWith('location.')?'Lage des tatsächlich genutzten Bereichs':question.key.startsWith('atmosphere.')?'Umgebung des Besuchs':question.key.startsWith('participation.')?'Teilnahme, Zielgruppe oder Zutrittsregel':question.key.startsWith('experience.')?'Gesuchte Tätigkeit oder Thema':question.key==='offer.temperature'?'Temperatur des tatsächlich genutzten Bereichs':'Konkrete Bedingung des Angebots oder Bereichs',
}));
