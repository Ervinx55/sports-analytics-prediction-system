// No shared viewer or database credentials. Keep the dashboard locked until
// an operator supplies a dedicated random secret in the deployment environment.
export async function authorized(header,secret){
 if(!secret||secret.length<24||!header?.startsWith('Basic '))return false;
 let input;
 try{input=atob(header.slice(6));}catch{return false;}
 const digest=async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
 const [given,expected]=await Promise.all([digest(input),digest('admin:'+secret)]);
 let mismatch=0;
 for(let i=0;i<expected.length;i++)mismatch|=given[i]^expected[i];
 return mismatch===0;
}
