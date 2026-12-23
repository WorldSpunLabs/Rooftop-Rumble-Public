// Only versioned game data. Never intercept the HTML, runtime, editor or neighbouring apps.
const scope=self.registration.scope;
const storage=caches.open('rumble-art-v1:'+scope).catch(()=>null);
const pending=new Map();
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));

async function fullFile(request,key,digest){
 const cache=await storage;
 const hit=await cache?.match(key).catch(()=>null);
 if(hit)return hit;
 const integrity='sha256-'+btoa(String.fromCharCode(...digest.match(/../g).map(h=>parseInt(h,16))));
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),90000);
 try{
  // Use CORS for integrity on same-origin image and video requests too.
  const response=await fetch(key,{integrity,signal:controller.signal,priority:request.headers.has('X-Rumble-Warm')?'low':'high'});
  if(response.ok&&cache){
   try{
    await cache.put(key,response.clone());
    const older=await cache.keys(key,{ignoreSearch:true});
    await Promise.all(older.filter(r=>r.url!==key).map(r=>cache.delete(r)));
   }catch{/* Disk quota or private mode: the live response is still usable. */}
  }
  return response;
 }finally{clearTimeout(timeout);}
}

async function serve(request,key,digest){
 const range=request.headers.get('range');
 if(range&&!pending.has(key)){
  const cache=await storage;
  const hit=await cache?.match(key).catch(()=>null);
  if(!hit)return fetch(request); // allow a cold intro to stream immediately
  return partial(hit,range,request);
 }
 if(!pending.has(key)){
  pending.set(key,fullFile(request,key,digest).finally(()=>pending.delete(key)));
 }
 const response=(await pending.get(key)).clone();
 return range?partial(response,range,request):response;
}
async function partial(response,range,request){
 const match=/^bytes=(\d+)-(\d*)$/i.exec(range);
 if(!match||!response.ok)return fetch(request);
 const blob=await response.blob();
 const start=Number(match[1]),end=Math.min(blob.size-1,match[2]?Number(match[2]):blob.size-1);
 if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+blob.size}});
 return new Response(blob.slice(start,end+1),{status:206,headers:{
  'Content-Range':'bytes '+start+'-'+end+'/'+blob.size,
  'Content-Length':String(end-start+1),'Content-Type':blob.type,'Accept-Ranges':'bytes'
 }});
}
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET'||!req.url.startsWith(scope)||req.mode==='navigate')return;
 const url=new URL(req.url),digest=url.searchParams.get('rrv');
 if(!/^[a-f0-9]{64}$/.test(digest)||!/^((art|arenas|audio|models|ui|fonts)\/|favicon\.svg$)/.test(req.url.slice(scope.length).split('?')[0]))return;
 url.search='?rrv='+digest;
 event.respondWith(serve(req,url.href,digest));
});

