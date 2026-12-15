// The renderer has its own random stream. Camera movement must never change a mission.
function createSurface(T,scene,camera,renderer){
  const random=rng32(1842),pi=Math.PI,tau=2*pi;
  const clamp=T.MathUtils.clamp,vec=(...v)=>new T.Vector3(...v);
  const $=id=>document.getElementById(id);
  const canvas=renderer.domElement,abort=new AbortController();
  const on=(element,event,action)=>element.addEventListener(event,action,{signal:abort.signal});
  const lunar=activeMission==='lunar';
  const sites=[],robots=[],crewFigures=[],panels=[],plants=[],doors=[],masts=[],impacts=[];
  const detailMaterials=new Set(),requests=new Map(),upgrades=[];
  const white=0xdcdedb,steel=0x62717c,black=0x202b36,rust=0xd75227,gold=0xe5a13b;
  const graphite=0x39434c,alloy=0x9ca6ac,seal=0x101820;
  const paints=new Map();
  function paint(color){
    if(typeof color!=='number')return color;
    if(!paints.has(color))paints.set(color,new T.MeshStandardMaterial({
      color,metalness:color===steel?.48:.11,roughness:color===steel?.43:.76
    }));
    return paints.get(color);
  }
  const lamp=new T.MeshBasicMaterial({color:0xffe2a3});
  const warning=new T.MeshBasicMaterial({color:0xff4828});
  const glass=new T.MeshStandardMaterial({color:0x558da5,transparent:true,opacity:.48,roughness:.16,metalness:.58,depthWrite:false});
  const lens=new T.MeshStandardMaterial({color:0x315371,metalness:.84,roughness:.14});
  const cells=new T.MeshStandardMaterial({color:0x1b3559,roughness:.26,metalness:.36});
  const cube=new T.BoxGeometry(),round=new T.CylinderGeometry(1,1,1,24);
  const ball=new T.SphereGeometry(1,16,10);
  function place(parent,object,x,y,z){
    object.position.set(x,y,z);
    parent.add(object);
    return object;
  }
  const group=(parent,x=0,y=0,z=0)=>place(parent,new T.Group(),x,y,z);
  function part(parent,shape,color,x,y,z,w,h,d){
    const mesh=place(parent,new T.Mesh(shape,paint(color)),x,y,z);
    mesh.scale.set(w,h,d);
    mesh.castShadow=color!==glass&&color!==lamp;
    mesh.receiveShadow=true;
    return mesh;
  }
  const box=(p,c,x,y,z,w,h,d)=>part(p,cube,c,x,y,z,w,h,d);
  const cylinder=(p,c,x,y,z,r,h)=>part(p,round,c,x,y,z,r,h,r);
  const sphere=(p,c,x,y,z,r)=>part(p,ball,c,x,y,z,r,r,r);
  const oval=(p,c,x,y,z,w,h,d)=>part(p,ball,c,x,y,z,w,h,d);
  const rim=new T.TorusGeometry(1,.085,6,32);
  const ring=(p,c,x,y,z,r)=>part(p,rim,c,x,y,z,r,r,r);
  // Rounded equipment cases have a constant edge radius, even on long, thin panels.
  const cases=new Map();
  function casing(p,c,x,y,z,w,h,d,r){
    const key=[w,h,d,r].join('/');
    if(!cases.has(key)){
      const g=new T.BoxGeometry(w,h,d,3,3,3);
      const pos=g.attributes.position,norm=g.attributes.normal;
      const edge=vec(w/2-r,h/2-r,d/2-r);
      for(let i=0;i<pos.count;i++){
        const v=vec().fromBufferAttribute(pos,i);
        const core=vec(Math.sign(v.x)*edge.x,Math.sign(v.y)*edge.y,Math.sign(v.z)*edge.z);
        const n=vec(Math.abs(v.x)>w*.4?Math.sign(v.x):0,Math.abs(v.y)>h*.4?Math.sign(v.y):0,
          Math.abs(v.z)>d*.4?Math.sign(v.z):0).normalize();
        core.addScaledVector(n,r);
        pos.setXYZ(i,core.x,core.y,core.z);
        norm.setXYZ(i,n.x,n.y,n.z);
      }
      cases.set(key,g);
    }
    return part(p,cases.get(key),c,x,y,z,1,1,1);
  }
  function beam(p,c,a,b,width){
    const delta=vec(...b).sub(vec(...a)),mid=vec(...a).addScaledVector(delta,.5);
    const piece=box(p,c,...mid.toArray(),width,delta.length(),width);
    piece.quaternion.setFromUnitVectors(vec(0,1,0),delta.normalize());
  }
  // Batch repeating kit parts, keeping the whole assembly selectable and movable.
  function batch(parent){
    const sets=new Map();
    for(const mesh of parent.children){
      if(!mesh.isMesh||mesh.isInstancedMesh)continue;
      const key=mesh.geometry.uuid+mesh.material.uuid;
      if(!sets.has(key))sets.set(key,[]);
      sets.get(key).push(mesh);
    }
    for(const meshes of sets.values()){
      if(meshes.length<3)continue;
      const first=meshes[0],instances=new T.InstancedMesh(first.geometry,first.material,meshes.length);
      instances.castShadow=first.castShadow;
      instances.receiveShadow=true;
      meshes.forEach((m,i)=>{m.updateMatrix();instances.setMatrixAt(i,m.matrix);parent.remove(m)});
      parent.add(instances);
    }
  }
  function texture(size,draw){
    const image=document.createElement('canvas');
    image.width=image.height=size;
    draw(image.getContext('2d'),size);
    const map=new T.CanvasTexture(image);
    map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    return map;
  }
  // Reflections carry the warm ground, cool horizon and sun across curved surfaces.
  const environment=texture(512,(ctx,n)=>{
    const sky=ctx.createLinearGradient(0,0,0,n);
    for(const [stop,tone] of [[0,'#47678a'],[.38,'#a0becb'],[.48,'#fff2de'],[.501,'#382d31'],[.58,'#784a32'],[1,'#40231c']]){
      sky.addColorStop(stop,tone);
    }
    ctx.fillStyle=sky;ctx.fillRect(0,0,n,n);
    ctx.fillStyle='#fff';ctx.fillRect(110,72,94,140);ctx.fillRect(385,86,25,102);
    ctx.fillStyle='#2f3034';
    for(let i=0;i<22;i++)ctx.fillRect(i*25,244-13*Math.sin(i*8),20,26);
  });
  environment.mapping=T.EquirectangularReflectionMapping;
  scene.environment=environment;
  const occlusion=new T.MeshBasicMaterial({transparent:true,depthWrite:false,map:texture(128,(ctx,n)=>{
    const shadow=ctx.createRadialGradient(64,64,2,64,64,64);
    shadow.addColorStop(0,'#160c0aee');shadow.addColorStop(.58,'#180e0ba0');shadow.addColorStop(1,'#1b0d0900');
    ctx.fillStyle=shadow;ctx.fillRect(0,0,n,n);
  })});
  const plane=new T.PlaneGeometry();
  function contact(p,x,z,w,d){
    const patch=part(p,plane,occlusion,x,.044,z,w,d,1);
    patch.rotation.x=-pi/2;patch.castShadow=false;patch.raycast=()=>{};
  }
  // Bake rigid multi-colour assemblies once. Each joint still has its own transform.
  const baked=new Map();
  const finish=new T.MeshStandardMaterial({vertexColors:true,metalness:.27,roughness:.55});
  function hardware(parent,key,build){
    if(!baked.has(key)){
      const kit=new T.Group(),positions=[],normals=[],colors=[],indices=[];
      build(kit);
      kit.updateMatrixWorld(true);
      kit.traverse(m=>{
        if(!m.isMesh)return;
        const {position,normal}=m.geometry.attributes;
        const base=positions.length/3,nm=new T.Matrix3().getNormalMatrix(m.matrixWorld);
        const v=vec();
        for(let i=0;i<position.count;i++){
          v.fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld).toArray(positions,positions.length);
          v.fromBufferAttribute(normal,i).applyNormalMatrix(nm).toArray(normals,normals.length);
          m.material.color.toArray(colors,colors.length);
        }
        const index=m.geometry.index;
        for(let i=0;i<(index?index.count:position.count);i++)indices.push(base+(index?index.getX(i):i));
      });
      const geo=new T.BufferGeometry();
      for(const [name,data] of [['position',positions],['normal',normals],['color',colors]]){
        geo.setAttribute(name,new T.Float32BufferAttribute(data,3));
      }
      geo.setIndex(indices);
      baked.set(key,geo);
    }
    return part(parent,baked.get(key),finish,0,0,0,1,1,1);
  }
  function stencil(parent,text,x,y,z,width){
    const map=texture(256,(ctx,n)=>{
      ctx.fillStyle='#fff6de';
      ctx.textAlign='center';
      ctx.font='bold 53px monospace';
      ctx.fillText(text,n/2,156,243);
    });
    const sign=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false});
    part(parent,new T.PlaneGeometry(),sign,x,y,z,width,width*.85,1).castShadow=false;
  }

  // Compress the regional MOLA relief into a 1 km stage. The graded site,
  // gullies and rock-scale detail below the survey resolution are procedural.
  function height(x,z){
    const r=Math.hypot(x,z);
    if(r<55)return 0;
    const u=clamp(80+x*.158,0,158.99),v=clamp(80+z*.158,0,158.99);
    const i=Math.floor(u)+160*Math.floor(v),fx=u%1,fz=v%1;
    const row=j=>JEZERO_ELEVATIONS[j]*(1-fx)+JEZERO_ELEVATIONS[j+1]*fx;
    const relief=lunar?0:(row(i)*(1-fz)+row(i+160)*fz-JEZERO_ELEVATIONS[12880])*.043;
    const wash=Math.sin(x*.047+Math.cos(z*.08))*Math.sin(z*.034)*3;
    const ridge=Math.pow(Math.abs(Math.sin(x*.039+z*.021)),.55)*Math.min(23,r*.074);
    const channel=6*Math.exp(-(((x-80-28*Math.sin(z*.017))/10)**2));
    return T.MathUtils.smoothstep(r,55,122)*(relief+ridge+wash-channel+Math.sin(x*.36+z*.18)*.55);
  }
  const soil=texture(512,(ctx,n)=>{
    ctx.fillStyle='#d5cabd';ctx.fillRect(0,0,n,n);
    for(let i=0;i<44000;i++){
      const w=i<200?36:i<4000?5:1;
      ctx.fillStyle=`rgba(${i%2?'255,240,220':'73,44,33'},${.27/Math.sqrt(w)})`;
      ctx.fillRect(random()*n,random()*n,w,w*.6);
    }
  });
  soil.wrapS=soil.wrapT=T.RepeatWrapping;
  soil.repeat.set(94,94);
  const terrain=new T.PlaneGeometry(1000,1000,192,192).rotateX(-pi/2);
  const vertices=terrain.attributes.position,colors=[];
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),z=vertices.getZ(i),h=height(x,z);
    vertices.setY(i,h);
    const strata=Math.sin(h*1.4+x*.035+Math.sin(z*.04));
    const shade=new T.Color(lunar?0x989899:0xd1865e);
    shade.multiplyScalar(.77+strata*.13+random()*.2+Math.sin(x*.14+z*.2)*.12);
    colors.push(...shade.toArray());
  }
  terrain.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  terrain.computeVertexNormals();
  const ground=new T.Mesh(terrain,new T.MeshStandardMaterial({map:soil,bumpMap:soil,bumpScale:.085,vertexColors:true}));
  ground.receiveShadow=true;
  scene.add(ground);
  const rocks=new T.InstancedMesh(new T.IcosahedronGeometry(1),paint(lunar?0x58575b:0x844934),3400);
  const transform=new T.Object3D();
  for(let i=0;i<rocks.count;i++){
    const a=random()*tau,r=7+Math.pow(random(),1.6)*220;
    const x=r*Math.cos(a),z=r*Math.sin(a);
    const s=(.035+random()**5*.93)*(r<33?.14:r<60?.62:1.7);
    transform.position.set(x,floorAt(x,z)-s*.14,z);
    transform.rotation.set(random(),a,random());
    transform.scale.set(s*1.5,s*.83,s);
    transform.updateMatrix();
    rocks.setMatrixAt(i,transform.matrix);
    rocks.setColorAt(i,new T.Color().setScalar(.45+random()*.9));
  }
  rocks.castShadow=rocks.receiveShadow=true;
  scene.add(rocks);
  // Sample the displaced triangles for contact instead of floating above a coarse ridge.
  function floorAt(x,z){
    const grid=192,px=clamp((x+500)*grid/1000,0,grid-.001),pz=clamp((z+500)*grid/1000,0,grid-.001);
    const i=Math.floor(pz)*(grid+1)+Math.floor(px),u=px%1,v=pz%1;
    const top=vertices.getY(i),right=vertices.getY(i+1),left=vertices.getY(i+grid+1),bottom=vertices.getY(i+grid+2);
    return u+v<=1?top*(1-u-v)+right*u+left*v:bottom*(u+v-1)+right*(1-v)+left*(1-u);
  }
  const skyMaterial=new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{zenith:{value:new T.Color()},horizon:{value:new T.Color()},sunDir:{value:vec()},twilight:{value:0}},
    vertexShader:`varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 ray;
      uniform vec3 zenith,horizon,sunDir;
      uniform float twilight;
      void main(){
        vec3 v=normalize(ray);
        float s=max(dot(v,sunDir),0.);
        vec3 color=mix(horizon,zenith,pow(clamp(v.y,0.,1.),.42));
        color+=mix(vec3(1.,.63,.28),vec3(.2,.55,1.),twilight)*pow(s,22.)*.65;
        color+=vec3(3.)*smoothstep(.99990,.99995,s);
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const sky=new T.Mesh(new T.SphereGeometry(900,32,16),skyMaterial);
  const sun=new T.DirectionalLight(0xffe1bd,3),fill=new T.HemisphereLight(0xffecdd,0xbe7556,1);
  sun.castShadow=true;
  const shadowSize=canvas.clientWidth<800?1024:2048;
  sun.shadow.mapSize.set(shadowSize,shadowSize);
  Object.assign(sun.shadow.camera,{left:-42,right:42,top:42,bottom:-42,near:1,far:210});
  sun.shadow.normalBias=.025;
  const interior=place(scene,new T.PointLight(0xffb566,40,18),0,3,0);
  scene.fog=new T.FogExp2(0xe9b088,.003);
  scene.add(sky,sun,fill);
  function particles(count,range,size,color){
    const geo=new T.BufferGeometry();
    const positions=Float32Array.from({length:count*3},()=>range*(random()-.5));
    geo.setAttribute('position',new T.BufferAttribute(positions,3));
    const points=new T.Points(geo,new T.PointsMaterial({size,color,transparent:true,depthWrite:false,fog:false}));
    scene.add(points);
    return points;
  }
  const dustParticles=particles(2300,110,.042,0xffca99);
  const dustMap=texture(128,(ctx,n)=>{
    const gradient=ctx.createRadialGradient(64,64,0,64,64,64);
    gradient.addColorStop(0,'#e5af78');gradient.addColorStop(1,'#e5af7800');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,n,n);
  });
  const squall=group(scene);
  const cloudMaterial=new T.SpriteMaterial({map:dustMap,opacity:.23,depthWrite:false});
  for(let i=0;i<54;i++){
    const cloud=place(squall,new T.Sprite(cloudMaterial),random()*170-85,random()*9,random()*130-65);
    cloud.scale.set(52,15+random()*24,1);
  }
  const stars=particles(4000,1050,.62,0xfff8df);
  const moons=[0,1].map(i=>{
    const moon=sphere(scene,0xaba79e,0,0,0,i?1.3:3.5);
    moon.scale.y*=.79;
    moon.visible=!lunar;
    return moon;
  });
  let lightMode=$('leave-tour').hidden?0:1,hour=12,storm=false;
  const lightModes=['Model','Morning','Noon','Sunset','Night','Cycle'];
  function lighting(){
    lightMode=(lightMode+1)%lightModes.length;
    $('surface-time').textContent='Light: '+lightModes[lightMode];
  }
  function illuminate(time){
    hour=[marsWeather.lmst,9.5,12,17.8,22,time*.4%24][lightMode];
    const angle=(hour-6)*pi/12,elevation=Math.sin(angle);
    const day=T.MathUtils.smoothstep(elevation,-.18,.36);
    storm=!lunar&&state.events.some(e=>e.type==='dust_storm');
    const powered=state.alive&&state.power>PCRIT&&state.alloc.r>=.75;
    const u=skyMaterial.uniforms;
    sun.position.set(-Math.cos(angle),Math.max(.09,elevation),.44).normalize().multiplyScalar(96);
    u.sunDir.value.set(-Math.cos(angle),elevation,.44).normalize();
    u.twilight.value=1-Math.abs(elevation);
    u.zenith.value.set(0x071328).lerp(new T.Color(storm?0x9c542a:0x956248),day);
    u.horizon.value.set(0x293550).lerp(new T.Color(storm?0xc7763d:0xffc594),day);
    if(lunar){u.zenith.value.set(0);u.horizon.value.set(0)}
    scene.fog.color.copy(u.horizon.value);
    scene.fog.density=lunar?.0004:storm?.034:Math.min(.0039, .58/distance);
    fill.intensity=.52+day*.24;
    const reflection=.13+day*.66;
    for(const m of [finish,glass,lens,cells,...paints.values(),...detailMaterials])m.envMapIntensity=reflection;
    fill.color.set(0x94b6fc).lerp(new T.Color(0xffeddb),day);
    sun.intensity=day*(storm?.72:3.15);
    sun.color.set(0xff945e).lerp(new T.Color(0xffeedc),day);
    renderer.toneMappingExposure=.94;
    stars.material.opacity=lunar?1:1-day;
    stars.visible=stars.material.opacity>.01;
    moons.forEach((moon,i)=>moon.position.set((i?155:-80)+Math.sin(hour*.15)*65,55+i*30,-340));
    dustParticles.material.opacity=lunar?0:storm?.88:.15;
    dustParticles.position.x=Math.sin(time*.13)*(storm?24:7);
    squall.visible=storm;
    if(storm)squall.position.x=Math.sin(time*.26)*25;
    interior.intensity=powered?12+64*(1-day):0;
    lamp.color.set(powered?0xffda91:0x313335).multiplyScalar(powered?2.1:1);
    cells.color.set(0x172e60).lerp(new T.Color(0xa15e36),clamp(1-state.s_eff,0,1));
    panels.forEach(panel=>panel.rotation.z=clamp(-Math.cos(angle)*.5,-.36,.36));
  }

  const picker=$('site-picker'),info=$('site-info');
  picker.replaceChildren(new Option('Inspect site…',''));
  function register(root,name,detail,radius=0){
    const site={root,name,detail,radius};
    root.userData.siteIndex=sites.length;
    picker.add(new Option(name,String(sites.length)));
    sites.push(site);
    return site;
  }
  function walkway(x1,z1,x2,z2,width=2.4){
    const length=Math.hypot(x2-x1,z2-z1);
    const road=group(scene,(x1+x2)/2,0,(z1+z2)/2);
    road.rotation.y=Math.atan2(x2-x1,z2-z1);
    box(road,lunar?0x757577:0xa45e3c,0,.006,0,width,.012,length);
    for(const sign of [-1,1]){
      box(road,0x754435,sign*.59,.018,0,.19,.012,length);
      for(let i=1;i<length;i+=5){
        box(road,black,width*.5*sign,.23,i-length/2,.09,.45,.09);
        box(road,lamp,width*.5*sign,.47,i-length/2,.11,.08,.11);
      }
    }
    batch(road);
    return road;
  }
  function habitat(root){
    root.name='system:habitat';
    const shellKit=group(root);
    cylinder(root,black,0,.27,0,5.6,.54);
    cylinder(root,white,0,.77,0,5.25,.52);
    cylinder(root,rust,0,1,0,5.28,.14);
    cylinder(root,steel,0,.57,0,4.99,.09);
    const shell=new T.SphereGeometry(5,48,18,0,tau,0,pi/2);
    part(root,shell,glass,0,1,0,1,.89,1);
    for(let i=0;i<16;i++){
      const a=i*tau/16;
      for(let k=0;k<7;k++){
        const point=t=>[5.06*Math.cos(a)*Math.cos(t),1+4.5*Math.sin(t),5.06*Math.sin(a)*Math.cos(t)];
        beam(root,white,point(k*pi/14),point((k+1)*pi/14),.112);
      }
      if(i!==4&&i!==12){
        const x=5.08*Math.cos(a),z=5.08*Math.sin(a);
        box(root,white,x,1.38,z,1.86,.69,.33).rotation.y=pi/2-a;
        box(root,black,x*1.04,1.43,z*1.04,1.48,.34,.08).rotation.y=pi/2-a;
        box(root,lamp,x*1.051,1.43,z*1.051,1.3,.23,.05).rotation.y=pi/2-a;
      }
    }
    for(const t of [.35,.76,1.16]){
      part(root,new T.TorusGeometry(5.05*Math.cos(t),.08,6,48),white,0,1+4.5*Math.sin(t),0,1,1,1).rotation.x=pi/2;
    }
    cylinder(root,white,0,5.46,0,1.45,.36);
    cylinder(root,rust,0,5.72,0,.96,.18);
    cylinder(root,steel,0,6.4,0,.07,1.5);
    sphere(root,warning,0,7.19,0,.12);
    for(const s of [-1,1]){
      box(root,white,s*2.8,1.12,0,1.15,1.12,5);
      for(let i=-2;i<=2;i++){
        box(root,black,s*2.8,1.9,i,1,.55,.8);
        box(root,lamp,s*2.8,1.92,i,1.03,.38,.66);
      }
      box(shellKit,steel,s*1.31,1.55,5.6,.3,3.1,2.6);
      box(shellKit,rust,s*1.31,1.64,6.95,.31,2.96,.16);
      const door=group(root,s*.7,1.61,6.96);
      doors.push(door);
      hardware(door,'hatch'+s,p=>{
        casing(p,seal,0,0,0,1.4,2.91,.17,.07);
        casing(p,steel,0,0,.095,1.31,2.78,.083,.04);
        casing(p,white,0,.49,.15,1.16,1.44,.064,.03);
        casing(p,graphite,0,-.72,.15,1.16,.86,.067,.03);
        ring(p,alloy,0,.52,.213,.354);
        for(let j=0;j<6;j++)box(p,steel,0,-.99+j*.1,.2,.92,.04,.032);
        box(p,gold,-s*.47,-.09,.2,.07,.37,.065);
      });
      oval(door,lens,0,.52,.197,.327,.327,.064);
      for(let i=0;i<4;i++)box(shellKit,white,s*.82,.08*i+.05,7.9-i*.3,1.55,.13,.32);
    }
    box(shellKit,white,0,3.2,5.7,3.12,.55,2.8);
    box(shellKit,black,0,3.34,7.14,2.7,.49,.2);
    stencil(root,'HAB 01',0,3.42,7.4,1.76);
    box(root,lamp,0,3.06,7.29,1.69,.045,.08);
    batch(shellKit);
    upgrades.push({name:'airlock',root,bind:{body:[root]},fallback:[shellKit],range:65,details:[]});
    batch(root);
  }
  const leafShape=new T.OctahedronGeometry(1,1);
  function garden(root,built){
    box(root,black,0,.24,0,7,.48,10);
    box(root,glass,0,2.1,0,6.94,3.5,9.95);
    const crop=group(root,0,.7,0);
    plants.push({crop,built});
    for(let i=-5;i<=5;i+=2){
      for(const side of [-1,1]){
        box(root,white,side*3.5,2,i,.14,3.8,.15);
        beam(root,white,[side*3.5,3.9,i],[0,5.17,i],.17);
      }
      box(root,lamp,0,3.52,i,5.8,.06,.08);
    }
    for(const side of [-1,1]){
      box(root,glass,side*1.75,4.53,0,3.72,.09,10).rotation.z=-side*.35;
      box(root,white,side*3.5,3.9,0,.2,.25,10);
      for(const n of [1,2.4]){
        box(root,steel,n*side,.62,0,1,.24,9);
        for(const s of [-1,1])box(root,alloy,n*side+s*.47,.78,0,.055,.21,9);
        for(let i=0;i<16;i++){
          const x=n*side,z=i*.56-4.2;
          cylinder(crop,0x526c24,x,.27,z,.022,.54);
          for(let j=0;j<7;j++){
            const a=i*1.9+j*2.4+n;
            const leaf=part(crop,leafShape,[0x80a532,0x477722,0xa6ba45][j%3],
              x+.14*Math.cos(a),.18+j*.065,z-.14*Math.sin(a),.265,.042,.126);
            leaf.rotation.set(0,a,.34+j*.093,'YXZ');
          }
        }
      }
    }
    box(root,white,0,5.15,0,.26,.22,10.3);
    box(root,black,0,2.9,5.05,3,.6,.16);
    stencil(root,'GROW',0,2.9,5.15,1.9);
    batch(crop);batch(root);
  }
  function solar(root){
    for(const z of [-3,0,3]){
      const rack=group(root,0,2,z);
      panels.push(rack);
      cylinder(root,steel,0,1,z,.15,2);
      beam(root,steel,[0,.9,z],[0,1.96,z+.94],.13);
      beam(root,steel,[0,.9,z],[0,1.96,z-.94],.13);
      box(rack,white,0,0,0,8.16,.14,2.58);
      for(let i=0;i<8;i++){
        box(rack,cells,i-3.5,.085,0,.95,.055,2.46);
        for(let k=-2;k<=2;k++)box(rack,0x627598,i-3.5,.117,k*.42,.94,.012,.022);
      }
      batch(rack);
    }
    batch(root);
  }
  function processor(root){
    const mount=root;
    root=group(mount);
    box(root,steel,0,.24,0,7,.5,7);
    for(const s of [-1,1]){
      const x=1.84*s;
      cylinder(root,white,x,2.5,-.4,1.33,4.15);
      sphere(root,white,x,4.55,-.4,1.33);
      for(const y of [.83,3.83,4.35])cylinder(root,y===3.83?rust:steel,x,y,-.4,1.37,.2);
      cylinder(root,gold,x,3.46,1.28,.115,5.9);
      box(root,black,x,3.01,.97,1.5,.68,.14);
      stencil(mount,s===1?'O2':'H2O',x,3.01,1.06,1.28);
      box(root,white,x,1.24,2.62,2.45,1.56,1.22);
      for(let j=0;j<6;j++)box(root,black,x,.85+j*.16,3.25,1.84,.065,.05);
    }
    box(root,gold,0,6.4,1.28,3.92,.23,.23);
    mount.userData.status=box(mount,lamp,0,2.84,1.52,.58,.14,.23);
    upgrades.push({name:'processor',root:mount,bind:{body:[mount]},fallback:[root],range:65,details:[]});
    batch(root);
  }
  function tower(root){
    for(let i=0;i<4;i++){
      const a=i*pi/2;
      const edge=(k,y)=>[Math.cos(k)*(1.7-y*.092),y,Math.sin(k)*(1.7-y*.092)];
      beam(root,white,edge(a,0),edge(a,13),.18);
      for(let j=0;j<6;j++){
        beam(root,j%2?rust:white,edge(a,2*j),edge(a+pi/2,2*j+2),.12);
        beam(root,steel,edge(a,2*j),edge(a+pi/2,2*j),.1);
      }
    }
    const dish=group(root,0,12.7,0);
    masts.push(dish);
    const bowl=part(dish,new T.SphereGeometry(3,24,8,0,tau,pi*.69,pi*.31),white,0,1.6,0,1,.58,1);
    bowl.material=paint(white).clone();bowl.material.side=T.DoubleSide;
    for(let i=0;i<3;i++)beam(dish,steel,[2*Math.sin(i*tau/3),.57,2*Math.cos(i*tau/3)],[0,2.6,0],.07);
    sphere(dish,warning,0,2.6,0,.15);
    dish.rotation.x=.88;
    batch(root);
  }
  function cargo(root,x,z){
    box(root,rust,x,.87,z,3.15,1.72,1.9);
    for(let j=-6;j<=6;j++)box(root,0xb04c22,x+j*.22,.87,z+.96,.064,1.61,.07);
    for(const s of [-1,1])box(root,white,x+1.54*s,.87,z,.13,1.83,2);
  }
  function pad(root){
    cylinder(root,steel,0,.08,0,7.5,.16);
    for(let i=0;i<24;i++){
      const a=i*tau/24;
      box(root,white,6*Math.sin(a),.17,6*Math.cos(a),1.37,.02,.18).rotation.y=a;
      if(i%3===0)sphere(root,lamp,7*Math.sin(a),.28,7*Math.cos(a),.14);
    }
    for(const x of [-1.75,1.75])box(root,gold,x,.178,0,.57,.03,5.7);
    box(root,gold,0,.178,0,3.2,.03,.57);
    cargo(root,0,-9);cargo(root,3.5,-9);
    batch(root);
  }
  function prefab(root,type){
    box(root,white,0,1.9,0,7,3.8,7);
    for(const z of [-3.4,-1.7,0,1.7,3.4])box(root,steel,0,1.99,z,7.3,4,.18);
    box(root,black,0,1.45,3.61,4.6,2.9,.25);
    box(root,rust,0,3.35,3.63,7,.78,.17);
    stencil(root,type.split('_')[0].toUpperCase(),0,3.35,3.73,3.2);
    for(const x of [-2,2])box(root,steel,x,4.22,0,1.5,.48,3);
    if(type==='storage_depot')cargo(root,0,5);
    batch(root);
  }
  const percent=n=>`${Math.round(n*100)}%`;
  const hab=group(scene);
  habitat(hab);
  register(hab,'01 / Habitat',()=>`${(state.int_temp-273.15).toFixed(1)} °C inside · ${percent(state.morale)} morale\nSouth airlock opens on approach.`,5.7);
  const grow=group(scene,-11,0,1);
  garden(grow,0);
  register(grow,'02 / Hydroponics',()=>`Crop system ${percent(state.g_eff)} · ${Math.round(state.food).toLocaleString()} kcal in stores`,6);
  const works=group(scene,10,0,-8);
  works.name='system:isru';
  processor(works);
  register(works,'03 / Oxygen & water',()=>`Extraction ${percent(state.i_eff)} · ${state.o2.toFixed(1)} kg O₂ · ${state.h2o.toFixed(1)} L water`,4.9);
  const array=group(scene,-17,0,13);
  array.name='system:power';
  solar(array);
  register(array,'04 / Solar field',()=>`${percent(state.s_eff)} efficiency · ${state.power.toFixed(1)} kWh stored`,5.6);
  const radio=group(scene,-16,0,-13);
  tower(radio);
  register(radio,'05 / Relay mast',()=>`Earth link · ${state.crew.filter(c=>c.alive).length} active crew`,2);
  const landing=group(scene,21,0,0);
  pad(landing);
  register(landing,'06 / Landing pad',()=>`Cargo deliveries: ${supplyChain.delivered} · ${supplyChain.inTransit.length} in transit`);
  walkway(-17,9,15,9);walkway(15,9,21,0);walkway(-11,6,-11,9);walkway(10,9,10,-4);
  const yard=group(scene);
  cargo(yard,6,5);cargo(yard,7,2.5);cargo(yard,-7,-6);
  for(const x of [-7,7]){
    cylinder(yard,steel,x,2.5,8, .07,5);
    box(yard,lamp,x,4.97,8,1.18,.19,.3);
  }
  batch(yard);
  // Service runs connect the power field, plant and pressure vessel.
  for(const [i,points] of [
    [[-15,0,11],[-13,0,10],[-7,0,10],[-5,0,9],[-5,0,5],[-3,0,4]],
    [[9,0,-5],[9,0,-3],[7,0,-2],[4,0,-2]],
    [[-14,0,-13],[-11,0,-11],[-10,0,-7],[-5,0,-5],[-3,0,-3]]
  ].entries()){
    for(let n=0;n<2;n++){
      const path=new T.CatmullRomCurve3(points.map(([x,,z])=>vec(x+n*.29,.14,z+n*.22)));
      const pipe=new T.TubeGeometry(path,36,i===1?.14:.072,7,false);
      part(scene,pipe,n?steel:i===1?gold:black,0,0,0,1,1,1);
    }
  }
  const berm=group(scene,21,0,0);
  for(let i=0;i<35;i++){
    const a=tau*i/48-pi*.35;
    const h=.8+random()*.28;
    box(berm,0x685b51,9*Math.cos(a),h/2,9*Math.sin(a),1.1,h,1.14).rotation.y=-a;
    box(berm,i%3===0?gold:white,9*Math.cos(a),h,9*Math.sin(a),1.11,.08,1.15).rotation.y=-a;
  }
  batch(berm);
  // Pressurized link between the habitat and grow house, with an open centre aisle.
  const link=group(scene,-6.25,0,0);
  for(const s of [-1,1])box(link,white,0,1.45,s*1.28,4,2.9,.16);
  box(link,steel,0,2.97,0,4.1,.2,2.8);
  box(link,steel,0,.25,0,4.1,.5,2.8);
  for(let i=-2;i<=2;i++)box(link,rust,i,1.47,1.38,.12,3,.11);
  batch(link);

  const lots=[[-21,-4],[11,-21],[-27,12],[-27,23],[-16,23],[0,-23],[22,-20],[4,21],[16,21],[28,19]];
  const additions=[],districts=[],scaffold=group(scene);
  function buildDistrict(index,built){
    const branch=index%8,ring=1+Math.floor(index/8),angle=branch*pi/4;
    const r=ring*55,x=Math.sin(angle)*r,z=Math.cos(angle)*r;
    const root=group(scene,x,floorAt(x,z),z);
    const structures=group(root);
    const base=index<8?white:steel;
    cylinder(structures,black,0,.1,0,17,1.5);
    cylinder(structures,base,0,2.8,0,5,5);
    part(structures,ball,glass,0,5.25,0,5,2.8,5);
    for(let i=0;i<8;i++){
      const a=i*pi/4,s=Math.sin(a),c=Math.cos(a),h=3+((i+index)%4)*1.7;
      box(structures,base,11*s,h/2,11*c,4.8,h,5.2).rotation.y=a;
      box(structures,rust,11*s,h,11*c,5,.48,5.4).rotation.y=a;
      box(structures,steel,11*s,h+.6,11*c,2,.75,2);
      box(structures,white,6*s,1.6,6*c,2,2,6).rotation.y=a;
      for(let j=2;j<h;j+=1.6)box(structures,lamp,11*s,j,11*c,4.9,.4,5.28).rotation.y=a;
      for(let j=0;j<4;j++){
        const bx=11*s+(j%2?2:-2),bz=11*c+(j<2?2:-2);
        const depth=clamp(root.position.y-floorAt(x+bx,z+bz)+.5,.3,25);
        cylinder(structures,steel,bx,-depth/2,bz,.28,depth);
      }
    }
    const line=group(root);
    let start=[0,.6,0];
    for(let n=1;n<=11;n++){
      const offset=-5*n,dx=Math.sin(angle)*offset,dz=Math.cos(angle)*offset;
      const end=[dx,floorAt(x+dx,z+dz)-root.position.y+.6,dz];
      beam(line,steel,start,end,1.4);start=end;
    }
    batch(line);batch(structures);
    const compact=group(root);
    cylinder(compact,steel,0,1.4,0,16,3);
    cylinder(compact,white,0,4,0,8,4);
    cylinder(compact,lamp,0,6,0,7.9,.38);
    const lod=new T.LOD();
    lod.addLevel(structures,0);
    lod.addLevel(compact,165);
    root.add(lod);
    const site=register(root,`District ${index+1}`,()=>`Online since sol ${built}\nGrid load: 2 kWh per sol · Sector ${branch+1}`,17);
    districts.push({site,built});
  }
  for(const x of [-3,3])for(const z of [-3,3]){
    box(scaffold,gold,x,2,z,.23,4,.23);
    box(scaffold,steel,x,4,0,.18,.18,6);
    box(scaffold,steel,0,4,z,6,.18,.18);
  }
  box(scaffold,black,0,.1,0,7,.2,7);
  batch(scaffold);
  const strip=$('history-strip'),scrub=$('site-sol');
  strip.hidden=true;
  $('history-view').setAttribute('aria-pressed','false');
  function history(){
    strip.hidden=!strip.hidden;
    $('history-view').setAttribute('aria-pressed',!strip.hidden);
    if(!strip.hidden){
      if(running)stopSimulationClock('▶ RESUME');
      home();
      scrub.max=state.sol;scrub.value=state.sol;
      scrub.focus();
    }
  }
  function expand(){
    if(!strip.hidden&&running)history();
    const viewing=strip.hidden?state.sol:Number(scrub.value);
    const connected=Array.isArray(state.districts)?state.districts:[];
    while(districts.length<Math.min(connected.length,48)){
      buildDistrict(districts.length,connected[districts.length].built);
    }
    for(const {site,built} of districts){
      site.root.visible=strip.hidden||built<=viewing;
      picker.options[site.root.userData.siteIndex+1].disabled=!site.root.visible;
      if(selected===site&&!site.root.visible)select(null);
    }
    while(additions.length<Math.min(state.modules.length,lots.length)){
      const index=additions.length,mod=state.modules[index],[x,z]=lots[index];
      const root=group(scene,x,0,z);
      const builders=new Map([['solar_farm',solar],['isru_plant',processor],['greenhouse_dome',garden],
        ['water_extractor',processor],['comms_array',tower]]);
      if(builders.has(mod.type))builders.get(mod.type)(root,mod.built);
      else prefab(root,String(mod.type));
      const name=String(mod.type).replaceAll('_',' ');
      const site=register(root,`${index+7} / ${name}`,()=>`Commissioned on sol ${mod.built}`,5.7);
      additions.push(site);
      site.built=mod.built;
      site.roads=[walkway(x,z+5,x,z+7),walkway(x,z+7,0,z+7,1.4)];
    }
    for(const site of additions){
      site.root.visible=strip.hidden||site.built<=viewing;
      site.roads.forEach(road=>road.visible=site.root.visible);
      picker.options[site.root.userData.siteIndex+1].disabled=!site.root.visible;
      if(selected===site&&!site.root.visible)select(null);
    }
    const lot=lots[additions.length];
    scaffold.visible=!!(state.building&&lot&&strip.hidden);
    if(scaffold.visible){
      scaffold.position.set(lot[0],0,lot[1]);
      scaffold.scale.y=clamp(1-state.building.remaining/20,.1,1);
    }
    const strikes=Array.isArray(state.surfaceImpacts)?state.surfaceImpacts:[];
    while(impacts.length<Math.min(strikes.length,64)){
      const sol=strikes[impacts.length],a=Number(sol)*2.4;
      if(!Number.isFinite(a))break;
      const crater=group(scene,34*Math.sin(a),0,34*Math.cos(a));
      cylinder(crater,0x422c26,0,.025,0,2.45,.05);
      part(crater,new T.TorusGeometry(2.4,.36,6,20),0x754130,0,.03,0,1,1,1).rotation.x=pi/2;
      for(let j=0;j<10;j++)sphere(crater,0x56372c,random()*7-3.5,.1,random()*7-3.5,random()*.43);
      batch(crater);
      impacts.push(crater);
    }
    impacts.forEach((crater,i)=>crater.visible=strikes[i]<=viewing);
    tracks.visible=strip.hidden;
    if(!strip.hidden){
      const count=additions.filter(site=>site.root.visible).length;
      const text=`Sol ${viewing} · ${count} extensions · ${impacts.filter(c=>c.visible).length} impacts`+
        (districts.length?` · ${districts.filter(d=>d.site.root.visible).length} districts`:'');
      const output=strip.querySelector('output');
      if(output.textContent!==text)output.textContent=text;
    }
  }
  const raw='https://raw.githubusercontent.com/kody-w/mars-barn-opus/8a1e88f26248484c8a8eecb672d02705d4afe720/docs/models/';
  async function fetchModel(name){
    const options={signal:abort.signal};
    if(location.protocol!=='file:'){
      const local=await fetch(`models/${name}.glb`,options).catch(()=>null);
      if(local?.ok)return local;
    }
    return fetch(`${raw}${name}.glb`,options);
  }
  async function loadModel(name){
    const [{GLTFLoader},response]=await Promise.all([
      import('https://esm.sh/three@0.160.0/examples/jsm/loaders/GLTFLoader.js'),
      fetchModel(name)
    ]);
    if(!response.ok)throw new Error(`${name}: ${response.status}`);
    const asset=await new GLTFLoader().parseAsync(await response.arrayBuffer(),'');
    const joints=new Map();
    asset.scene.traverse(m=>{
      if(!m.isMesh)return;
      const joint=m.name.split('_')[0];
      if(!joints.has(joint))joints.set(joint,[]);
      // Rebind to the viewer's own Three instance; share buffers between copies.
      const material=new T.MeshStandardMaterial().copy(m.material);
      const mesh=new T.Mesh(new T.BufferGeometry().copy(m.geometry),material);
      mesh.castShadow=mesh.receiveShadow=true;
      mesh.material.envMapIntensity=.76;
      detailMaterials.add(mesh.material);
      joints.get(joint).push(mesh);
    });
    return joints;
  }
  function streamDetails(){
    for(const item of upgrades){
      const {name,root,bind}=item;
      const close=camera.position.distanceTo(root.position)<item.range;
      if(close&&!item.started){
        item.started=true;
        if(!requests.has(name))requests.set(name,loadModel(name));
        requests.get(name).then(joints=>{
          if(abort.signal.aborted)return;
          if(!Object.keys(bind).every(key=>joints.has(key)))throw new Error(`Incomplete ${name}`);
          for(const [key,pivots] of Object.entries(bind)){
            const meshes=joints.get(key);
            for(const pivot of pivots){
              const detail=group(pivot);
              for(const mesh of meshes)detail.add(mesh.clone());
              item.details.push(detail);
            }
          }
          for(const mesh of item.fallback)mesh.visible=false;
          root.userData.model=name;
        }).catch(error=>{
          if(!abort.signal.aborted)console.warn('Using local geometry:',error.message);
        });
      }
      if(item.details.length){
        for(const group of item.details)group.visible=close;
        for(const mesh of item.fallback)mesh.visible=!close;
      }
    }
  }
  function actor(member,index){
    const robot=isRobotCrewMember(member);
    const mesh=group(scene,(index%5)*1.65-3,0,9+Math.floor(index/5)*2);
    mesh.name=`crew:${member.name}`;
    const legs=[],arms=[],wheels=[];
    if(robot){
      box(mesh,steel,0,.51,0,1.25,.34,1.97);
      box(mesh,white,0,.84,0,1.19,.35,1.56);
      box(mesh,rust,0,1.06,-.41,1,.16,.62);
      cylinder(mesh,black,0,1.33,.51,.085,.8);
      box(mesh,white,0,1.75,.51,.53,.25,.29);
      for(const side of [-1,1]){
        sphere(mesh,black,.14*side,1.75,.67,.082);
        for(let j=-1;j<=1;j++){
          const wheel=group(mesh,.78*side,.32,j*.78);
          cylinder(wheel,black,0,0,0,.32,.28).rotation.z=pi/2;
          cylinder(wheel,steel,.15*side,0,0,.21,.034).rotation.z=pi/2;
          box(wheel,gold,.18*side,0,0,.04,.32,.054);
          wheels.push(wheel);
        }
      }
    }else{
      box(mesh,white,0,1.09,0,.52,.66,.39);
      box(mesh,steel,0,1.1,-.28,.5,.76,.26);
      box(mesh,rust,0,1.25,.21,.51,.13,.046);
      sphere(mesh,white,0,1.65,0,.29);
      part(mesh,ball,0x36261b,0,1.67,.13,.259,.19,.21);
      for(const s of [-1,1]){
        const leg=group(mesh,s*.16,.83,0),arm=group(mesh,s*.37,1.33,0);
        cylinder(leg,white,0,-.35,0,.135,.73);
        box(leg,black,0,-.72,.05,.25,.2,.4);
        cylinder(arm,white,0,-.28,0,.112,.58);
        sphere(arm,steel,0,-.61,0,.12);
        legs.push(leg);arms.push(arm);
      }
      box(arms[1],gold,0,-.71,0,.16,.21,.38);
    }
    const bind=robot?{body:[mesh],wheel:wheels}:{body:[mesh],leg0:[legs[0]],leg1:[legs[1]],arm0:[arms[0]],arm1:[arms[1]]};
    const fallback=Object.values(bind).flat().flatMap(p=>p.children.filter(c=>c.isMesh));
    upgrades.push({name:robot?'survey-rover':'eva-suit',root:mesh,bind,fallback,range:26,details:[]});
    contact(mesh,0,0,robot?2.9:1.04,robot?3.2:1.2);
    const light=sphere(mesh,lamp,0,robot?1.74:1.92,robot?.67:.15,.029);
    light.material=lamp.clone();
    const agent={mesh,member,crewName:member.name,light,robot,index,legs,arms,wheels,route:[],job:'Arrival',steps:0};
    if(robot)robots.push(agent);else crewFigures.push(agent);
    const site=register(mesh,member.name,()=>{
      const chat=member.lastConversation;
      const memory=chat?`\nSol ${chat.sol} with ${chat.partner} · ${chat.text}`:'';
      return `${member.role} · ${Math.round(member.hp)} HP · ${member.st}\n${agent.job}\n${agent.previous||''}${memory}`;
    });
    site.agent=agent;
    return agent;
  }
  const actors=state.crew.map(actor);
  // Shortest paths across a one-metre service grid. Buildings are obstacles;
  // the pad and the airlock approach are traversable.
  function route(position,x,z){
    const id=(a,b)=>(b+46)*93+a+46;
    const start=id(Math.round(position.x),Math.round(position.z)),end=id(x,z);
    const prior=new Int32Array(93*93).fill(-1);
    const queue=[start];
    prior[start]=start;
    for(let i=0;i<queue.length&&prior[end]<0;i++){
      const n=queue[i];
      for(const next of [n-93,n+93,n-1,n+1]){
        if(prior[next]!==-1)continue;
        const a=next%93-46,b=Math.floor(next/93)-46;
        if(Math.abs(a)>44||Math.abs(b)>44)continue;
        if(sites.some(s=>s.radius&&(a-s.root.position.x)**2+(b-s.root.position.z)**2<s.radius**2))continue;
        prior[next]=n;queue.push(next);
      }
    }
    const path=[];
    if(prior[end]>=0)for(let n=end;n!==start;n=prior[n])path.push(vec(n%93-46,0,Math.floor(n/93)-46));
    return path;
  }
  function assign(a){
    const {member,index,robot}=a;
    const shift=(Math.floor(state.sol/6)+index)%4;
    const berth=[index%5-2,8+Math.floor(index/5)];
    if(member.hp<40||/rest|indoor|damaged/i.test(member.st))return ['Recovery',...berth];
    if(storm&&!robot||state.events.some(e=>e.type==='solar_flare'))return ['Shelter at habitat',...berth];
    if(robot&&state.power<PCRIT)return ['Charging',6,7];
    if(state.i_eff<.65&&(robot||member.role==='ENGR'))return ['Service oxygen intake',10,-2];
    if(state.s_eff<.6&&robot)return ['Clear solar cells',-11,13];
    if(scaffold.visible&&shift===0)return ['Assembly shift',scaffold.position.x,scaffold.position.z+6];
    if(!robot&&(marsWeather.lmst<6||marsWeather.lmst>20))return ['Off shift',...berth];
    return [
      ['Inspect arrays',-11,13],['Check water feed',10,-2],
      robot?['Transfer cargo',20,3]:['Tend crops',-11,8],
      robot?['Relay diagnostics',-16,-10]:['Habitat watch',...berth]
    ][shift];
  }
  const tracks=new T.InstancedMesh(cube,paint(lunar?0x444444:0x6b422f),1400);
  tracks.count=0;tracks.frustumCulled=false;scene.add(tracks);
  let trackIndex=0;
  function move(a,dt){
    const {mesh,member,robot}=a;
    mesh.visible=strip.hidden&&member.alive&&(!landingShip||landingShipData.crewDeployed);
    if(!mesh.visible||cameraPOV?.target===mesh)return;
    const [job,x,z]=assign(a);
    if(job!==a.job||a.destination!==`${x}:${z}`||a.network!==additions.length){
      a.network=additions.length;
      if(a.job!=='Arrival')a.previous=`Previous: ${a.job}`;
      a.job=job;a.destination=`${x}:${z}`;
      a.route=route(mesh.position,x,z);
    }
    const goal=a.route.at(-1);
    const step=dt*(robot?2.6:1.45);
    if(goal&&step){
      const delta=goal.clone().sub(mesh.position);
      const distance=Math.min(step,delta.length());
      mesh.rotation.y=Math.atan2(delta.x,delta.z);
      mesh.position.addScaledVector(delta.normalize(),distance);
      a.steps+=distance;
      if(mesh.position.distanceToSquared(goal)<.001)a.route.pop();
      if(robot&&a.steps-(a.lastTrack||0)>.42){
        for(const side of [-1,1]){
          transform.rotation.set(0,mesh.rotation.y,0);
          transform.position.copy(mesh.position);
          transform.translateX(side*.78);
          transform.position.y=.03;
          transform.scale.set(.24,.012,.17);
          transform.updateMatrix();
          tracks.setMatrixAt(trackIndex++%1400,transform.matrix);
        }
        tracks.count=Math.min(trackIndex,1400);tracks.instanceMatrix.needsUpdate=true;
        a.lastTrack=a.steps;
      }
    }
    a.wheels.forEach(w=>w.rotation.x=a.steps/.32);
    a.legs.forEach((leg,i)=>{
      leg.rotation.x=goal?Math.sin(a.steps*4+i*pi)*.46:0;
      a.arms[i].rotation.x=goal?-leg.rotation.x:job==='Off shift'?0:-.83;
    });
    a.light.material.color.set(member.hp<45?0xff4624:0xdffbff);
  }

  const map=$('surface-map'),ctx=map.getContext('2d');
  const center=vec(0,2,0),aim=center.clone(),desired=vec();
  let yaw=.46,pitch=.32,distance=45,selected=null,following=false,director=false;
  let lastShot=-10,previousZoom='',last=performance.now(),time=0,lastHud=-1;
  const ray=new T.Raycaster(),pointers=new Map();
  function select(site){
    selected=site;
    following=false;
    picker.value=site?String(sites.indexOf(site)):'';
    info.hidden=!site;
    if(site){
      info.querySelector('h3').textContent=site.name;
      info.querySelector('p').textContent=site.detail();
      info.querySelector('button').textContent=site.agent?'Follow':'Focus';
    }
  }
  function inspect(e){
    const bounds=canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2(2*(e.clientX-bounds.left)/bounds.width-1,1-2*(e.clientY-bounds.top)/bounds.height),camera);
    const hit=ray.intersectObjects(sites.filter(s=>s.root.visible).map(s=>s.root),true)[0];
    let node=hit?.object;
    while(node&&node.userData.siteIndex===undefined)node=node.parent;
    select(node?sites[node.userData.siteIndex]:null);
  }
  function manual(){
    director=false;following=false;
    $('director-view').setAttribute('aria-pressed','false');
  }
  function mode(level){
    manual();
    if(level==='module'){pitch=.2;distance=18}
    if(level==='base'){distance=45;pitch=.32}
    if(level==='crew')info.hidden=true;
    for(const [id,view] of [['home-view','base'],['drone-view','module'],['walk-view','crew']]){
      $(id).setAttribute('aria-pressed',level===view);
    }
  }
  function home(){
    if(currentZoom!=='base')setZoom('base');
    mode('base');select(null);
    yaw=.46;aim.set(0,2,0);
  }
  function focus(){
    if(!selected)return;
    if(currentZoom==='crew')setZoom('module');
    manual();
    following=!!selected.agent;
    aim.copy(selected.root.position);aim.y+=selected.agent?1:2;
    distance=selected.agent?6:Math.max(14,selected.radius*3.5);
    pitch=.27;
  }
  function visit(){
    if(!selected)return;
    setZoom('crew');
    fpsPlayer.x=selected.root.position.x;
    fpsPlayer.z=selected.root.position.z+Math.max(4,selected.radius+3);
  }
  function direct(){
    if(director){manual();return}
    if(currentZoom==='crew')setZoom('base');
    select(null);director=true;lastShot=-10;
    $('director-view').setAttribute('aria-pressed','true');
  }
  function positionCamera(dt,reduced){
    if(director&&time-lastShot>7){
      const priority=state.i_eff<.65?works:storm?array:scaffold.visible?scaffold:null;
      const visible=sites.filter(s=>s.root.visible);
      const target=priority||visible[Math.floor(time/7)%visible.length].root;
      aim.copy(target.position);aim.y+=2;
      distance=target===radio?32:19;pitch=.27;
      lastShot=time;
    }
    if(director&&!reduced)yaw+=dt*.08;
    if(following&&selected){aim.copy(selected.root.position);aim.y=1.2}
    const blend=reduced||!previousZoom?1:1-Math.exp(-dt*8);
    center.lerp(aim,blend);
    const range=distance*Math.max(1,Math.min(1.8,.92/camera.aspect));
    desired.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    desired.multiplyScalar(range).add(center);
    desired.y=Math.max(desired.y,floorAt(desired.x,desired.z)+1.5);
    camera.position.lerp(desired,blend);
    camera.lookAt(center);
    previousZoom=currentZoom;
  }
  function pan(dx,dy){
    const k=distance/canvas.clientHeight;
    aim.x=clamp(aim.x-k*(dx*Math.cos(yaw)+dy*Math.sin(yaw)),-440,440);
    aim.z=clamp(aim.z-k*(dy*Math.cos(yaw)-dx*Math.sin(yaw)),-440,440);
    aim.y=floorAt(aim.x,aim.z)+2;
  }
  on(canvas,'contextmenu',e=>e.preventDefault());
  on(canvas,'wheel',e=>{
    e.preventDefault();manual();distance=clamp(distance*Math.exp(e.deltaY*.0013),3,480);
  });
  on(canvas,'pointerdown',e=>{
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,drag:pointers.size>0});
  });
  on(canvas,'pointermove',e=>{
    const point=pointers.get(e.pointerId);
    if(!point||fpsPointerLocked)return;
    const dx=e.clientX-point.x,dy=e.clientY-point.y;
    if(!point.drag&&Math.hypot(dx,dy)<4)return;
    point.drag=true;manual();
    const other=[...pointers.values()].find(p=>p!==point);
    if(currentZoom==='crew'){
      fpsPlayer.yaw-=dx*.005;
      fpsPlayer.pitch=clamp(fpsPlayer.pitch-dy*.005,-1.42,1.42);
    }else if(other){
      other.drag=true;
      distance=clamp(distance*Math.hypot(point.x-other.x,point.y-other.y)/Math.max(1,Math.hypot(e.clientX-other.x,e.clientY-other.y)),3,480);
      pan(dx/2,dy/2);
    }else if(e.shiftKey||e.buttons===2)pan(dx,dy);
    else{yaw-=dx*.006;pitch=clamp(pitch+dy*.005,.04,1.48)}
    point.x=e.clientX;point.y=e.clientY;
  });
  on(canvas,'pointerup',e=>{
    const p=pointers.get(e.pointerId);
    if(p&&!p.drag&&currentZoom!=='crew')inspect(e);
    pointers.delete(e.pointerId);
  });
  on(canvas,'lostpointercapture',e=>pointers.delete(e.pointerId));
  on(picker,'change',()=>{select(sites[picker.value]);focus()});
  on(map,'click',e=>{
    manual();
    if(currentZoom==='crew')setZoom('base');
    const width=mapWidth();
    aim.set((e.offsetX/map.clientWidth-.5)*width,2,(e.offsetY/map.clientHeight-.5)*width);
    aim.y+=floorAt(aim.x,aim.z);
  });
  function mapWidth(){return districts.length?Math.ceil(districts.length/8)*110+52:74}
  function renderMap(){
    const scale=296/mapWidth();
    ctx.clearRect(0,0,296,296);
    ctx.strokeStyle='#ffffff21';
    for(let x=28;x<296;x+=40){
      ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,296);ctx.moveTo(0,x);ctx.lineTo(296,x);ctx.stroke();
    }
    for(const s of sites){
      if(!s.root.visible)continue;
      const p=s.root.position,w=s.agent?Math.max(1,scale):Math.max(3,s.radius*scale*.5);
      ctx.fillStyle=s===selected?'#fff':s.agent?'#72ffce':'#ff9460';
      ctx.fillRect(148+p.x*scale-w,148+p.z*scale-w,w*2,w*2);
    }
    ctx.fillStyle='#fff';ctx.font='bold 21px monospace';ctx.fillText('N',141,23);
    ctx.beginPath();ctx.arc(148+center.x*scale,148+center.z*scale,18,0,tau);ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();
  }
  const resize=new ResizeObserver(()=>{
    const {clientWidth:w,clientHeight:h}=canvas.parentElement||{};
    if(!w||!h)return;
    camera.aspect=w/h;camera.updateProjectionMatrix();
    renderer.setSize(w,h);
  });
  resize.observe(canvas.parentElement);
  function tick(reduced){
    const now=performance.now(),dt=clamp((now-last)/1000,.001,.1);
    last=now;time+=dt;
    expand();
    illuminate(reduced?0:time);
    sky.position.copy(camera.position);
    for(const a of actors)move(a,reduced?0:dt);
    const nearby=currentZoom==='crew'&&Math.hypot(fpsPlayer.x,fpsPlayer.z-6.9)<3;
    doors.forEach((door,i)=>door.position.x=T.MathUtils.damp(door.position.x,(i?1:-1)*(nearby?1.89:.7),7,dt));
    for(const {crop,built} of plants)crop.scale.y=clamp(.25+((state.sol-built+15)%40)/19,.12,1.8)*state.g_eff;
    works.userData.status.material=state.i_eff<.65?warning:lamp;
    for(const mast of masts)mast.rotation.y=state.power>PCRIT?.5:0;
    if(time-lastHud>.2){
      lastHud=time;
      streamDetails();
      renderMap();
      if(selected&&!info.hidden)info.querySelector('p').textContent=selected.detail();
    }
    return dt;
  }
  function dispose(){
    abort.abort();resize.disconnect();select(null);
    const resources=new Set([environment,...cases.values(),...paints.values()]);
    scene.traverse(obj=>{
      if(obj.geometry)resources.add(obj.geometry);
      if(obj.isInstancedMesh)resources.add(obj);
      for(const m of [obj.material].flat()){
        if(m)resources.add(m);
        if(m?.map)resources.add(m.map);
      }
    });
    resources.forEach(item=>item.dispose());
    sun.shadow.dispose();
  }
  $('ground-title').textContent=lunar?'LUNAR / 01':'JEZERO / 01';
  $('surface-time').textContent='Light: '+lightModes[lightMode];
  mode(currentZoom);
  return {robots,crewFigures,dustParticles,height:floorAt,tick,positionCamera,mode,home,focus,visit,direct,lighting,history,
    clear:()=>select(null),followed:()=>selected?.agent,dispose};
}
