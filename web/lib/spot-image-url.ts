import {protectedMediaDisplayUrl} from "../../packages/shared/src/protected-media";
/** The selected cover can be a public URL or a key in the existing image bucket. */
export function spotImageUrl(value:string|null|undefined,base=process.env.NEXT_PUBLIC_SUPABASE_URL):string|null {
 if(!base)return null;
 return protectedMediaDisplayUrl(value,base,"spot-photos");
}
