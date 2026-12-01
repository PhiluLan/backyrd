import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateNuknukTime as calculate } from '../dist/nuknuk-temporal.js';
const ref = now => ({now, timezone:'Europe/Zurich'});
test('elapsed minutes cross midnight and calendar year using local dates',()=>{
 assert.deepEqual(calculate({kind:'MINUTES_FROM_NOW',minutes:90},ref('2026-12-31T22:45:00Z')),{date:'2027-01-01',time:'01:15',timezone:'Europe/Zurich'});
 assert.equal(calculate({kind:'MINUTES_FROM_NOW',minutes:120},ref('2066-01-08T16:41:00Z')).time,'19:41');
});
test('elapsed arithmetic follows DST, rather than adding local wall-clock hours',()=>{
 assert.equal(calculate({kind:'MINUTES_FROM_NOW',minutes:90},ref('2026-03-29T00:30:00Z')).time,'04:00');
 assert.equal(calculate({kind:'MINUTES_FROM_NOW',minutes:30},ref('2026-10-25T00:30:00Z')).time,'02:00');
 assert.equal(calculate({kind:'MINUTES_FROM_NOW',minutes:90},ref('2026-10-25T00:30:00Z')).time,'03:00');
});

test('calendar days, strictly next weekday and leap-year month use Zurich reference',()=>{
 assert.equal(calculate({kind:'DAYS_FROM_TODAY',days:2},ref('2028-02-28T23:30:00Z')).date,'2028-03-02');
 assert.equal(calculate({kind:'NEXT_WEEKDAY',isoWeekday:7},ref('2026-11-29T12:00:00Z')).date,'2026-12-06');
 assert.deepEqual(calculate({kind:'MONTH_OF_YEAR',month:2,yearOffset:1},ref('2027-12-31T22:00:00Z')),{date:'2028-02-01',endDate:'2028-02-29',timezone:'Europe/Zurich'});
 assert.throws(()=>calculate({kind:'NOW'},ref('2027-02-30T12:00:00Z')),/reference_invalid/);
});
