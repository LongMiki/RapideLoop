const view={id:'03',floor:0,mode:'平面',yaw:.55,pitch:.65,zoom:1,isolate:false};
const canvas=document.querySelector('#scene'),pick=document.createElement('canvas');
let points={},faceList=[],drag=null;
function selectDevice(id,locate=false){
 if(!devices.some(d=>d.id===id))return;
 view.id=id;if(locate){view.floor=devices.find(d=>d.id===id).floor;view.isolate=true}
 render();
}
function drawMap(){
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
 canvas.width=w*dpr;canvas.height=h*dpr;pick.width=w;pick.height=h;
 const ctx=canvas.getContext('2d'),hit=pick.getContext('2d',{willReadFrequently:true});ctx.scale(dpr,dpr);
 ctx.fillStyle='#eef2ee';ctx.fillRect(0,0,w,h);
 ctx.strokeStyle='#e0e6e2';ctx.beginPath();for(let x=0;x<w;x+=32){ctx.moveTo(x,0);ctx.lineTo(x,h)}for(let y=0;y<h;y+=32){ctx.moveTo(0,y);ctx.lineTo(w,y)}ctx.stroke();
 const three=view.mode==='立体',scale=Math.min(w*.29,h*.39)*view.zoom,ox=w*.46,oy=h*(three?.56:.5);
 function project([x,y,z]){
  if(!three)return [ox+scale*x,oy+scale*z*.8,0];
  const u=x*Math.cos(view.yaw)-z*Math.sin(view.yaw),v=x*Math.sin(view.yaw)+z*Math.cos(view.yaw);
  return [ox+scale*u,oy+scale*(v*Math.sin(view.pitch)-y*Math.cos(view.pitch)),v*Math.cos(view.pitch)+y*Math.sin(view.pitch)];
 }
 faceList=[];points={};
 function face(vertices,color,id){const a=vertices.map(project);faceList.push({a,color,id,depth:a.reduce((s,p)=>s+p[2],0)/a.length})}
 function slab(poly,y,ht,color,id){
  for(let k=0;k<poly.length;k++){let a=poly[k],b=poly[(k+1)%poly.length];face([[a[0],y,a[1]],[b[0],y,b[1]],[b[0],y+ht,b[1]],[a[0],y+ht,a[1]]],id?'#8876aa':'#bbc9c4',id)}
  face(poly.map(([x,z])=>[x,y+ht,z]),color,id);
 }
 for(let floor of [1,2]){if(view.floor&&floor!==view.floor&&(!three||view.isolate))continue; if(!three&&!view.floor&&floor===2)continue;
  const y=three?(floor-1)*.39:0;
  if(three&&floor===2)slab([[-.45,-.30],[.38,-.30],[.38,.30],[-.45,.30]],y,.05,'#e7ede6',null);
  for(const side of [-1,1]){const x=side<0?-1.5:1;
   for(let j=0;j<5;j++){let z=-.35+j*.14;slab([[x,z],[x+.5,z],[x+.5,z+.14],[x,z+.14]],y,.035,'#f9f9f3',null)}}
  for(let j=0;j<28;j++){let a=(j+.06)*Math.PI/14,b=(j+.94)*Math.PI/14;
   const at=(r,t)=>[r*Math.cos(t),r*Math.sin(t)];
   slab([at(.54,a),at(.75,a),at(.75,b),at(.54,b)],y,.045,'#f8f9f4',null);
   slab([at(.76,a),at(1,a),at(1,b),at(.76,b)],y,.06,j%5===0?'#dae5dc':'#fafbf7',null)}
  if(!three){
   ctx.fillStyle='#dce7dc';ctx.beginPath();ctx.ellipse(ox,oy,scale*.48,scale*.37,0,0,2*Math.PI);ctx.fill();
   for(let j=0;j<4;j++)for(let k=0;k<2;k++){let x=ox+scale*(-.26+k*.15),z=oy+scale*(-.23+j*.115);ctx.fillStyle='#cedbd7';ctx.fillRect(x,z,scale*.12,scale*.09);ctx.strokeStyle='#849d98';ctx.strokeRect(x,z,scale*.12,scale*.09)}
  }
  for(let [i,d] of devices.entries()){if((three||view.floor)&&d.floor!==floor)continue;const {x,z}=d;
   slab([[x-.048,z-.048],[x+.048,z-.048],[x+.048,z+.048],[x-.048,z+.048]],y,.13,['#ad3649','#a76115','#357199','#42745c'][i],i+1);
   points[d.id]=project([x,y+.13,z]);
  }
 }
 if(three)faceList.sort((a,b)=>a.depth-b.depth);
 for(const f of faceList){for(const [c,paint] of [[ctx,f.color],[hit,f.id?'rgb('+f.id+',0,0)':'black']]){c.beginPath();f.a.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=paint;c.fill();if(c===ctx){c.strokeStyle='#a1b3ac';c.lineWidth=1;c.stroke()}}}
 const el=document.querySelector('#markers');el.replaceChildren();
 if(!three){
  ctx.strokeStyle='#9eb4af';ctx.lineWidth=1;
  for(let j=0;j<28;j++){
   const angle=(j+.5)*Math.PI/14;
   ctx.save();ctx.translate(ox+.975*scale*Math.cos(angle),oy+.78*scale*Math.sin(angle));ctx.rotate(angle+Math.PI/2);
   ctx.strokeRect(-scale*.031,-2,scale*.062,3);ctx.restore();
  }
  ctx.fillStyle='#526d70';ctx.font='12px "Microsoft YaHei",sans-serif';
  for(const [s,x,z] of [['北翼',0,-.82],['西翼连廊',-1.32,0],['东翼连廊',1.06,0],['南入口',-.65,.86]])ctx.fillText(s,ox+x*scale,oy+z*scale*.8);
 }
 for(const [i,d] of devices.entries()){let p=points[d.id];if(!p||(view.floor&&d.floor!==view.floor))continue;
 if(three&&hit.getImageData(Math.round(p[0]),Math.round(p[1]),1,1).data[0]!==i+1)continue;
 const b=document.createElement('button');b.className='marker l'+(i+1)+(view.id===d.id?' active':'');b.dataset.device=d.id;b.style.left=p[0]+'px';b.style.top=p[1]+'px';b.textContent=['◆ Ⅰ','▲ Ⅱ','■ Ⅲ','● Ⅳ'][i]+' · '+Number(d.id)+'号梯';el.append(b)}
 const panel=document.querySelector('.panel'),anchor=points[view.id];
 if(panel&&w>=900&&anchor&&(!view.floor||devices.find(d=>d.id===view.id).floor===view.floor)){
  const pw=panel.offsetWidth,ph=panel.offsetHeight;
  const candidates=[[16,28],[-pw-16,28],[16,-ph-48],[-pw-16,-ph-48],[16,78],[-pw-16,78],[16,110],[-pw-16,110],[140,28]];
  const obstacles=[...Object.values(points).map(([x,y])=>({left:x-9,top:y-8,right:x+8,bottom:y+8})),...[...el.children,...document.querySelectorAll('.quick,.stats,.controls,.index,nav,.heading')].filter(n=>n.offsetWidth).map(n=>n.getBoundingClientRect())];
  const choices=candidates.map(([dx,dy])=>{
   const x=Math.max(190,Math.min(anchor[0]+dx,w-pw-(w>=1200?308:20)));
   const y=Math.max(164,Math.min(anchor[1]+dy,h-ph-96));
   const score=obstacles.reduce((s,r)=>s+Math.max(0,Math.min(x+pw,r.right)-Math.max(x,r.left))*Math.max(0,Math.min(y+ph,r.bottom)-Math.max(y,r.top)),0);
   return {x,y,score};
  });
  const best=choices.sort((a,b)=>a.score-b.score)[0];panel.style.left=best.x+'px';panel.style.top=best.y+'px';
 }else if(panel){panel.style.left='';panel.style.top=''}
}
canvas.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId)};
canvas.onpointermove=e=>{if(!drag||view.mode!=='立体')return;if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4)drag.moved=true;if(drag.moved){view.yaw+=(e.clientX-drag.lastX)*.012;view.pitch=Math.max(.16,Math.min(1.4,view.pitch+(e.clientY-drag.lastY)*.009));drawMap()}drag.lastX=e.clientX;drag.lastY=e.clientY};
canvas.onpointerup=e=>{if(drag&&!drag.moved){const r=canvas.getBoundingClientRect(),id=pick.getContext('2d').getImageData(e.clientX-r.left,e.clientY-r.top,1,1).data[0];if(devices[id-1])selectDevice(devices[id-1].id,true)}drag=null};
canvas.onpointercancel=()=>drag=null;window.addEventListener('resize',drawMap);
