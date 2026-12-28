// Workers Builds uses push.js. The optional CLI installer imports the live module.
import push from "./push.js";
export {RadioRoom} from "./room.js";

const origin="https://greenbl.github.io";
const bytes=new TextEncoder();
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
async function authorize(request,env){
  const [protocol,ticket,extra]=request.headers.get("Sec-WebSocket-Protocol")?.split(/, */)||[];
  if(protocol!=="radio-v1"||extra!==undefined||!ticket||ticket.length>600||
     !/^[\w-]+\.[\w-]{43}$/.test(ticket)||!/^[a-f0-9]{64}$/i.test(env.PUSH_TOKEN))return;
  const [body,sig]=ticket.split(".");
  const key=await crypto.subtle.importKey("raw",bytes.encode(env.PUSH_TOKEN),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  if(!await crypto.subtle.verify("HMAC",key,decode(sig),bytes.encode("radio-v1."+body)))return;
  const {name,exp}=JSON.parse(new TextDecoder().decode(decode(body)));
  if(typeof name==="string"&&name.length<=40&&name&&Number.isSafeInteger(exp)&&exp>Date.now()&&exp<=Date.now()+90000)return name;
}
export default {
  async fetch(request,env,ctx){
    const path=new URL(request.url).pathname;
    if(path==="/radio/ready"&&request.method==="GET"){
      return Response.json({radio:env.RADIO&&/^[a-f0-9]{64}$/i.test(env.PUSH_TOKEN)?1:0,background:1,multiDevice:3,supervisorRx:1,channels:4},{headers:{"Cache-Control":"no-store"}});
    }
    if(path!=="/radio")return push.fetch(request,env,ctx);
    if(request.headers.get("Origin")!==origin||request.method!=="GET"||
       request.headers.get("Upgrade")?.toLowerCase()!=="websocket")return new Response(null,{status:403});
    const name=await authorize(request,env).catch(()=>null);
    if(!name)return new Response(null,{status:401});
    const room=env.RADIO.get(env.RADIO.idFromName("scu-marineo"));
    return room.fetch("https://room/radio",{headers:{Upgrade:"websocket","X-Member":encodeURIComponent(name)}});
  }
};
