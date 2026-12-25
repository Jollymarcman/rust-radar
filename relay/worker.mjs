// Cloudflare Worker. RADAR is the KV namespace binding.
const pin = "7af29697c351c2f4cc280272c33d9d266f75c7b80516c43e32ff2ffb2531ddcd";
const reply = (data,status=200) => Response.json(data,{status,headers:{
 "Access-Control-Allow-Origin":"*", "Cache-Control":"no-store",
 "X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex"
}});
function point(p){
 if(!p || !Number.isFinite(p.x)||!Number.isFinite(p.z)||typeof p.name!=="string") throw Error();
 return {x:p.x,z:p.z,name:p.name.slice(0,80),grid:String(p.grid||"").slice(0,12)};
}
export default {
 async fetch(req,env){
  const path=new URL(req.url).pathname;
  const kv=env.RADAR;
  if(!kv)return reply({error:"Missing KV binding"},503);
  try {
   if(req.method==="GET" && path==="/state"){
    const data=await kv.get("current","json");
    const now=Date.now();
    if(!data || now-data.at>=420000)return reply({waiting:true,now});
    return reply({...data,now});
   }
   if(req.method==="GET" && path==="/map"){
    const data=await kv.get("terrain","json");
    return data?reply(data):reply({waiting:true},404);
   }
   if(req.method!=="POST"||path!=="/update")return reply({error:"Use /state or /map"},404);
   const key=(req.headers.get("Authorization")||"").match(/^Bearer ([0-9A-F]{64})$/);
   if(!key)return reply({error:"Unauthorized"},401);
   const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key[1]));
   if([...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("")!==pin)return reply({error:"Unauthorized"},401);
   if(Number(req.headers.get("content-length"))>500000)return reply({},413);
   let state, map;
   try {
    const {revision,size,cells,players,terrain,landmarks}=await req.json();
    if(!/^[a-f0-9]{32}$/.test(revision)||!Number.isInteger(size)||size<100||size>20000||
      !Number.isInteger(cells)||cells<1||cells>150||!Array.isArray(players)||players.length>1500)throw Error();
    state={at:Date.now(),revision,size,cells,players:players.map(point)};
    if(terrain!=null){
     if(typeof terrain!=="string"||(terrain && atob(terrain).length!==131072)||!Array.isArray(landmarks)||landmarks.length>256)throw Error();
     map={revision,terrain,landmarks:landmarks.map(point)};
    }
   }catch{return reply({error:"Invalid snapshot"},400)}
   if(map)await kv.put("terrain",JSON.stringify(map));
   else if((await kv.get("terrain","json"))?.revision!==state.revision)return reply({error:"Resend terrain"},409);
   await kv.put("current",JSON.stringify(state),{expirationTtl:420});
   return reply({ok:true});
  } catch {return reply({error:"Storage unavailable"},503)}
 }
};