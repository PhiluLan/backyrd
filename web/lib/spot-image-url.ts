/** The selected cover can be a public URL or a key in the existing image bucket. */
export function spotImageUrl(value:string|null|undefined,base=process.env.NEXT_PUBLIC_SUPABASE_URL):string|null {
 const key=value?.trim();if(!key)return null;
 if(/^https?:\/\//i.test(key)){try{const url=new URL(key);return url.username||url.password?null:url.href;}catch{return null;}}
 if(!base||key.startsWith('/')||key.includes('\\')||/[\u0000-\u001f]/.test(key)||key.split('/').some(part=>!part||part==='.'||part==='..'))return null;
 try{const root=new URL(base);if(!['https:','http:'].includes(root.protocol))return null;
 return `${root.origin}/storage/v1/object/public/spot-photos/${key.split('/').map(encodeURIComponent).join('/')}`;
 }catch{return null;}
}
