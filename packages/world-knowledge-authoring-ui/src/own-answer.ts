import { emptyExperienceConditions, type ExperienceProperty, type ExperienceQuestion } from '@backyrd/world-knowledge-core/browser';

/** Keep the original answer at its typed scope. No inferred facts or aliases. */
export function addOwnExperienceAnswer(values:readonly ExperienceProperty[],question:ExperienceQuestion,text:string,multiple:boolean):readonly ExperienceProperty[]{
 const answer=text.trim();
 if(question.control!=='TEXT'||['stay.check_in','stay.check_out'].includes(question.key))throw new Error('own_answer_requires_text_question');
 if(!answer||answer.length>1000)throw new Error('own_answer_invalid');
 const direct=(p:ExperienceProperty)=>p.key===question.key&&!p.conditions.weekdays.length&&!p.conditions.dayparts.length&&!p.conditions.event&&!p.conditions.validFrom&&!p.conditions.validUntil;
 if(multiple&&values.some(p=>direct(p)&&p.state==='KNOWN'&&p.value===answer))return values;
 const next=values.filter(p=>!direct(p)||(multiple&&p.state==='KNOWN'));
 if(next.length>=100)throw new Error('experience_property_limit');
 return [...next,{key:question.key,label:null,state:'KNOWN',value:answer,conditions:emptyExperienceConditions()}];
}
