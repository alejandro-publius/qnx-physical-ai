import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRobot } from './robot.mjs';
import { createSequencer } from './sequencer.mjs';
import { createMonitor } from './monitor.mjs';
import { createScanner } from './scanner.mjs';

const factories={robot:createRobot,sequencer:createSequencer,monitor:createMonitor,scanner:createScanner};
const poses={robot:[.51,.36],sequencer:[.54,.32],monitor:[.43,.23],scanner:[.57,.28]};
export function createStage(canvas) {
 const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,preserveDrawingBuffer:true});
 if(!gl) throw new Error('WebGL 2 unavailable');
 const renderer=new T.WebGLRenderer({canvas,context:gl,antialias:true,alpha:true});
 renderer.setClearColor(0,0);
 renderer.shadowMap.enabled=true;
 renderer.shadowMap.type=T.PCFSoftShadowMap;
 renderer.toneMapping=T.ACESFilmicToneMapping;
 renderer.toneMappingExposure=1.06;
 const scene=new T.Scene();
 const camera=new T.OrthographicCamera(-4,4,4,-4,.15,60);
 const pm=new T.PMREMGenerator(renderer),room=new RoomEnvironment();
 const sky=pm.fromScene(room,.04);room.dispose();pm.dispose();
 scene.environment=sky.texture;scene.environmentIntensity=.67;
 const key=new T.DirectionalLight('#fffaf2',2.25);
 key.position.set(-4,9,5);key.castShadow=true;
 key.shadow.mapSize.set(1024,1024);
 Object.assign(key.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.1,far:24});
 key.shadow.normalBias=.015; key.shadow.bias=-.0004;
 const back=new T.DirectionalLight('#c2eaff',2.15);back.position.set(5,5,-5);
 scene.add(key,back,new T.HemisphereLight(0xf4fbff,0x92acbb,1.0));
 const shadow=new T.Mesh(new T.PlaneGeometry(28,28),new T.ShadowMaterial({opacity:.15,color:0x1a3449}));
 shadow.rotation.x=-Math.PI/2;shadow.position.y=-.012;shadow.receiveShadow=true;scene.add(shadow);
 const pad=document.createElement('canvas');pad.width=pad.height=128;
 const ctx=pad.getContext('2d'),g=ctx.createRadialGradient(64,64,2,64,64,64);
 g.addColorStop(0,'rgba(12,37,51,.47)');g.addColorStop(.57,'rgba(12,37,51,.23)');g.addColorStop(1,'rgba(12,37,51,0)');
 ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
 const contact=new T.Mesh(new T.PlaneGeometry(8,6),new T.MeshBasicMaterial({transparent:true,map:new T.CanvasTexture(pad),depthWrite:false}));
 contact.rotation.x=-Math.PI/2;contact.position.y=-.005;scene.add(contact);
 const cache={}; let name,model,w=1,h=1,yaw,pitch,zoom,target=new T.Vector3(),fitW,fitH;
 function resize(width,height,dpr=1){
   w=width;h=height;renderer.setPixelRatio(dpr);renderer.setSize(width,height,false);
 }
 function point(p){const v=p.getWorldPosition(new T.Vector3()).project(camera);return [(v.x+1)*.5*w,(1-v.y)*.5*h]}
 function pose() {
   const d=Math.cos(pitch)*16;
   camera.position.set(d*Math.sin(yaw),16*Math.sin(pitch),d*Math.cos(yaw)).add(target);
   camera.lookAt(target);camera.updateMatrixWorld();
 }
 function reset() {
   [yaw,pitch]=poses[name];zoom=1; target.set(0,2,0);pose();
   const bounds=new T.Box3();
   model.root.updateMatrixWorld(true);
   const v=new T.Vector3(),mv=new T.Matrix4();
   model.root.traverse(o=>{
     if(!o.isMesh)return;
     const vertices=o.geometry.getAttribute('position');
     mv.multiplyMatrices(camera.matrixWorldInverse,o.matrixWorld);
     for(let i=0;i<vertices.count;i++)bounds.expandByPoint(v.fromBufferAttribute(vertices,i).applyMatrix4(mv));
   });
   const mid=bounds.getCenter(new T.Vector3());
   target.add(new T.Vector3(mid.x,mid.y,0).applyQuaternion(camera.quaternion));
   const size=bounds.getSize(new T.Vector3());fitW=size.x;fitH=size.y;
 }
 function select(id){
   if(model)scene.remove(model.root);
   name=id;
   if(!cache[id]){
     cache[id]=factories[id]();
     cache[id].root.traverse(obj=>{
       if(!obj.isMesh || obj.material.transparent)return;
       obj.castShadow=true;obj.receiveShadow=true;
     });
   }
   model=cache[id];scene.add(model.root);
   contact.scale.set(...({monitor:[.7,.51,1],robot:[1.05,.9,1],sequencer:[1,.98,1],scanner:[.93,1.09,1]})[id]);
   reset();
 }
 function draw(state) {
   model.update(state);pose();
   const ratio=w/h, size=Math.max(fitH/.83,fitW/(ratio*.82))/zoom;
   camera.top=size/2;camera.bottom=-size/2;camera.left=-size*ratio/2;camera.right=size*ratio/2;
   camera.updateProjectionMatrix();
   renderer.render(scene,camera);
   return model.points.map(point);
 }
 function move(dx,dy){yaw-=dx*.009;pitch=T.MathUtils.clamp(pitch+dy*.008,.015,1.35)}
 function magnify(f){zoom=T.MathUtils.clamp(zoom*f,.65,2.4)}
 return {select,draw,resize,move,magnify,reset};
}
