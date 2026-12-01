import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const palette=JSON.parse(readFileSync(new URL('../theme/appearance-colors.json',import.meta.url),'utf8'));
const luminance=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[0.2126,0.7152,0.0722][i],0);
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
for(const [mode,colors] of Object.entries(palette)){
 for(const foreground of ['textPrimary','textSecondary','textMuted','pink','danger','warning','openGreen']){
  for(const background of ['background','surface','surfaceElevated']){
   assert.ok(contrast(colors[foreground],colors[background])>=4.5,`${mode}: ${foreground} on ${background} must meet WCAG AA for normal text`);
  }
 }
 assert.ok(contrast(colors.onAccent,colors.pink)>=4.5,`${mode}: accent button labels must remain readable`);
}
console.log('Light/Dark semantic text and action contrast: WCAG AA passed.');
