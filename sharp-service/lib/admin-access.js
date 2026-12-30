// Preview deployments never fall back to the production admin password.
// The preview secret is configured only on the weighted BUY development branch.
export function adminSecret(env=process.env){
 return env.VERCEL_ENV==='preview'?env.EDGE_PREVIEW_ADMIN_PASSWORD:env.EDGE_ADMIN_PASSWORD;
}

// No shared viewer or database credentials. Keep the dashboard locked until
// an operator supplies a dedicated random secret in the deployment environment.
export async function authorized(header,secret,cookies){
 if(secret?.length>=24&&cookies&&await validSession(cookies,secret))return true;
 if(!secret||secret.length<24||!header?.startsWith('Basic '))return false;
 let input;
 try{input=atob(header.slice(6));}catch{return false;}
 const digest=async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
 const [given,expected]=await Promise.all([digest(input),digest('admin:'+secret)]);
 let mismatch=0;
 for(let i=0;i<expected.length;i++)mismatch|=given[i]^expected[i];
 return mismatch===0;
}

const cookieName='__Host-edge-admin';
const lifetime=7200;
const bytes=value=>new TextEncoder().encode(value);
async function key(secret){
 return crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
const payload=value=>bytes('edge-admin-v1|'+value);
async function validSession(cookies,secret){
 const token=cookies.split(/;\s*/).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 if(!token||!/^\d{13}\.[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(token))return false;
 const [expires,nonce,sig]=token.split('.');
 if(Number(expires)<=Date.now())return false;
 return crypto.subtle.verify('HMAC',await key(secret),Uint8Array.from(sig.match(/../g),x=>parseInt(x,16)),payload(expires+'.'+nonce));
}
export async function sessionCookie(secret){
 const attrs='; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=';
 if(!secret)return cookieName+'='+attrs+'0';
 if(secret.length<24)throw Error('Invalid admin configuration');
 const value=(Date.now()+lifetime*1000)+'.'+crypto.randomUUID();
 const mac=await crypto.subtle.sign('HMAC',await key(secret),payload(value));
 const sig=Array.from(new Uint8Array(mac),b=>b.toString(16).padStart(2,'0')).join('');
 return cookieName+'='+value+'.'+sig+attrs+lifetime;
}
