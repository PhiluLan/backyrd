import test from 'node:test';
import assert from 'node:assert/strict';
import {WORLD_VALUE_LABELS,CUISINES,FOOD_SPECIALITIES,ATMOSPHERE_VALUES,OFFERING_GROUPS,WORLD_OFFER_CONCEPTS,librarianConcept,sameLibrarianText} from '../dist/index.js';
import {experienceActivitySupports,experienceBookingMode,EXPERIENCE_LANGUAGE_DATA} from '../dist/experience-language.js';
test('all typed cuisine, dish and atmosphere values have a shared authoring label',()=>{for(const token of [...CUISINES,...FOOD_SPECIALITIES,...ATMOSPHERE_VALUES])assert.equal(typeof WORLD_VALUE_LABELS[token],'string',token);});
test('common concepts retain their meaning and unknown prose stays unknown',()=>{assert.equal(librarianConcept('etwas trinken gehen'),'drinks');assert.ok(sameLibrarianText('RELAXED','entspannt'));assert.equal(sameLibrarianText('ruhig','entspannt'),false);assert.equal(librarianConcept('ganz neue Sache mit Freunden'),null);});
test('conversation wording is equivalent without inventing evidence from quiet or cozy',()=>{
 for(const text of ['conversation','Unterhaltung gut möglich','sich gut unterhalten können','gut unterhalten können'])assert.ok(sameLibrarianText(text,'Unterhaltung gut möglich'),text);
 for(const text of ['ruhig','gemütlich','Keine Unterhaltung möglich','Unterhaltung nur nach Absprache'])assert.equal(sameLibrarianText(text,'conversation'),false,text);
});
test('typed drink groups do not imply meals or bars',()=>{for(const token of ['BEER','WINE','COFFEE']){assert.ok(OFFERING_GROUPS.includes(token));assert.ok(WORLD_OFFER_CONCEPTS[token].includes('drinks'));assert.equal(WORLD_OFFER_CONCEPTS[token].includes('meal'),false);assert.equal(WORLD_OFFER_CONCEPTS[token].includes('bar'),false);}});

test('typed tokens and their readable labels are the same values, not neighbouring meanings',()=>{assert.ok(sameLibrarianText('ITALIAN','Italienisch'));assert.ok(sameLibrarianText('SEAFOOD','Meeresfrüchte'));assert.ok(sameLibrarianText('WINE','Wein'));assert.equal(sameLibrarianText('WINE','Bier'),false);assert.equal(sameLibrarianText('COFFEE','Wein'),false);});

test('Club dancing remains distinct from music events and private celebrations',()=>{assert.equal(librarianConcept('Tanzen'),'dancing');assert.ok(sameLibrarianText('Clubabend / Tanzen','tanzen gehen'));assert.equal(sameLibrarianText('Tanzen','Musikveranstaltung'),false);assert.equal(sameLibrarianText('Clubabend','private Feier'),false);});

test('reviewed everyday, Swiss and model vocabulary shares the authored meaning',()=>{
 const examples=[
  ['children_birthday_party','Kindergeburtstag feiern'],['kids_party','Kinderparty feiern'],
  ['Zmittag','Mittagessen'],['Zmorge','Frühstück'],['Znacht','Abendessen'],['Käffele','Kaffee'],
  ['pottery_class','Töpferkurs'],['go bowling','Bowling'],['ice_skating','Eislaufen'],
  ['family_activity','Kinderangebote'],['stroller_accessible','mit Kinderwagen zugänglich'],
  ['changing_facility','Wickeltisch'],['step_free_access','stufenlos'],['cold water','Kühles Wasser'],
  ['soup','Suppen'],['Teigwaren','Pasta'],['non-alcoholic drinks','alkoholfreie Getränke'],
  ['gmuetlich','gemütlich'],['inside','drinnen'],['flea market','Flohmarkt'],
 ];
 for(const [handoff,authored] of examples)assert.ok(sameLibrarianText(handoff,authored),`${handoff} → ${authored}`);
 assert.equal(librarianConcept('world-value:SOUPS'),librarianConcept('soup'));
 assert.equal(experienceBookingMode('Empfohlen'),'RECOMMENDED');
 assert.equal(experienceBookingMode('no booking required'),'NOT_REQUIRED');
 assert.equal(experienceBookingMode('advance booking required'),'REQUIRED');
 assert.ok(Object.isFrozen(EXPERIENCE_LANGUAGE_DATA.aliases));
});

test('neighbouring meanings, compound duties and negated claims are not synonym guesses',()=>{
 for(const [a,b] of [
  ['children_party','children_birthday'],['birthday_party','party'],['Kinderangebote','Kindergeburtstag'],
  ['ground floor access','step free'],['stroller accessible','step free'],['warm water','Beheizt'],
  ['individual registration','no membership required'],['vegan','vegetarisch'],
  ['rain protected','indoors'],['quiet','no music'],['beer','drinks'],
 ])assert.equal(sameLibrarianText(a,b),false,`${a} ≠ ${b}`);
 for(const value of ['kein Kindergeburtstag','keine glutenfreien Optionen','nur eventuell Kinderparty',
  'coffee without milk','warm food preferably soup','Kino oder Museum','unknown_new_activity',
  'Restaurant mit Wickeltisch und ebenerdigem Eingang'])assert.equal(librarianConcept(value),null,value);
});

test('specific activities support broader requests without reverse or transitive invention',()=>{
 assert.equal(experienceActivitySupports('children_birthday','children_party'),true);
 assert.equal(experienceActivitySupports('children_party','party'),true);
 for(const [offered,requested] of [['party','children_party'],['children_party','children_birthday'],
  ['birthday_party','children_birthday'],['children_activity','children_party'],['course','cooking_course']])
  assert.equal(experienceActivitySupports(offered,requested),false);
 assert.equal(experienceActivitySupports('cooking_course','course'),true);
});
