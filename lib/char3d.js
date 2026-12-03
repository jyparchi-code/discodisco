/* 3D patient character: drag to rotate, tap reactions, pain posture, celebration */
(function(){
  const R={ready:false,failed:false,height:1.8};
  if(!window.T3){R.failed=true;window.Char3D=R;return;}
  const {THREE,GLTFLoader}=window.T3;
  let renderer,scene,camera,root,model,mixer,glow,glowMat,surfMat;
  let act={},bones={};const RIGS={};let MODELS={};R.kind='xbot';
  let yaw=0.35,yawV=0,homeYaw=0.35,dragging=false,idleT=0,clk=0;
  const SV={};function spr(k,x,tgt,dt,w){let v=SV[k]||0;const n=Math.max(1,Math.ceil(w*dt/0.35)),h=dt/n;for(let i=0;i<n;i++){v+=(w*w*(tgt-x)-2*w*v)*h;x+=v*h;}SV[k]=v;return x;}
  /* two cascaded springs: no instant acceleration when a target steps (motion starts/stops without a kick) */
  function spr2(k,x,tgt,dt,w){const mk=k+'#m',m=SV[mk]===undefined?x:SV[mk];const nm=spr(k+'#',m,tgt,dt,w*1.8);SV[mk]=nm;return spr(k,x,nm,dt,w*1.8);}
  let lastL=null,lastLT=0,lastLoop=false,nodT=0,shakeT=0,painW=0,flinch=0,flE=0,sadW=0,twoS=0,cheer=0,oneShot=null,mW=0,mT=0,inMot=false,runW=0,walkW=0,hurtW=0,lastAttT=0;
  const v1=new THREE.Vector3(),v2=new THREE.Vector3();
  const ray=new THREE.Raycaster();
  const TINT={yoga:0xf0b8c4,hyrox:0x8fb4e8,tennis:0xc8b6f0,hero:0xc9ced6,run:0xf08a7a};

  function glowTex(){
    const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
    const gr=g.createRadialGradient(64,64,2,64,64,64);
    gr.addColorStop(0,'rgba(255,120,120,1)');gr.addColorStop(0.3,'rgba(255,40,70,0.65)');gr.addColorStop(1,'rgba(255,0,40,0)');
    g.fillStyle=gr;g.fillRect(0,0,128,128);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
  }

  /* ---------- aim-based procedural posing (model space: +Z forward, +Y up, +X = character's left) ---------- */
  const qA=new THREE.Quaternion(),qB=new THREE.Quaternion(),qP=new THREE.Quaternion(),qI=new THREE.Quaternion(),pA=new THREE.Vector3(),pB=new THREE.Vector3(),dC=new THREE.Vector3(),dT=new THREE.Vector3(),UP=new THREE.Vector3(0,1,0),vM=new THREE.Vector3(),vF=new THREE.Vector3(),qS=new THREE.Quaternion();
  const CH={Hips:'Spine',Spine:'Spine1',Spine1:'Spine2',Spine2:'Neck',Neck:'Head',LeftUpLeg:'LeftLeg',LeftLeg:'LeftFoot',RightUpLeg:'RightLeg',RightLeg:'RightFoot',LeftArm:'LeftForeArm',LeftForeArm:'LeftHand',RightArm:'RightForeArm',RightForeArm:'RightHand',LeftFoot:'LeftToeBase',RightFoot:'RightToeBase',LeftHand:'LeftHandMiddle1',RightHand:'RightHandMiddle1',Head:'HeadTop_End'};
  const ORDER=['Hips','Spine','Spine1','Spine2','Neck','Head','LeftUpLeg','RightUpLeg','LeftLeg','RightLeg','LeftFoot','RightFoot','LeftArm','RightArm','LeftForeArm','RightForeArm','LeftHand','RightHand'];
  const aimV=new THREE.Vector3();
  function aim(bn,dir,w){if(w<=0.001||!bones[bn])return;model.getWorldQuaternion(qB);aimV.set(dir[0],dir[1],dir[2]).applyQuaternion(qB);aimW(bn,aimV,w);}
  function aimW(bn,dirW,w,cn){
    const b=bones[bn],c=bones[cn||CH[bn]];if(!b||!c||w<=0.001)return;
    c.updateWorldMatrix(true,false);b.getWorldPosition(pA);c.getWorldPosition(pB);dC.subVectors(pB,pA);if(dC.lengthSq()<1e-8)return;dC.normalize();
    model.getWorldQuaternion(qB);dT.copy(dirW);if(dT.lengthSq()<1e-10)return;dT.normalize();
    const dd=dC.dot(dT);
    if(dd>-0.25){qA.setFromUnitVectors(dC,dT);if(w<1){qI.identity();qI.slerp(qA,w);qA.copy(qI);}}
    else{/* near-opposite: route through the front so the swing axis can't flip frame to frame */
      vF.set(0,0,1).applyQuaternion(qB);vF.addScaledVector(dC,-vF.dot(dC));vM.set(0,-1,0).applyQuaternion(qB);vM.addScaledVector(dC,-vM.dot(dC));vF.addScaledVector(vM,0.35);
      const s=Math.min(1,(-0.25-dd)/0.5)*1.6;vM.copy(dC).add(dT).addScaledVector(vF,s).normalize();
      qA.setFromUnitVectors(dC,vM);qS.setFromUnitVectors(vM,dT);
      if(w>=1)qA.premultiply(qS);else if(w<=0.5){qI.identity();qI.slerp(qA,w*2);qA.copy(qI);}else{qI.identity();qI.slerp(qS,w*2-1);qA.premultiply(qI);}}
    b.parent.getWorldQuaternion(qP);const inv=qP.clone().invert();b.quaternion.premultiply(inv.multiply(qA).multiply(qP));
  }
  function turn(bn,ang,w){const b=bones[bn];if(!b||!ang)return;b.updateWorldMatrix(true,false);qA.setFromAxisAngle(UP,ang*w);b.parent.getWorldQuaternion(qP);const inv=qP.clone().invert();b.quaternion.premultiply(inv.multiply(qA).multiply(qP));}
  const M=(a)=>[-a[0],a[1],a[2]];
  function sym(o){const r={};for(const k in o){r[k]=o[k];if(k.startsWith('Left')&&!o['Right'+k.slice(4)])r['Right'+k.slice(4)]=M(o[k]);}return r;}
  const P={
    kneel:sym({Spine:[0,1,0.05],LeftUpLeg:[0.06,-1,0.05],LeftLeg:[0,-0.05,-1],LeftFoot:[0,-0.2,-1],LeftArm:[0.15,-1,0.1],LeftForeArm:[0.05,-1,0.2]}),
    table:sym({Hips:[0,0.05,1],Spine:[0,0.05,1],Spine1:[0,0,1],Spine2:[0,0,1],Neck:[0,-0.3,1],LeftUpLeg:[0.05,-1,0],LeftLeg:[0,0.02,-1],LeftFoot:[0,-0.2,-1],LeftArm:[0.05,-1,0.08],LeftForeArm:[0,-1,0.06],LeftHand:[0,-0.08,1]}),
    cat:sym({Hips:[0,0.32,1],Spine:[0,0.62,1],Spine1:[0,0.05,1],Spine2:[0,-0.62,1],Neck:[0,-1,0.12],LeftUpLeg:[0.05,-1,0],LeftLeg:[0,0.02,-1],LeftFoot:[0,-0.2,-1],LeftArm:[0.05,-1,0.08],LeftForeArm:[0,-1,0.06],LeftHand:[0,-0.08,1]}),
    cow:sym({Hips:[0,-0.18,1],Spine:[0,-0.5,1],Spine1:[0,-0.15,1],Spine2:[0,0.5,1],Neck:[0,1,-0.05],LeftUpLeg:[0.05,-1,0],LeftLeg:[0,0.02,-1],LeftFoot:[0,-0.2,-1],LeftArm:[0.05,-1,0.08],LeftForeArm:[0,-1,0.06],LeftHand:[0,-0.08,1]}),
    wbHold:sym({LeftArm:[0.18,-0.55,0.8],LeftForeArm:[-0.3,0.6,0.75]}),
    wbSquat:sym({Spine:[0,1,0.5],Spine1:[0,1,0.25],LeftUpLeg:[0.18,-0.2,1],LeftLeg:[0.05,-1,-0.2],LeftArm:[0.18,-0.55,0.8],LeftForeArm:[-0.3,0.6,0.75]}),
    wbDrive:sym({Spine:[0,1,0.18],LeftUpLeg:[0.1,-0.8,0.55],LeftLeg:[0.02,-1,-0.05],LeftArm:[0.15,0.25,0.9],LeftForeArm:[-0.15,1,0.35]}),
    wbThrow:sym({Spine:[0,1,-0.05],LeftUpLeg:[0.06,-1,0.02],LeftLeg:[0,-1,0.02],LeftFoot:[0,-0.7,0.5],LeftArm:[0.15,1,0.12],LeftForeArm:[0.05,1,0.12]}),
    tnReady:{Spine:[0,1,0.22],LeftUpLeg:[0.15,-0.95,0.25],RightUpLeg:[-0.15,-0.95,0.25],LeftLeg:[0,-1,-0.12],RightLeg:[0,-1,-0.12],RightArm:[-0.25,-0.55,0.7],RightForeArm:[-0.05,-0.05,1],LeftArm:[0.2,-0.55,0.7],LeftForeArm:[-0.3,0,1]},
    tnBack:{Spine:[0,1,0.28],_turn:-0.8,_via:{RightForeArm:[-1,0.3,0.1]},LeftUpLeg:[0.18,-0.9,0.3],RightUpLeg:[-0.15,-0.95,0.12],LeftLeg:[0,-1,-0.2],RightLeg:[0,-1,-0.15],RightArm:[-0.8,-0.35,-0.5],RightForeArm:[-0.35,0.6,-0.7],LeftArm:[-0.15,-0.15,1],LeftForeArm:[-0.35,0.05,1]},
    tnHit:{Spine:[0,1,0.22],_turn:-0.1,_via:{RightForeArm:[-1,-0.15,0.15]},LeftUpLeg:[0.15,-0.95,0.25],RightUpLeg:[-0.15,-0.95,0.25],LeftLeg:[0,-1,-0.12],RightLeg:[0,-1,-0.12],RightArm:[-0.8,-0.35,0.5],RightForeArm:[-0.35,-0.1,1],LeftArm:[0.45,-0.5,0.5],LeftForeArm:[0.3,-0.2,0.9]},
    tnFollow:{Spine:[0,1,0.15],_turn:0.75,LeftUpLeg:[0.15,-0.95,0.2],RightUpLeg:[-0.15,-0.95,0.2],LeftLeg:[0,-1,-0.1],RightLeg:[0,-1,-0.1],RightArm:[0.45,0.5,0.75],RightForeArm:[0.55,0.8,0.25],LeftArm:[0.6,-0.5,0.2],LeftForeArm:[0.2,-0.2,0.9]},
    swGuard:{_two:1,Spine:[0,1,0.12],LeftUpLeg:[0.18,-0.95,0.25],RightUpLeg:[-0.18,-0.95,0.1],LeftLeg:[0,-1,-0.1],RightLeg:[0,-1,-0.1],RightArm:[-0.12,-0.55,0.85],RightForeArm:[0.12,0.75,0.75],LeftArm:[0.12,-0.55,0.85],LeftForeArm:[-0.12,0.75,0.75]},
    swRaise:{_two:1,Spine:[0,1,-0.08],LeftUpLeg:[0.15,-1,0.1],RightUpLeg:[-0.15,-1,0.1],RightArm:[-0.12,1,0.05],RightForeArm:[0.02,0.45,-0.9],LeftArm:[0.12,1,0.05],LeftForeArm:[-0.02,0.45,-0.9]},
    swSlash:{_two:1,Spine:[0,1,0.6],Spine1:[0,1,0.3],RightUpLeg:[-0.1,-0.45,0.9],RightLeg:[0,-1,0.15],LeftUpLeg:[0.1,-0.85,-0.5],LeftLeg:[0,-0.55,-0.85],RightArm:[-0.05,-0.5,1],RightForeArm:[0.02,-0.7,1],LeftArm:[0.05,-0.5,1],LeftForeArm:[-0.02,-0.7,1]},
    swWin:{Spine:[0,1,-0.05],RightArm:[-0.12,1,0.08],RightForeArm:[0,1,0.05],LeftArm:[0.5,-0.2,0.5],LeftForeArm:[0.1,0.9,0.3]},
    win:sym({Spine:[0,1,-0.05],LeftArm:[0.35,1,0.1],LeftForeArm:[0.1,1,0.05]}),
    hurtL:{Spine:[0,1,0.45],Spine2:[0,1,0.3],Neck:[0,0.7,0.7],LeftArm:[0.35,-0.55,-0.6],LeftForeArm:[-0.6,0.15,-0.6],LeftHand:[-1,-0.15,-0.05]},
    stand:{},
    slump:{Spine:[0,1,0.3],Spine1:[0,1,0.22],Spine2:[0,1,0.22],Neck:[0,0.75,0.5],LeftArm:[0.16,-1,0.12],RightArm:[-0.16,-1,0.12],LeftForeArm:[0.05,-1,0.2],RightForeArm:[-0.05,-1,0.2]},
    nod:{Neck:[0,0.35,1]},
    fold:sym({Spine:[0,0.75,1],Spine1:[0,0.2,1],Spine2:[0,-0.2,1],Neck:[0,-0.6,1],LeftArm:[0.12,-1,0.35],LeftForeArm:[0.02,-1,0.2]})
  };
  /* motion: list of [time, poseName, ground?] ; loop period = last time */
  const HEADP=new Set([P.table,P.cat,P.cow,P.nod]);
  const MOT={
    yoga:{intro:[[0,'stand'],[0.55,'kneel'],[1.15,'table']],loop:[[0,'table'],[0.9,'cat'],[1.9,'cat'],[2.8,'table'],[3.7,'cow'],[4.7,'cow'],[5.6,'table']],att:[[0,'stand'],[1,'fold'],[2,'stand']],face:1.35,ground:'all'},
    hyrox:{loop:[[0,'wbSquat'],[0.32,'wbDrive'],[0.5,'wbThrow'],[1.15,'wbThrow'],[1.4,'wbHold'],[1.75,'wbSquat']],att:[[0,'wbHold'],[1,'wbSquat'],[2,'wbHold']],face:0.85,ground:'feet',ball:[0.5,1.38]},
    tennis:{loop:[[0,'tnReady'],[0.45,'tnBack'],[0.7,'tnBack'],[0.88,'tnHit'],[1.08,'tnFollow'],[1.35,'tnFollow'],[1.75,'tnReady']],att:[[0,'tnReady'],[0.7,'tnBack'],[1.1,'tnHit'],[2,'tnReady']],face:0.95,ground:'feet',hit:0.88},
    hero:{loop:[[0,'swGuard'],[0.5,'swRaise'],[0.92,'swRaise'],[1.16,'swSlash'],[1.9,'swSlash'],[2.4,'swWin'],[3.4,'swWin'],[3.9,'swGuard'],[4.3,'swGuard']],att:[[0,'swGuard'],[1,'swRaise'],[2,'swGuard']],face:0.9,ground:'feet',hit:1.16},
    run:{face:1.3}
  };
  function evalMot(list,t,loop){const L=list[list.length-1][0];if(loop)t=t%L;else t=Math.min(t,L);let i=0;while(i<list.length-1&&list[i+1][0]<=t)i++;const a=list[i],b=list[Math.min(i+1,list.length-1)];const span=b[0]-a[0],k=span>0?(t-a[0])/span:0;const e=k*k*(3-2*k);return[P[a[1]],P[b[1]],e];}
  /* constant-speed spherical blend between two key directions; near-opposite keys arc over the top instead of collapsing through zero */
  function nz(a){const l=Math.hypot(a[0],a[1],a[2])||1;return[a[0]/l,a[1]/l,a[2]/l];}
  function sl(u,v,t){const c=Math.max(-1,Math.min(1,u[0]*v[0]+u[1]*v[1]+u[2]*v[2])),th=Math.acos(c);if(th<1e-4)return[u[0]+(v[0]-u[0])*t,u[1]+(v[1]-u[1])*t,u[2]+(v[2]-u[2])*t];const s=Math.sin(th),p=Math.sin((1-t)*th)/s,q=Math.sin(t*th)/s;return[u[0]*p+v[0]*q,u[1]*p+v[1]*q,u[2]*p+v[2]*q];}
  const ang=(u,v)=>Math.acos(Math.max(-1,Math.min(1,u[0]*v[0]+u[1]*v[1]+u[2]*v[2])));
  function dirMix(a,b,k,via){const u=nz(a),v=nz(b),dd=u[0]*v[0]+u[1]*v[1]+u[2]*v[2];
    if(dd>-0.3&&!via)return sl(u,v,k);
    const lam=Math.min(1,(-0.3-dd)/0.5)*1.2,m=via?nz(via):nz([u[0]+v[0],u[1]+v[1]+lam,u[2]+v[2]]),t1=ang(u,m),t2=ang(m,v),s=k*(t1+t2);
    return s<=t1?sl(u,m,t1>0?s/t1:1):sl(m,v,t2>0?(s-t1)/t2:1);}
  function applyBlend(pa,pb,k,w){
    const tA=pa._turn||0,tB=pb._turn||0;
    for(const bn of ORDER){
      if(bn==='Spine1'&&(tA||tB))turn('Spine',(tA*(1-k)+tB*k),w);
      const a=pa[bn],b=pb[bn];if(!a&&!b)continue;
      let d,ww=w;
      if(a&&b)d=a===b||k<=0?a:k>=1?b:dirMix(a,b,k,(pb._via&&pb._via[bn])||(pa._viaOut&&pa._viaOut[bn]));
      else if(a){d=a;ww=w*(1-k);}else{d=b;ww=w*k;}
      if(bn==='Neck'&&R.kind==='meshy'){if(!(HEADP.has(pa)||HEADP.has(pb)))continue;aim('Head',d,ww);}else aim(bn,d,ww);
    }
  }
  /* keep the chest square to the pelvis (plus any intended turn) — direction-only spine aims would otherwise let the torso spin on its own axis */
  function untwist(w,want){if(w<0.01||!bones.Spine1)return;
    const P=n=>bones[n].getWorldPosition(new THREE.Vector3()),mid=(a,b)=>P(a).add(P(b)).multiplyScalar(0.5);
    const a=mid('LeftArm','RightArm').sub(mid('LeftUpLeg','RightUpLeg')).normalize(),hl=P('LeftUpLeg').sub(P('RightUpLeg')),sl=P('LeftArm').sub(P('RightArm'));
    hl.addScaledVector(a,-hl.dot(a));sl.addScaledVector(a,-sl.dot(a));if(hl.lengthSq()<1e-6||sl.lengthSq()<1e-6)return;hl.normalize();sl.normalize();
    const cx=new THREE.Vector3().crossVectors(hl,sl),cur=Math.atan2(cx.dot(a),hl.dot(sl));let d=want-cur;d=Math.atan2(Math.sin(d),Math.cos(d));
    rotW('Spine1',a,d*w*0.5);rotW('Spine2',a,d*w*0.5);}
  function groundKH(){model.updateMatrixWorld(true);let mn=1e9;for(const n of ['LeftLeg','RightLeg','LeftHand','RightHand']){const b=bones[n];if(!b)continue;b.getWorldPosition(pA);mn=Math.min(mn,pA.y);}return mn<1e8?mn:0;}
  function ground(mode){
    model.updateMatrixWorld(true);let mn=1e9;const names=mode==='all'?['LeftLeg','RightLeg','LeftHand','RightHand','LeftToeBase','RightToeBase','LeftFoot','RightFoot']:['LeftToeBase','RightToeBase','LeftFoot','RightFoot'];
    for(const n of names){const b=bones[n];if(!b)continue;b.getWorldPosition(pA);mn=Math.min(mn,pA.y);}
    return mn<1e8?mn:0;
  }

  /* ---------- pain body language: hands really touch the low back / buttock / thigh (2-bone IK), antalgic lean, offloaded leg, sciatic episodes ---------- */
  const PSIDE={yoga:1,hyrox:-1,tennis:1,hero:1,run:-1};   /* painful side, +1 = character's left */
  const FREE_R={hero:false};                               /* hero's right hand keeps the sword */
  const bU=new THREE.Vector3(),bL=new THREE.Vector3(),bF=new THREE.Vector3(),k1=new THREE.Vector3(),k2=new THREE.Vector3(),k3=new THREE.Vector3(),k4=new THREE.Vector3();
  const iS=new THREE.Vector3(),iM=new THREE.Vector3(),iE=new THREE.Vector3(),iT=new THREE.Vector3(),iD=new THREE.Vector3(),iP=new THREE.Vector3(),iQ=new THREE.Vector3(),iM2=new THREE.Vector3();
  const qW=new THREE.Quaternion(),qW2=new THREE.Quaternion(),qW3=new THREE.Quaternion();
  const sm=(x,a,b)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
  function bodyFrame(){const B=bones;B.Hips.getWorldPosition(k1);B.Spine2.getWorldPosition(k2);bU.subVectors(k2,k1).normalize();
    B.LeftUpLeg.getWorldPosition(k1);B.RightUpLeg.getWorldPosition(k2);bL.subVectors(k1,k2);bL.addScaledVector(bU,-bL.dot(bU)).normalize();bF.crossVectors(bL,bU).normalize();}
  function rotW(bn,axis,ang){const b=bones[bn];if(!b||!ang)return;qW.setFromAxisAngle(axis,ang);b.parent.getWorldQuaternion(qW2);qW3.copy(qW2).invert();b.quaternion.premultiply(qW3.multiply(qW).multiply(qW2));}
  function setWorldQuat(b,q,w){b.parent.getWorldQuaternion(qW2);qW3.copy(qW2).invert().multiply(q);if(w>=1)b.quaternion.copy(qW3);else b.quaternion.slerp(qW3,w);}
  function moveHipsW(v){const h=bones.Hips;h.getWorldPosition(k1);k1.add(v);h.parent.worldToLocal(k1);h.position.copy(k1);}
  /* two-bone IK; w blends both the target and the elbow plane from the current pose, so w→0 changes nothing */
  function ik2(ub,lb,eb,T,pole,w){
    const U=bones[ub],Lb=bones[lb],E=bones[eb];if(!U||!Lb||!E||w<=0.002)return;
    E.updateWorldMatrix(true,false);U.getWorldPosition(iS);Lb.getWorldPosition(iM);E.getWorldPosition(iE);
    const a=iS.distanceTo(iM),b=iM.distanceTo(iE);iT.lerpVectors(iE,T,Math.min(1,w));
    iD.subVectors(iT,iS);let d=iD.length();if(d<1e-5)return;iD.divideScalar(d);
    iP.subVectors(iM,iS);iP.addScaledVector(iD,-iP.dot(iD));iQ.copy(pole);iQ.addScaledVector(iD,-iQ.dot(iD));
    if(iQ.lengthSq()<1e-8)iQ.copy(iP);iQ.normalize();if(iP.lengthSq()<1e-8)iP.copy(iQ);else iP.normalize();
    iP.lerp(iQ,Math.min(1,w));if(iP.lengthSq()<1e-4)iP.copy(iQ);iP.normalize();
    d=Math.min(Math.max(d,Math.abs(a-b)+1e-3),(a+b)*0.998);
    const ca=(a*a+d*d-b*b)/(2*a*d),sa=Math.sqrt(Math.max(0,1-ca*ca));
    iM2.copy(iS).addScaledVector(iD,a*ca).addScaledVector(iP,a*sa);
    k4.subVectors(iM2,iS);aimW(ub,k4,1,lb);
    Lb.getWorldPosition(iM);k4.copy(iS).addScaledVector(iD,d).sub(iM);aimW(lb,k4,1,eb);
  }
  /* palm faces the body: twist the hand about its finger axis */
  function palmTo(S,nOut,w){const h=bones[S+'Hand'],ix=bones[S+'HandIndex1'],pk=bones[S+'HandPinky1'],md=bones[S+'HandMiddle1'];if(!h||!ix||!pk||!md||w<=0.002)return;
    h.getWorldPosition(k1);md.getWorldPosition(k2);const f=k2.sub(k1).normalize();ix.getWorldPosition(k3);pk.getWorldPosition(k4);const A=k3.sub(k4);A.addScaledVector(f,-A.dot(f));if(A.lengthSq()<1e-8)return;A.normalize();
    iQ.copy(nOut).negate();if(S==='Left')iP.crossVectors(iQ,f);else iP.crossVectors(f,iQ);iP.addScaledVector(f,-iP.dot(f));if(iP.lengthSq()<1e-8)return;iP.normalize();
    iD.crossVectors(A,iP);const ang=Math.atan2(iD.dot(f),A.dot(iP));const fx=f.clone();rotW(S+'Hand',fx,ang*w);}
  /* surface anchors measured once per model on the real mesh, then carried by their bone */
  function buildAnchors(){
    let mesh=null;model.traverse(o=>{if(o.isSkinnedMesh&&(!mesh||o.geometry.attributes.position.count>mesh.geometry.attributes.position.count))mesh=o;});if(!mesh)return null;
    model.updateMatrixWorld(true);mesh.skeleton.update();
    const g=mesh.geometry,n=g.attributes.position.count,SI=g.attributes.skinIndex,SW=g.attributes.skinWeight,names=mesh.skeleton.bones.map(b=>b.name.replace(/^mixamorig:?/,''));
    const bad=names.map(nm=>/Arm|Hand|Head|Neck|headfront/.test(nm));
    const P=new Float32Array(n*3),ok=new Uint8Array(n),v=new THREE.Vector3();
    for(let i=0;i<n;i++){let bj=0,bw=-1;for(let c=0;c<4;c++){const w=SW.getComponent(i,c);if(w>bw){bw=w;bj=SI.getComponent(i,c);}}if(bad[bj])continue;ok[i]=1;
      v.fromBufferAttribute(g.attributes.position,i);mesh.applyBoneTransform(i,v);v.applyMatrix4(mesh.matrixWorld);P[3*i]=v.x;P[3*i+1]=v.y;P[3*i+2]=v.z;}
    bodyFrame();const BP=nm=>bones[nm].getWorldPosition(new THREE.Vector3());
    const A={};
    function pick(key,bn,P0,slabAx,slab,latAx,latOff,latTol,dir,maxD){
      let best=-1e9,bi=-1;for(let tries=0;tries<3&&bi<0;tries++){const sl=slab*(1+tries),lt=latTol*(1+tries);
        for(let i=0;i<n;i++){if(!ok[i])continue;const x=P[3*i]-P0.x,y=P[3*i+1]-P0.y,z=P[3*i+2]-P0.z;
          if(Math.abs(x*slabAx.x+y*slabAx.y+z*slabAx.z)>sl)continue;if(Math.abs(x*latAx.x+y*latAx.y+z*latAx.z-latOff)>lt)continue;
          const dp=x*dir.x+y*dir.y+z*dir.z;if(dp>maxD)continue;if(dp>best){best=dp;bi=i;}}}
      const b=bones[bn];const pt=bi>=0?new THREE.Vector3(P[3*bi],P[3*bi+1],P[3*bi+2]):P0.clone().addScaledVector(dir,0.1);
      b.getWorldQuaternion(qW);const nl=dir.clone().applyQuaternion(qW.clone().invert());
      A[key]={b,p:b.worldToLocal(pt.clone()),n:nl};}
    const back=bF.clone().negate(),front=bF.clone(),Hp=BP('Hips'),Sp=BP('Spine');
    for(const s of [1,-1]){const S=s>0?'Left':'Right',side=bL.clone().multiplyScalar(s),UL=BP(S+'UpLeg'),LL=BP(S+'Leg'),ax=LL.clone().sub(UL).normalize();
      const at=f=>UL.clone().lerp(LL,f);
      pick('back'+s,'Spine',Sp.clone().addScaledVector(bU,-0.01),bU,0.025,bL,s*0.055,0.02,back,0.2);
      pick('butt'+s,'Hips',Hp.clone().addScaledVector(bU,-0.075),bU,0.025,bL,s*0.08,0.025,back,0.22);
      pick('thB'+s,S+'UpLeg',at(0.3),ax,0.025,bL,0,0.03,back,0.16);
      pick('thB2'+s,S+'UpLeg',at(0.56),ax,0.025,bL,0,0.03,back,0.14);
      pick('thS'+s,S+'UpLeg',at(0.5),ax,0.025,bF,0,0.03,side,0.16);
      pick('knee'+s,S+'UpLeg',at(0.9),ax,0.025,bL,0,0.03,front,0.14);
      pick('waist'+s,'Spine',Sp.clone().addScaledVector(bU,-0.035),bU,0.025,bF,-0.01,0.03,side,0.2);}
    return A;
  }
  /* episodes: t local time → controls. e(tin,tout) = smooth in/out envelope */
  const EP={
    rub:{D:2.8,f(t,c,sp){const e=env(t,2.8,0.5,0.6),w=Math.PI*2*2.2*t;arm(c,sp,'back',e,[Math.sin(w)*0.02,Math.cos(w)*0.016,0]);c.flex+=0.08*e;c.turn+=sp*0.12*e;c.hd+=0.06*e;}},
    brace:{D:3.4,f(t,c,sp){const e=env(t,3.4,0.6,0.7);arm(c,1,'back',e);arm(c,-1,'back',e);const x=sm(t,0.4,1.4)-sm(t,1.6,2.3);c.flex+=(-0.2*x+0.14*sm(t,1.7,2.4))*e;c.hd+=(-0.12*x+0.18*sm(t,1.7,2.4))*e;c.drop+=0.012*sm(t,1.7,2.4)*e;}},
    trace:{D:3.8,f(t,c,sp){const e=env(t,3.8,0.45,0.8),r=Math.sin(Math.PI*2*2.6*t)*0.018*sm(t,1.9,2.2);
      const path=[[0,'back'],[0.75,'butt'],[1.35,'thB'],[1.95,'thB2']];let i=0;while(i<path.length-1&&path[i+1][0]<=t)i++;const a=path[i],b=path[Math.min(i+1,path.length-1)],k=b[0]>a[0]?sm(t,a[0],b[0]):0;
      arm(c,sp,a[1],e,[r,0,0],b[1],k);const lean=sm(t,0.6,1.9)*e;c.flex+=0.62*lean;c.side+=sp*0.14*lean;c.drop+=0.02*lean;c.hd+=0.3*lean;c.turn+=sp*0.3*lean;c.heel+=0.025*lean;arm(c,-sp,'knee',0.85*sm(t,1.0,1.6)*(1-sm(t,2.9,3.5)));}},
    zap:{D:2.1,f(t,c,sp){const on=sm(t,0,0.14),off=1-sm(t,0.45,2.1),e=on*off;c.drop+=0.055*e;c.heel+=0.05*e;c.flex+=0.36*e;c.side+=sp*0.1*e;c.hd+=0.3*e;c.turn+=sp*0.2*e;arm(c,sp,'butt',sm(t,0,0.22)*(1-sm(t,1.3,2.1)));}},
    shake:{D:2.8,f(t,c,sp){const e=env(t,2.8,0.5,0.6);arm(c,1,'waist',e);arm(c,-1,'waist',e);const lift=sm(t,0.45,0.8)*(1-sm(t,2.0,2.4));c.legLift+=lift*(0.06+Math.sin(Math.PI*2*3.2*t)*0.022);c.side-=sp*0.05*e;}},
    stretch:{D:3.4,f(t,c,sp){const e=env(t,3.4,0.6,0.7);arm(c,1,'waist',e);arm(c,-1,'waist',e);const ph=sm(t,0.5,1.5)-sm(t,1.9,2.9);c.side-=sp*0.2*ph*e;c.flex-=0.1*ph*e;c.twist+=Math.sin(t*2.2)*0.1*e;c.hd-=0.05*ph*e;}}
  };
  function env(t,D,a,b){return sm(t,0,a)*(1-sm(t,D-b,D));}
  function arm(c,s,anc,w,off,anc2,k){if(w<=0.001)return;const A=c.arms[s],pr=c.epPass?1:0;if(pr>(A.pr||0)?w>0.04:w>A.w){A.anc=anc;A.off=off||null;A.anc2=anc2||null;A.k=k||0;A.pr=pr;}A.w=Math.max(A.w,w);}
  const PN={ep:null,epT:0,next:3,last:'',anc:null,ancFor:null,w:0,arm:{1:{w:0,init:false},[-1]:{w:0,init:false}}};
  const CTL={flex:0,side:0,twist:0,turn:0,hd:0,drop:0,shift:0,heel:0,legLift:0,arms:{1:{w:0},[-1]:{w:0}}};
  function startEp(type){PN.ep=type;PN.epT=0;PN.last=type;}
  R.painEp=startEp;
  const HAND={/* finger direction & elbow pole per contact, as (U,L·s,F) weights; s = hand side */
    back:{f:[-0.85,-0.45,0],p:[0,0.75,-0.65],r:0.05},butt:{f:[-1,-0.15,0],p:[0,0.8,-0.6],r:0.06},thB:{f:[-1,0,0.05],p:[0,0.9,-0.4],r:0.11},thB2:{f:[-1,0,0.1],p:[0,0.9,-0.3],r:0.14},
    thS:{f:[-1,0,0.1],p:[0,1,-0.1],r:0.08},knee:{f:[-0.75,-0.25,0.35],p:[0.1,1,0],r:0.06},waist:{f:[-0.55,-0.1,0.65],p:[0,0.7,-0.55],r:0.05}};
  const tW=new THREE.Vector3(),tN=new THREE.Vector3(),tN2=new THREE.Vector3(),tF=new THREE.Vector3(),tP=new THREE.Vector3(),fq={1:new THREE.Quaternion(),[-1]:new THREE.Quaternion()},fa={1:new THREE.Vector3(),[-1]:new THREE.Vector3()};
  function ancPoint(key,s,out,nOut){const a=PN.anc[key+s];if(!a)return false;a.b.updateWorldMatrix(true,false);out.copy(a.p);a.b.localToWorld(out);a.b.getWorldQuaternion(qW);nOut.copy(a.n).applyQuaternion(qW).normalize();return true;}
  const vec3=(w,s,o)=>o.set(0,0,0).addScaledVector(bU,w[0]).addScaledVector(bL,w[1]*s).addScaledVector(bF,w[2]);
  function painUpdate(dt,o,Wm,lvl,fail,pid){
    if(!PN.anc||PN.ancFor!==model){PN.anc=buildAnchors();PN.ancFor=model;}
    if(!PN.anc)return;
    PN.w=Math.max(0,Math.min(1,spr2('pnW',PN.w,Wm,dt,5)));const W=PN.w;
    const sp=PSIDE[pid]||1,freeR=FREE_R[pid]!==false;
    /* schedule episodes while standing in pain */
    if(PN.ep){PN.epT+=dt;if(PN.epT>=EP[PN.ep].D)PN.ep=null;}
    else if(Wm>0.6){PN.next-=dt;if(PN.next<=0){const L=fail?['trace','zap','trace','rub']:lvl<0.2?['stretch','rub','shake']:lvl<0.5?['rub','stretch','shake','brace']:['trace','zap','brace','rub','trace'];
      let c=L[Math.floor(Math.random()*L.length)];if(c===PN.last)c=L[(L.indexOf(c)+1)%L.length];startEp(c);PN.next=(lvl<0.2?5:lvl<0.5?3.5:2.4)+Math.random()*2.5;}}
    if(W<0.002){PN.arm[1].init=PN.arm[-1].init=false;return;}
    /* controls: base stance by pain level + current episode */
    const c=CTL;c.flex=c.side=c.twist=c.turn=c.hd=c.drop=c.shift=c.heel=c.legLift=0;c.arms[1]={w:0};c.arms[-1]={w:0};
    const lean=sm(lvl,0.22,0.7);c.side-=sp*0.09*lean;c.shift+=sp*0.022*lean;c.heel+=0.032*sm(lvl,0.32,0.8);c.drop+=0.016*sm(lvl,0.5,1);
    arm(c,sp,'back',sm(lvl,0.32,0.6));arm(c,-sp,'knee',0.8*sm(lvl,0.68,0.95));if(lvl>0.68)c.flex+=0.22*sm(lvl,0.68,0.95);if(fail){c.flex+=0.18;c.drop+=0.02;c.hd+=0.15;}
    c.epPass=1;if(PN.ep)EP[PN.ep].f(PN.epT,c,sp);c.epPass=0;
    if(!freeR){c.arms[-1].w=0;}
    bodyFrame();const B=bones;
    /* capture planted feet */
    for(const s of [1,-1]){const S=s>0?'Left':'Right';B[S+'Foot'].getWorldPosition(fa[s]);B[S+'Foot'].getWorldQuaternion(fq[s]);}
    /* pelvis + trunk */
    tW.set(0,0,0).addScaledVector(bL,c.shift*W).addScaledVector(bU,-c.drop*W);moveHipsW(tW);
    const ax=(a,b2)=>{for(const [bn,f] of [['Spine',0.45],['Spine1',0.35],['Spine2',0.2]])rotW(bn,a,b2*f);};
    k3.copy(bL);ax(k3,c.flex*W);k3.copy(bF);ax(k3,-c.side*W);k3.copy(bU);ax(k3,c.twist*W);
    k3.copy(bL);rotW('Head',k3,c.hd*W);k3.copy(bU);rotW('Head',k3,c.turn*W);
    /* legs: keep both feet planted; painful leg offloads (heel up, knee forward) */
    for(const s of [1,-1]){const S=s>0?'Left':'Right',h=s===sp?c.heel:0,lift=s===sp?c.legLift:0;
      tW.copy(fa[s]).addScaledVector(bU,h*0.9+lift).addScaledVector(bF,h*0.5+lift*0.6);tP.copy(bF).addScaledVector(bL,s*0.12);
      ik2(S+'UpLeg',S+'Leg',S+'Foot',tW,tP,W);
      qW3.setFromAxisAngle(bL,(h*7+lift*4)*W);qW.copy(fq[s]).premultiply(qW3);setWorldQuat(B[S+'Foot'],qW,1);}
    /* arms: reach the measured body spots; targets are smoothed in pelvis space so hands glide between spots */
    for(const s of [1,-1]){const S=s>0?'Left':'Right',A=c.arms[s],st=PN.arm[s];
      const want=A.w>0.001&&A.anc?A.w*W:0;st.w=Math.max(0,Math.min(1,spr2('pa'+s,st.w,want,dt,6)));
      if(A.anc&&want>0){if(!ancPoint(A.anc,s,tW,tN))continue;
        if(A.anc2&&A.k>0&&ancPoint(A.anc2,s,tN2,tP)){tW.lerp(tN2,A.k);tN.lerp(tP,A.k).normalize();}
        const H=HAND[A.k>0.5&&A.anc2?A.anc2:A.anc];vec3(H.f,s,tF).normalize();
        tW.addScaledVector(tN,0.03).addScaledVector(tF,-H.r);if(A.off)tW.addScaledVector(bU,A.off[0]).addScaledVector(bL,A.off[1]);
        st.n=(st.n||new THREE.Vector3()).copy(tN);st.f=(st.f||new THREE.Vector3()).copy(tF);st.pole=(st.pole||new THREE.Vector3());vec3(H.p,s,st.pole);
        B.Hips.worldToLocal(tW);if(!st.init||st.w<0.02){st.x=tW.x;st.y=tW.y;st.z=tW.z;SV['px'+s]=SV['py'+s]=SV['pz'+s]=0;st.init=true;}
        st.x=spr('px'+s,st.x,tW.x,dt,9);st.y=spr('py'+s,st.y,tW.y,dt,9);st.z=spr('pz'+s,st.z,tW.z,dt,9);}
      if(st.w>0.002&&st.init&&st.pole){tW.set(st.x,st.y,st.z);B.Hips.localToWorld(tW);
        ik2(S+'Arm',S+'ForeArm',S+'Hand',tW,st.pole,st.w);aimW(S+'Hand',st.f,st.w,S+'HandMiddle1');palmTo(S,st.n,st.w);}}
  }

  /* ---------- yoga ending: kneel down into table, then cat ⇄ cow, with knees, shins and palms planted on the mat ---------- */
  const qV1=new THREE.Vector3(),qV2=new THREE.Vector3(),qV3=new THREE.Vector3(),qH=new THREE.Vector3(),qQ=new THREE.Quaternion(),qQ2=new THREE.Quaternion(),qQ3=new THREE.Quaternion();
  const QS={ank:{1:new THREE.Vector3(),[-1]:new THREE.Vector3()},hand:{1:new THREE.Vector3(),[-1]:new THREE.Vector3()},fq:{1:new THREE.Quaternion(),[-1]:new THREE.Quaternion()}};
  const L2W=(x,y,z,o)=>{o.set(x,y,z);root.localToWorld(o);return o;};
  const W2L=(v,o)=>{o.copy(v);root.worldToLocal(o);return o;};
  function rotWq(bn,q,w){const b=bones[bn];if(!b)return;qQ2.copy(q);if(w<1){qQ3.identity();qQ3.slerp(qQ2,w);qQ2.copy(qQ3);}b.parent.getWorldQuaternion(qW2);qW3.copy(qW2).invert();b.quaternion.premultiply(qW3.multiply(qQ2).multiply(qW2));}
  const CATK=[[0,0],[0.9,1],[1.9,1],[2.8,0],[3.7,-1],[4.7,-1],[5.6,0]];
  function keyv(K,t){const L=K[K.length-1][0];t=((t%L)+L)%L;let i=0;while(i<K.length-2&&K[i+1][0]<=t)i++;const a=K[i],b=K[i+1],k=sm(t,a[0],b[0]);return a[1]+(b[1]-a[1])*k;}
  const QINTRO=2.0;
  function quadUpdate(t,w){
    const B=bones;if(!B.LeftUpLeg||!B.LeftArm)return;
    const q=Math.min(1,t/QINTRO),c=t>QINTRO?keyv(CATK,t-QINTRO):0,br=Math.sin(t*2.2);
    model.getWorldQuaternion(qB);const F=new THREE.Vector3(0,0,1).applyQuaternion(qB),Lx=new THREE.Vector3(1,0,0).applyQuaternion(qB),Up=new THREE.Vector3(0,1,0);
    const P=n=>B[n].getWorldPosition(new THREE.Vector3());
    const mid=(a,b)=>P(a).add(P(b)).multiplyScalar(0.5);
    const lT=P('LeftUpLeg').distanceTo(P('LeftLeg')),lS=P('LeftLeg').distanceTo(P('LeftFoot')),lA=P('LeftArm').distanceTo(P('LeftForeArm'))+P('LeftForeArm').distanceTo(P('LeftHand'));
    for(const s of [1,-1]){const S=s>0?'Left':'Right';B[S+'Foot'].getWorldPosition(QS.ank[s]);B[S+'Foot'].getWorldQuaternion(QS.fq[s]);}
    const kneeR=0.055,ankY=0.05,wristH=0.035;
    const qDown=sm(q,0,0.5),qKnee=sm(q,0.2,0.55),qFwd=sm(q,0.48,0.92),qHand=sm(q,0.6,0.9),squat=Math.sin(Math.PI*Math.min(1,q/0.5));
    /* spine curve first (cat rounds the back up, cow lets it sag) */
    /* pitch the whole pelvis+trunk so the hips→shoulders line lies at the right angle */
    const hjY=kneeR+lT,shY=wristH+0.985*lA;
    /* orient pelvis+trunk as a whole (direction AND roll) so the back is level — no sideways twist */
    const mkBasis=(t,l)=>{const T=t.clone().normalize(),Lq=l.clone().addScaledVector(T,-l.dot(T)).normalize(),N=new THREE.Vector3().crossVectors(Lq,T);return new THREE.Matrix4().makeBasis(Lq,T,N);};
    for(let it=0;it<2;it++){const HJ=mid('LeftUpLeg','RightUpLeg'),SH=mid('LeftArm','RightArm'),cur=SH.clone().sub(HJ),Ltr=cur.length();cur.normalize();
      const el=Math.asin(Math.max(-0.5,Math.min(0.6,(shY-hjY)/Ltr)))+0.015*br*qFwd;
      const dL=new THREE.Vector3(0,1,0.08).normalize().lerp(new THREE.Vector3(0,Math.sin(el),Math.cos(el)),qFwd).normalize().applyQuaternion(qB);
      const lat=P('LeftUpLeg').sub(P('RightUpLeg'));const Mc=mkBasis(cur,lat),Md=mkBasis(dL,Lx);
      qQ.setFromRotationMatrix(Md.multiply(Mc.invert()));rotWq('Hips',qQ,w);
      /* level the shoulders over the pelvis (untwist the chest about the trunk axis) */
      const T2=mid('LeftArm','RightArm').sub(mid('LeftUpLeg','RightUpLeg')).normalize(),sl=P('LeftArm').sub(P('RightArm'));sl.addScaledVector(T2,-sl.dot(T2));
      const ld=Lx.clone().addScaledVector(T2,-Lx.dot(T2));if(sl.lengthSq()>1e-6&&ld.lengthSq()>1e-6){sl.normalize();ld.normalize();const cx=new THREE.Vector3().crossVectors(sl,ld);const ang=Math.atan2(cx.dot(T2),sl.dot(ld));rotW('Spine1',T2,ang*w*qFwd);}}
    /* cat (c>0): pelvis tucks, lower back rises, chest curls down → hump. cow (c<0): tail up, belly sinks, chest lifts → sag.
       the shoulders are then swung back to where they were so the arms stay planted and only the spine moves */
    if(Math.abs(c)>0.001){const cw=c*w*qFwd,S0=mid('LeftArm','RightArm');
      rotW('Hips',Lx,-0.42*cw);rotW('Spine1',Lx,0.4*cw);rotW('Spine2',Lx,0.42*cw);
      const sp=P('Spine'),cur=mid('LeftArm','RightArm').sub(sp).normalize(),des=S0.clone().sub(sp).normalize();qQ.setFromUnitVectors(cur,des);rotWq('Spine',qQ,1);}
    /* place the hip joints: squat down, kneel, then over the knees */
    const HJ0=W2L(mid('LeftUpLeg','RightUpLeg'),new THREE.Vector3());
    const ty=HJ0.y+(hjY-HJ0.y)*qDown-0.05*squat,tz=HJ0.z+(0.0-HJ0.z)*qDown-0.12*squat*(1-qFwd)+(-0.03)*qFwd;
    L2W(HJ0.x*(1-qDown),ty,tz,qV1);qV1.sub(mid('LeftUpLeg','RightUpLeg')).multiplyScalar(w);moveHipsW(qV1);
    /* head: down in table, tucked in cat, lifted in cow */
    const hd=new THREE.Vector3(0,-0.55-0.45*Math.max(0,c)+1.05*Math.max(0,-c),1-0.6*Math.max(0,c)).normalize().applyQuaternion(qB);
    B.Head.getWorldPosition(qV1);B.HeadTop_End.getWorldPosition(qV2);const curH=qV2.sub(qV1).normalize();aimW('Head',curH.clone().lerp(hd,qFwd).normalize(),w);
    /* legs: knees on the mat under the hips, shins flat behind, tops of the feet down */
    for(const s of [1,-1]){const S=s>0?'Left':'Right';const UL=W2L(P(S+'UpLeg'),new THREE.Vector3()),A0=W2L(QS.ank[s],new THREE.Vector3());
      const kz=UL.z+0.02,A1=new THREE.Vector3(UL.x*0.9,ankY+0.05*Math.sin(Math.PI*qKnee),kz-lS*0.99);
      const tgt=A0.clone().lerp(A1,qKnee);L2W(tgt.x,tgt.y,tgt.z,qV1);const pole=F.clone().addScaledVector(Lx,s*0.12);
      ik2(S+'UpLeg',S+'Leg',S+'Foot',qV1,pole,w);
      setWorldQuat(B[S+'Foot'],QS.fq[s],1);const toe=new THREE.Vector3(0,-0.3,-1).applyQuaternion(qB).normalize();
      if(qKnee>0.001)aimW(S+'Foot',toe,w*qKnee,S+'ToeBase');}
    /* arms: palms flat under the shoulders, fingers forward */
    for(const s of [1,-1]){const S=s>0?'Left':'Right';const sh=W2L(P(S+'Arm'),new THREE.Vector3());
      const W1=new THREE.Vector3(sh.x+s*0.03,wristH,sh.z+0.05);L2W(W1.x,W1.y,W1.z,qV1);const pole=F.clone().negate().addScaledVector(Lx,s*0.6);
      const wh=w*qHand;if(wh<0.002)continue;ik2(S+'Arm',S+'ForeArm',S+'Hand',qV1,pole,wh);
      const fd=F.clone().addScaledVector(Lx,s*0.15).addScaledVector(Up,-0.1).normalize();aimW(S+'Hand',fd,wh,S+'HandMiddle1');palmTo(S,Up,wh);}
  }
  /* ---------- keep arms out of the body: torso cross-sections + thigh radii measured on the mesh ---------- */
  const TORSO=['Hips','Spine','Spine1','Spine2','Neck'];
  function buildBody(){
    let mesh=null;model.traverse(o=>{if(o.isSkinnedMesh&&(!mesh||o.geometry.attributes.position.count>mesh.geometry.attributes.position.count))mesh=o;});if(!mesh)return null;
    model.updateMatrixWorld(true);mesh.skeleton.update();
    const g=mesh.geometry,n=g.attributes.position.count,SI=g.attributes.skinIndex,SW=g.attributes.skinWeight,names=mesh.skeleton.bones.map(b=>b.name.replace(/^mixamorig:?/,''));
    const isT=names.map(nm=>/^(Hips|Spine|Spine1|Spine2|Neck)$/.test(nm)),isL=names.map(nm=>/UpLeg$/.test(nm));
    const P=new Float32Array(n*3),kind=new Int8Array(n),v=new THREE.Vector3();
    for(let i=0;i<n;i++){let bj=0,bw=-1;for(let c=0;c<4;c++){const w=SW.getComponent(i,c);if(w>bw){bw=w;bj=SI.getComponent(i,c);}}
      kind[i]=isT[bj]?1:isL[bj]?(names[bj][0]==='L'?2:3):0;if(!kind[i])continue;v.fromBufferAttribute(g.attributes.position,i);mesh.applyBoneTransform(i,v);v.applyMatrix4(mesh.matrixWorld);P[3*i]=v.x;P[3*i+1]=v.y;P[3*i+2]=v.z;}
    bodyFrame();const out={sec:[],leg:{}},pct=(a,p)=>{if(a.length<6)return 0;a.sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.floor(a.length*p))];};
    for(const bn of TORSO){const b=bones[bn];if(!b)continue;const c=b.getWorldPosition(new THREE.Vector3());const xl=[],xr=[],zf=[],zb=[];
      for(let i=0;i<n;i++){if(kind[i]!==1)continue;const dx=P[3*i]-c.x,dy=P[3*i+1]-c.y,dz=P[3*i+2]-c.z;if(Math.abs(dx*bU.x+dy*bU.y+dz*bU.z)>0.035)continue;
        const x=dx*bL.x+dy*bL.y+dz*bL.z,z=dx*bF.x+dy*bF.y+dz*bF.z;if(Math.abs(z)<Math.abs(x)*0.6)(x>0?xl:xr).push(Math.abs(x));if(Math.abs(x)<Math.abs(z)*0.8)(z>0?zf:zb).push(Math.abs(z));}
      b.getWorldQuaternion(qW);const inv=qW.clone().invert();
      const a1=pct(xl,0.8),a2=pct(xr,0.8),x=a1&&a2?Math.min(a1,a2):(a1||a2),f=pct(zf,0.8),bk=pct(zb,0.6),bb=f&&bk?Math.min(bk,f*1.3):(bk||f);
      out.sec.push({b,x:x*0.9,zf:f*0.9,zb:bb*0.9,L:bL.clone().applyQuaternion(inv),F:bF.clone().applyQuaternion(inv)});}
    /* fill sections the mesh could not measure from their neighbours, then use symmetric half-widths */
    const S2=out.sec;for(const k of ['x','zf','zb'])for(let i=0;i<S2.length;i++)if(!S2[i][k]){const a=S2[i-1]&&S2[i-1][k],b=S2[i+1]&&S2[i+1][k];S2[i][k]=(a&&b?(a+b)/2:(a||b||0.06))*0.92;}
    for(const c of S2){c.xl=c.xr=c.x;}
    for(const s of [1,-1]){const S=s>0?'Left':'Right',a=bones[S+'UpLeg'].getWorldPosition(new THREE.Vector3()),k=bones[S+'Leg'].getWorldPosition(new THREE.Vector3()),ax=k.clone().sub(a),len=ax.length();ax.normalize();const r=[];
      for(let i=0;i<n;i++){if(kind[i]!==(s>0?2:3))continue;const dx=P[3*i]-a.x,dy=P[3*i+1]-a.y,dz=P[3*i+2]-a.z,t=dx*ax.x+dy*ax.y+dz*ax.z;if(t<len*0.25||t>len*0.75)continue;r.push(Math.sqrt(Math.max(0,dx*dx+dy*dy+dz*dz-t*t)));}
      out.leg[s]={r:pct(r,0.75)*0.9};}
    return out;
  }
  const bp=new THREE.Vector3(),bq=new THREE.Vector3(),bc=new THREE.Vector3(),bn1=new THREE.Vector3(),bn2=new THREE.Vector3(),bx1=new THREE.Vector3(),bx2=new THREE.Vector3();
  /* depth (m) the point p is inside the body and the outward direction; 0 if outside */
  function bodyDepth(p,outN,legs){
    const BD=PN.body;let best=0;
    for(let j=0;j<BD.sec.length-1;j++){const A=BD.sec[j],Bs=BD.sec[j+1];A.b.getWorldPosition(bp);Bs.b.getWorldPosition(bq);bc.subVectors(bq,bp);const L2=bc.lengthSq();if(L2<1e-6)continue;
      let t=((p.x-bp.x)*bc.x+(p.y-bp.y)*bc.y+(p.z-bp.z)*bc.z)/L2;if(t<-0.15||t>(j===BD.sec.length-2?0.6:1.15))continue;const tc=Math.max(0,Math.min(1,t));
      const c=bp.clone().addScaledVector(bc,tc);A.b.getWorldQuaternion(qW);bx1.copy(A.L).applyQuaternion(qW);bn1.copy(A.F).applyQuaternion(qW);Bs.b.getWorldQuaternion(qW);bx2.copy(Bs.L).applyQuaternion(qW);bn2.copy(Bs.F).applyQuaternion(qW);
      const Lw=bx1.lerp(bx2,tc).normalize(),Fw=bn1.lerp(bn2,tc).normalize();const d=p.clone().sub(c),x=d.dot(Lw),z=d.dot(Fw);
      const ax=(x>0?A.xl*(1-tc)+Bs.xl*tc:A.xr*(1-tc)+Bs.xr*tc),bz=(z>0?A.zf*(1-tc)+Bs.zf*tc:A.zb*(1-tc)+Bs.zb*tc);if(ax<0.01||bz<0.01)continue;
      const e=Math.sqrt((x/ax)*(x/ax)+(z/bz)*(z/bz));if(e>=1)continue;const rr=Math.hypot(x,z)||1e-4,dep=(1-e)*Math.min(ax,bz)*(t<0||t>1?0.4:1);
      if(dep>best){best=dep;outN.set(0,0,0).addScaledVector(Lw,x/(ax*ax)).addScaledVector(Fw,z/(bz*bz));if(outN.lengthSq()<1e-8)outN.copy(Fw);outN.normalize();}}
    if(legs)for(const s of [1,-1]){const S=s>0?'Left':'Right';bones[S+'UpLeg'].getWorldPosition(bp);bones[S+'Leg'].getWorldPosition(bq);bc.subVectors(bq,bp);const L2=bc.lengthSq();
      let t=((p.x-bp.x)*bc.x+(p.y-bp.y)*bc.y+(p.z-bp.z)*bc.z)/L2;if(t<0.15||t>0.95)continue;const c=bp.clone().addScaledVector(bc,t),d=p.clone().sub(c),dist=d.length(),r=PN.body.leg[s].r;
      if(dist<r&&r-dist>best){best=r-dist;outN.copy(d).divideScalar(dist||1);}}
    return best;
  }
  /* correction for a limb bone (in its parent's space, smoothed over time so it never snaps) */
  const CORR={},qC1=new THREE.Quaternion(),qC2=new THREE.Quaternion(),qC3=new THREE.Quaternion();
  function corrFor(bn,pt,depth,nrm){const b=bones[bn];b.getWorldPosition(bp);const arm=pt?pt.clone().sub(bp):null;qC1.identity();
    if(arm&&depth>0.001){const len=arm.length();const ax=new THREE.Vector3().crossVectors(arm,nrm);if(len>0.03&&ax.lengthSq()>1e-8){ax.normalize();qC1.setFromAxisAngle(ax,Math.asin(Math.min(0.8,depth*1.25/len)));}}
    b.parent.getWorldQuaternion(qC2);qC3.copy(qC2).invert().multiply(qC1).multiply(qC2);return qC3;}
  function applyCorr(bn,qLocal,dt){const c=CORR[bn]||(CORR[bn]=new THREE.Quaternion());const k=1-Math.exp(-dt*(qLocal.w<c.w?12:6));c.slerp(qLocal,k);bones[bn].quaternion.premultiply(c);}
  function armsOut(dt){
    if(!PN.body||PN.bodyFor!==model){PN.body=buildBody();PN.bodyFor=model;for(const k in CORR)CORR[k].identity();}if(!PN.body)return 0;
    let worst=0;const n=new THREE.Vector3(),tn=new THREE.Vector3(),det=!!R._penOff;
    for(const S of ['Left','Right']){const A=bones[S+'Arm'],FA=bones[S+'ForeArm'],H=bones[S+'Hand'];if(!A||!FA||!H)continue;
      const sh=A.getWorldPosition(new THREE.Vector3()),el=FA.getWorldPosition(new THREE.Vector3()),wr=H.getWorldPosition(new THREE.Vector3());
      let d=0,pt=null;for(const f of [0.75,1]){const p=sh.clone().lerp(el,f),dd=bodyDepth(p,tn,false);if(dd>d){d=dd;pt=p;n.copy(tn);}}
      worst=Math.max(worst,d);if(!det)applyCorr(S+'Arm',corrFor(S+'Arm',pt,d,n),dt);
      FA.getWorldPosition(el);H.getWorldPosition(wr);
      d=0;pt=null;for(const f of [0.5,1]){const p=el.clone().lerp(wr,f),dd=bodyDepth(p,tn,true);if(dd>d){d=dd;pt=p;n.copy(tn);}}
      worst=Math.max(worst,d);if(!det)applyCorr(S+'ForeArm',corrFor(S+'ForeArm',pt,d,n),dt);}
    return worst;
  }
  /* ---------- elbows and knees bend only the anatomical way: twist the upper bone so its hinge faces the bend ---------- */
  const HG={for:null,flex:{}};
  function hingeCalib(){model.getWorldQuaternion(qB);const F=new THREE.Vector3(0,0,1).applyQuaternion(qB);
    for(const [bn,sgn] of [['LeftArm',1],['RightArm',1],['LeftUpLeg',-1],['RightUpLeg',-1]]){const b=bones[bn];if(!b)continue;b.getWorldQuaternion(qW);HG.flex[bn]=F.clone().multiplyScalar(sgn).applyQuaternion(qW.clone().invert());}
    HG.for=model;}
  const hU=new THREE.Vector3(),hF=new THREE.Vector3(),hC=new THREE.Vector3(),hX=new THREE.Vector3(),hQ=new THREE.Quaternion();
  function hingeFix(ub,lb,eb){
    const U=bones[ub],Lb=bones[lb],E=bones[eb];if(!U||!Lb||!E||!HG.flex[ub])return 0;
    U.getWorldPosition(k1);Lb.getWorldPosition(k2);E.getWorldPosition(k3);hU.subVectors(k2,k1).normalize();hF.subVectors(k3,k2).normalize();
    const fp=hF.clone().addScaledVector(hU,-hF.dot(hU)),m=fp.length();if(m<0.06)return 0;fp.divideScalar(m);
    U.getWorldQuaternion(qW);hC.copy(HG.flex[ub]).applyQuaternion(qW);hC.addScaledVector(hU,-hC.dot(hU));if(hC.lengthSq()<1e-6)return 0;hC.normalize();
    hX.crossVectors(hC,fp);let ang=Math.atan2(hX.dot(hU),hC.dot(fp));
    const a=Math.abs(ang),k=sm(a,0.2,0.5)*sm(m,0.06,0.3);if(k<0.01)return 0;
    ang=Math.sign(ang)*Math.min(a,2.6)*k;
    E.getWorldQuaternion(hQ);const keep=hQ.clone();const dirF=hF.clone();
    rotW(ub,hU,ang);aimW(lb,dirF,1,eb);setWorldQuat(E,keep,1);
    return ang;
  }
  function hingesAll(){if(HG.for!==model)hingeCalib();let mx=0;
    for(const S of ['Left','Right']){mx=Math.max(mx,Math.abs(hingeFix(S+'Arm',S+'ForeArm',S+'Hand')));mx=Math.max(mx,Math.abs(hingeFix(S+'UpLeg',S+'Leg',S+'Foot')));}
    return mx;}
  /* competition-style wall ball: stitched vinyl panels in black / charcoal, double stitching, weight print (no brand marks) */
  function wallBallTex(){
    const W=1024,H=512,mk=()=>{const c=document.createElement('canvas');c.width=W;c.height=H;return c;};
    const cm=mk(),cb=mk(),a=cm.getContext('2d'),bb=cb.getContext('2d'),N=8,gw=W/N,cap=H*0.07;
    for(let i=0;i<N;i++){a.fillStyle=i%2?'#3a3d43':'#1a1b1f';a.fillRect(i*gw,0,gw+1,H);}
    a.fillStyle='#141518';a.fillRect(0,0,W,cap);a.fillRect(0,H-cap,W,cap);
    bb.fillStyle='#808080';bb.fillRect(0,0,W,H);
    /* vinyl grain */
    const id=a.getImageData(0,0,W,H),d=id.data;for(let k=0;k<d.length;k+=4){const n=(Math.random()-0.5)*10;d[k]+=n;d[k+1]+=n;d[k+2]+=n;}a.putImageData(id,0,0);
    const seam=(x0,y0,x1,y1)=>{for(const [ctx,dark,st] of [[a,'#0a0a0c','#7d828b'],[bb,'#202020','#a8a8a8']]){ctx.strokeStyle=dark;ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.stroke();
      ctx.strokeStyle=st;ctx.lineWidth=2;ctx.setLineDash([7,6]);const nx=y1===y0?0:7,ny=y1===y0?7:0;for(const sg of [-1,1]){ctx.beginPath();ctx.moveTo(x0+nx*sg,y0+ny*sg);ctx.lineTo(x1+nx*sg,y1+ny*sg);ctx.stroke();}ctx.setLineDash([]);}};
    for(let i=0;i<=N;i++)seam(i*gw,cap,i*gw,H-cap);seam(0,cap,W,cap);seam(0,H-cap,W,H-cap);
    /* weight print on two opposite panels */
    for(const i of [1,5]){const cx=(i+0.5)*gw,cy=H/2;a.save();a.translate(cx,cy);a.fillStyle='#f2f2ee';a.font='bold 64px "IBM Plex Mono",monospace';a.textAlign='center';a.textBaseline='middle';a.fillText('6',0,-26);a.font='bold 34px "IBM Plex Mono",monospace';a.fillText('KG',0,26);
      a.fillStyle='#f5d23a';a.fillRect(-gw*0.32,58,gw*0.64,6);a.restore();}
    const map=new THREE.CanvasTexture(cm);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;const bump=new THREE.CanvasTexture(cb);
    return{map,bump};
  }
  /* ---------- props & accessories ---------- */
  const PR={};let acc={};
  const mat=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:0.55,metalness:0.05},o||{}));
  const noRay=o=>{o.traverse(c=>{c.raycast=()=>{};c.frustumCulled=false;if(c.isMesh)c.castShadow=true;});return o;};
  function cyl(r,l,m){const g=new THREE.CylinderGeometry(r,r,l,14);g.translate(0,l/2,0);return new THREE.Mesh(g,m);}
  function buildProps(){
    // racket: local +Y = shaft out of the fist, head plane = XY
    {const g=new THREE.Group(),blk=mat(0x1d1f24),fr=mat(0x7a5cff,{roughness:0.35,metalness:0.2});
      const h=cyl(0.016,0.2,blk);h.position.y=-0.06;g.add(h);
      const th=cyl(0.011,0.16,fr);th.position.y=0.14;g.add(th);
      const ring=new THREE.Mesh(new THREE.TorusGeometry(0.125,0.011,8,40),fr);ring.scale.set(0.82,1.08,1);ring.position.y=0.43;g.add(ring);
      const st=new THREE.Mesh(new THREE.CircleGeometry(0.12,32),new THREE.MeshBasicMaterial({color:0xf4f4e8,transparent:true,opacity:0.35,side:THREE.DoubleSide,depthWrite:false}));st.scale.set(0.82,1.08,1);st.position.y=0.43;g.add(st);
      PR.racket=noRay(g);}
    // sword
    {const g=new THREE.Group(),gold=mat(0xe0b84e,{metalness:0.4,roughness:0.3}),steel=mat(0xe8eef4,{metalness:0.35,roughness:0.22,emissive:0x1a2028}),grip=mat(0x4a2c1c);
      const gr=cyl(0.017,0.17,grip);gr.position.y=-0.08;g.add(gr);
      const pm=new THREE.Mesh(new THREE.SphereGeometry(0.03,12,10),gold);pm.position.y=-0.09;g.add(pm);
      const cg=new THREE.Mesh(new THREE.BoxGeometry(0.22,0.035,0.04),gold);cg.position.y=0.1;g.add(cg);
      const bl=new THREE.Mesh(new THREE.BoxGeometry(0.055,0.6,0.012),steel);bl.position.y=0.42;g.add(bl);
      const tip=new THREE.Mesh(new THREE.ConeGeometry(0.039,0.1,4),steel);tip.scale.set(1,1,0.22);tip.rotation.y=Math.PI/4;tip.position.y=0.77;g.add(tip);
      PR.sword=noRay(g);}
    // wall ball
    {const g=new THREE.Group();const tx=wallBallTex();
      const b=new THREE.Mesh(new THREE.SphereGeometry(0.168,48,32),new THREE.MeshStandardMaterial({map:tx.map,bumpMap:tx.bump,bumpScale:2.2,roughness:0.62,metalness:0}));g.add(b);PR.ball=noRay(g);}
    // tennis ball
    PR.tball=noRay(new THREE.Mesh(new THREE.SphereGeometry(0.035,12,10),mat(0xd8f043,{roughness:0.9,emissive:0x303800})));
    // yoga mat (child of root)
    {const m=new THREE.Mesh(new THREE.BoxGeometry(0.64,0.012,1.8),mat(0x9a86c8,{roughness:0.9}));m.position.set(0,0.006,0.08);PR.mat=noRay(m);}
    for(const k of ['racket','sword','ball','tball'])scene.add(PR[k]);root.add(PR.mat);
    for(const k in PR)PR[k].visible=false;
  }
  function buildAcc(){
    const B=bones;if(!B.Head||!B.Spine2)return;
    model.updateMatrixWorld(true);
    const hb3=new THREE.Box3(),vv=new THREE.Vector3();
    model.traverse(o=>{if(!o.isSkinnedMesh)return;const bi=o.skeleton.bones.indexOf(B.Head);if(bi<0)return;const g=o.geometry,si=g.attributes.skinIndex,sw=g.attributes.skinWeight,ps=g.attributes.position;
      for(let i=0;i<ps.count;i++){for(let j=0;j<4;j++){if(si.getComponent(i,j)===bi&&sw.getComponent(i,j)>0.6){vv.fromBufferAttribute(ps,i);o.applyBoneTransform(i,vv);vv.applyMatrix4(o.matrixWorld);hb3.expandByPoint(vv);break;}}}});
    const hc=new THREE.Vector3(),hs=new THREE.Vector3();hb3.getCenter(hc);hb3.getSize(hs);
    R._head={c:hc.toArray(),s:hs.toArray()};
    const hr=Math.max(0.08,Math.max(hs.x,hs.z)*0.5);
    const hair=mat(0x3b2a20,{roughness:0.75});
    const mk=(list,bone)=>{const g=new THREE.Group();scene.add(g);list.forEach(o=>g.add(o));bones[bone].attach(g);noRay(g);g.visible=false;return g;};
    // female hair: cap + high ponytail
    const cap=new THREE.Mesh(new THREE.SphereGeometry(hr*1.05,28,18,0,Math.PI*2,0,Math.PI*0.6),hair);cap.position.set(hc.x,hc.y+hr*0.04,hc.z-hr*0.04);cap.rotation.x=-0.62;cap.scale.set(1,1.06,1.04);
    const tail=new THREE.Mesh(new THREE.SphereGeometry(hr*0.42,16,12),hair);tail.scale.set(0.9,2.1,0.9);tail.position.set(hc.x,hc.y-hr*0.35,hc.z-hr*1.25);tail.rotation.x=0.35;
    const tie=new THREE.Mesh(new THREE.TorusGeometry(hr*0.28,hr*0.08,8,20),mat(0xffffff));tie.position.set(hc.x,hc.y+hr*0.38,hc.z-hr*1.02);tie.rotation.x=1.2;
    acc.hairF=mk([cap,tail,tie],'Head');
    // tennis visor
    const vb=new THREE.Mesh(new THREE.TorusGeometry(hr*1.13,hr*0.09,8,40,Math.PI*1.25),mat(0xffffff));vb.rotation.x=Math.PI/2;vb.rotation.z=-Math.PI*0.125-Math.PI;vb.position.set(hc.x,hc.y+hr*0.05,hc.z);
    const brim=new THREE.Mesh(new THREE.CylinderGeometry(hr*1.25,hr*1.25,hr*0.06,32,1,false,-Math.PI*0.42,Math.PI*0.84),mat(0x1f2a44));brim.scale.set(1,1,1.25);brim.position.set(hc.x,hc.y+hr*0.02,hc.z+hr*0.18);brim.rotation.x=0.18;
    acc.visor=mk([vb,brim],'Head');
    // headband (runner / hyrox)
    const hb=new THREE.Mesh(new THREE.TorusGeometry(hr*1.06,hr*0.12,8,40),mat(0xffffff));hb.rotation.x=Math.PI/2-0.25;hb.position.set(hc.x,hc.y+hr*0.12,hc.z);
    acc.band=mk([hb],'Head');
    // short male hair
    const sh=new THREE.Mesh(new THREE.SphereGeometry(hr*1.04,28,18,0,Math.PI*2,0,Math.PI*0.5),mat(0x241a14,{roughness:0.8}));sh.position.set(hc.x,hc.y+hr*0.06,hc.z-hr*0.03);sh.rotation.x=-0.5;sh.scale.set(1,1.04,1.05);
    acc.hairM=mk([sh],'Head');
    // hero cape (spine2) + bib (spine2)
    const sp=new THREE.Vector3();B.Spine2.getWorldPosition(sp);
    const capeG=new THREE.PlaneGeometry(0.5,0.95,6,10);capeG.translate(0,-0.475,0);
    const cp=capeG.attributes.position;capeBase=cp.array.slice();
    const cape=new THREE.Mesh(capeG,mat(0xa3192c,{side:THREE.DoubleSide,roughness:0.7}));noRay(cape);cape.visible=false;scene.add(cape);acc.cape=cape;
    const bc=document.createElement('canvas');bc.width=128;bc.height=96;const bx=bc.getContext('2d');bx.fillStyle='#fff';bx.fillRect(0,0,128,96);bx.fillStyle='#e8452c';bx.fillRect(0,0,128,18);bx.fillStyle='#111';bx.font='bold 52px sans-serif';bx.textAlign='center';bx.fillText('202',64,78);
    const bt=new THREE.CanvasTexture(bc);bt.colorSpace=THREE.SRGBColorSpace;
    const bib=new THREE.Mesh(new THREE.PlaneGeometry(0.2,0.15),new THREE.MeshStandardMaterial({map:bt,roughness:0.8,side:THREE.DoubleSide}));
    R._bibAt=()=>{};bib.position.set(sp.x,sp.y-0.06,sp.z+0.15);
    acc.bib=mk([bib],'Spine2');
  }
  let capeBase=null,ballK=0;const cU=new THREE.Vector3(),cR=new THREE.Vector3(),cF=new THREE.Vector3(),cM=new THREE.Matrix4();
  function updCape(){
    const B=bones,c=acc.cape;if(!B.Spine2||!B.Neck)return;
    B.Spine1.getWorldPosition(pA);B.Neck.getWorldPosition(pB);cU.subVectors(pB,pA).normalize();
    model.getWorldQuaternion(qB);cR.set(-1,0,0).applyQuaternion(qB);fwd.set(0,0,1).applyQuaternion(qB);
    cF.crossVectors(cU,cR).normalize();
    const lean=Math.max(0,cF.dot(new THREE.Vector3(0,-1,0)));
    c.position.copy(pB).addScaledVector(cU,-0.03).addScaledVector(cF,-0.13);
    // hang: mostly world-down, pushed back by the lean
    const down=v2.set(0,-1,0).addScaledVector(cF,-(0.16+lean*1.1)).normalize();
    by.copy(down).negate();bx.copy(cR);bx.addScaledVector(by,-bx.dot(by)).normalize();bz.crossVectors(bx,by);
    cM.makeBasis(bx,by,bz);c.quaternion.setFromRotationMatrix(cM);
    const ps=c.geometry.attributes.position,a=ps.array;
    for(let i=0;i<a.length;i+=3){const x0=capeBase[i],y0=capeBase[i+1],d=-y0;
      const w=0.36+0.32*Math.min(1,d/0.95);a[i]=x0*w/0.5;
      a[i+2]=-(x0*x0)*1.5*(w/0.5)+Math.sin(clk*3.1+d*5+x0*3)*0.025*d+0.03*d;}
    ps.needsUpdate=true;c.geometry.computeVertexNormals();
  }
  const LOOK={yoga:['hairF'],tennis:['hairF','visor','racket'],hyrox:['hairM','band','ball'],hero:['hairM','cape','sword'],run:['band','bib']};
  const tHit=new THREE.Vector3(),tmpQ=new THREE.Quaternion(),bx=new THREE.Vector3(),by=new THREE.Vector3(),bz=new THREE.Vector3(),mtx=new THREE.Matrix4(),fwd=new THREE.Vector3(),upv=new THREE.Vector3();
  function alongArm(obj,side,grip,tilt){
    const f=bones[side+'ForeArm'],h=bones[side+'Hand'];if(!f||!h)return;
    f.getWorldPosition(pA);h.getWorldPosition(pB);by.subVectors(pB,pA).normalize();
    model.getWorldQuaternion(qB);fwd.set(0,0,1).applyQuaternion(qB);if(tilt){by.y+=tilt;by.normalize();}upv.set(0,1,0).addScaledVector(fwd,0.35);
    bx.copy(upv).addScaledVector(by,-upv.dot(by)).normalize();bz.crossVectors(bx,by);
    mtx.makeBasis(bx,by,bz);obj.quaternion.setFromRotationMatrix(mtx);obj.position.copy(pB).addScaledVector(by,grip);
  }
  /* ---------- lighting that matches each background: image-based ambient, key/rim/fill, soft floor shadow ---------- */
  const LOOKS={
    yoga:  {hemi:[0xfff6ea,0xd9b48a,0.9],key:[0xfff1dc,2.3,[-1.6,3.4,2.6]],rim:[0xfff4e0,2.4,[1.6,2.6,-3]],fill:[0xe9f0ff,0.55,[2.6,1.2,2]],env:[0xffffff,0xf1e4d0,0xc9a37a],envI:0.85,sh:0.3,exp:1.04},
    hyrox: {hemi:[0xffe1bf,0x3a3330,0.65],key:[0xffd7a6,2.7,[1.2,4.2,2.2]],rim:[0xffc887,2.6,[-2.2,2.8,-2.8]],fill:[0xb9c8e0,0.35,[-2.6,1,2]],env:[0x8a725a,0x3e3631,0x1c1a19],envI:0.75,sh:0.42,exp:1.0},
    tennis:{hemi:[0xcfe3ff,0x35558e,1.0],key:[0xfff4e2,3.0,[2.0,4.4,1.6]],rim:[0xdfeaff,2.1,[-2.5,2.6,-3]],fill:[0x9bb8ff,0.5,[-2.6,1,2]],env:[0xcfe2ff,0x7f9cc9,0x2f4f8a],envI:0.95,sh:0.36,exp:1.04},
    hero:  {hemi:[0x8a74b8,0x2a1a24,0.55],key:[0xffb070,2.5,[2.0,2.4,2.4]],rim:[0xb48cff,3.4,[-2.4,2.6,-2.6]],fill:[0x7a6cff,0.5,[-2.6,1,2]],env:[0x5a4880,0x2a1f38,0x120c16],envI:0.7,sh:0.36,exp:1.0},
    run:   {hemi:[0xd6e8ff,0x8a8780,0.95],key:[0xfff2de,3.0,[-1.8,4.4,2.0]],rim:[0xe8f2ff,2.1,[2.4,2.6,-3]],fill:[0xbcd0ff,0.4,[2.6,1,2]],env:[0xd6e8ff,0x9aa4ae,0x5d5a56],envI:0.95,sh:0.33,exp:1.04}
  };
  let LG=null,pmrem=null,envTex=null,shPlane=null,curLook='';
  function setupLights(){
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    const hemi=new THREE.HemisphereLight(0xffffff,0x444444,1);scene.add(hemi);
    const key=new THREE.DirectionalLight(0xffffff,2.5);key.castShadow=true;key.shadow.mapSize.set(1024,1024);
    const sc=key.shadow.camera;sc.left=-1.4;sc.right=1.4;sc.top=1.4;sc.bottom=-1.4;sc.near=0.5;sc.far=14;key.shadow.bias=-0.0004;key.shadow.normalBias=0.02;key.shadow.radius=5;
    scene.add(key);scene.add(key.target);
    const rim=new THREE.DirectionalLight(0xffffff,2);scene.add(rim);const fill=new THREE.DirectionalLight(0xffffff,0.5);scene.add(fill);
    shPlane=new THREE.Mesh(new THREE.PlaneGeometry(6,6),new THREE.ShadowMaterial({opacity:0.3,transparent:true,depthWrite:false}));
    shPlane.rotation.x=-Math.PI/2;shPlane.position.y=0.002;shPlane.receiveShadow=true;shPlane.renderOrder=-1;scene.add(shPlane);
    pmrem=new THREE.PMREMGenerator(renderer);
    LG={hemi,key,rim,fill};
  }
  function envFor(L){
    const es=new THREE.Scene();
    const sky=new THREE.Mesh(new THREE.SphereGeometry(10,32,16),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,
      uniforms:{a:{value:new THREE.Color(L.env[0])},b:{value:new THREE.Color(L.env[1])},c:{value:new THREE.Color(L.env[2])}},
      vertexShader:'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader:'uniform vec3 a,b,c;varying vec3 vP;void main(){float y=vP.y;vec3 col=y>0.0?mix(b,a,pow(y,0.6)):mix(b,c,pow(-y,0.5));gl_FragColor=vec4(col,1.0);}'}));
    es.add(sky);
    for(const [l,s] of [[L.key,2.2],[L.rim,1.6],[L.fill,1.2]]){const p=new THREE.Mesh(new THREE.PlaneGeometry(s,s*0.8),new THREE.MeshBasicMaterial({color:new THREE.Color(l[0]).multiplyScalar(l[1]*1.6),side:THREE.DoubleSide}));
      p.position.set(l[2][0],l[2][1],l[2][2]).normalize().multiplyScalar(6);p.lookAt(0,1,0);es.add(p);}
    const t=pmrem.fromScene(es,0.035).texture;es.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material)o.material.dispose();});return t;
  }
  function setLook(id){
    const L=LOOKS[id]||LOOKS.yoga;if(!LG||curLook===id)return;curLook=id;
    LG.hemi.color.setHex(L.hemi[0]);LG.hemi.groundColor.setHex(L.hemi[1]);LG.hemi.intensity=L.hemi[2];
    for(const k of ['key','rim','fill']){const l=L[k],d=LG[k];d.color.setHex(l[0]);d.intensity=l[1];d.position.set(l[2][0],l[2][1],l[2][2]).multiplyScalar(1.6);}
    LG.key.target.position.set(0,0.8,0);
    shPlane.material.opacity=L.sh;renderer.toneMappingExposure=L.exp;
    try{const t=envFor(L);if(envTex)envTex.dispose();envTex=t;scene.environment=t;scene.environmentIntensity=L.envI;}catch(e){console.warn('env',e);}
  }
  R.init=function(url,models){
    if(R.started)return;R.started=true;MODELS=models||{};
    const cv=document.createElement('canvas');R.canvas=cv;
    try{renderer=new THREE.WebGLRenderer({canvas:cv,alpha:true,antialias:true,premultipliedAlpha:true});}
    catch(e){R.failed=true;R.err='WebGL 미지원';return;}
    renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.0;
    renderer.setClearColor(0x000000,0);
    scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(24,1,0.1,60);
    setupLights();
    root=new THREE.Group();scene.add(root);
    glowMat=new THREE.SpriteMaterial({map:glowTex(),transparent:true,depthTest:false,depthWrite:false,blending:THREE.AdditiveBlending,opacity:0});
    glow=new THREE.Sprite(glowMat);glow.scale.set(0.46,0.46,1);glow.renderOrder=10;scene.add(glow);
    const onLoad=g=>{
      const rig=makeRig(g,'xbot');RIGS.xbot=rig;useRig(rig);
      try{buildProps();buildAcc();}catch(e){console.error('props',e);}
      R.ready=true;if(R.pid)R.setPatient(R.pid);
    };
    const fail=e=>{R.failed=true;R.err=String(e&&e.message||e);console.error('Char3D',R.err);};
    loadGLB(url,onLoad,fail);
  };
  function loadGLB(url,ok,fail){
    const ld=new GLTFLoader();
    if(/\.txt(\?|$)/.test(url)){
      fetch(url).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text();}).then(t=>{
        const bin=atob(t.trim()),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
        ld.parse(u.buffer,'',ok,fail);
      }).catch(fail);
    }else ld.load(url,ok,undefined,fail);
  }
  function makeRig(g,kind){
    const rig={scene:g.scene,bones:{},act:{},kind};
    g.scene.traverse(o=>{
      if(o.isBone)rig.bones[o.name.replace(/^mixamorig:?/,'')]=o;
      if(o.isMesh){o.frustumCulled=false;const m=o.material;
        if(kind==='xbot'&&m&&m.name&&/HighLimbs|Surface/i.test(m.name)){rig.surf=m;m.roughness=0.45;m.metalness=0.05;}
        if(kind==='meshy'&&m){m.metalness=Math.min(m.metalness,0.15);m.roughness=Math.max(0.55,m.roughness);m.side=THREE.FrontSide;m.envMapIntensity=1;
          const an=Math.min(8,renderer.capabilities.getMaxAnisotropy());for(const tk of ['map','normalMap','roughnessMap','metalnessMap'])if(m[tk]){m[tk].anisotropy=an;m[tk].needsUpdate=true;}}
        if(kind==='meshy')o.castShadow=true;}
    });
    const mx=new THREE.AnimationMixer(g.scene);rig.mixer=mx;
    const clips={};g.animations.forEach(a=>clips[a.name]=a);
    const base=n=>{if(!clips[n])return null;const a=mx.clipAction(clips[n]);a.enabled=true;a.setEffectiveWeight(0);a.play();return a;};
    const A=rig.act;
    if(kind==='xbot'){
      A.idle=base('idle');A.run=base('run');A.walk=base('walk');
      const add=(n,pose)=>{if(!clips[n])return null;let c=clips[n].clone();THREE.AnimationUtils.makeClipAdditive(c);if(pose)c=THREE.AnimationUtils.subclip(c,c.name,2,3,30);const a=mx.clipAction(c);a.enabled=true;a.setEffectiveWeight(0);a.play();return a;};
      A.sad=add('sad_pose',true);A.agree=add('agree',false);A.shake=add('headShake',false);
      [A.agree,A.shake].forEach(a=>{if(a){a.setLoop(THREE.LoopOnce,1);a.clampWhenFinished=false;}});
    }else{A.idle=base('Idle');A.walk=base('Walking');A.run=base('Running');}
    if(A.idle)A.idle.setEffectiveWeight(1);
    const box=new THREE.Box3().setFromObject(g.scene);rig.height=box.max.y-box.min.y;
    return rig;
  }
  function useRig(rig){
    if(model&&model!==rig.scene)root.remove(model);
    model=rig.scene;if(model.parent!==root)root.add(model);
    bones=rig.bones;act=rig.act;mixer=rig.mixer;surfMat=rig.surf||null;R.height=rig.height;R.kind=rig.kind;oneShot=null;
  }
  let wantPid=null;
  R.setPatient=function(id){R.pid=id;wantPid=id;
    if(!R.ready)return;
    const url=MODELS[id];
    if(url){
      if(RIGS[id]){useRig(RIGS[id]);R.busy=false;}
      else{R.busy=true;if(!RIGS['_l'+id]){RIGS['_l'+id]=1;loadGLB(url,g=>{RIGS[id]=makeRig(g,'meshy');if(wantPid===id){useRig(RIGS[id]);R.busy=false;applyLook(id);}},e=>{console.error('model',id,e);RIGS[id]=RIGS.xbot;if(wantPid===id){useRig(RIGS.xbot);R.busy=false;applyLook(id);}});}}
    }else{useRig(RIGS.xbot);R.busy=false;}
    applyLook(id);
  };
  function applyLook(id){
    setLook(id);HG.for=null;for(const k in SV)SV[k]=0;lastL=null;fitF=1;if(surfMat&&TINT[id]!=null)surfMat.color.setHex(TINT[id]);homeYaw=id==='hero'||id==='run'?0.55:0.35;yaw=homeYaw;yawV=0;mW=0;mT=0;inMot=false;runW=0;walkW=0;hurtW=0;nodT=0;shakeT=0;
    const real=R.kind==='meshy';const on=(LOOK[id]||[]).filter(k=>!real||k==='racket'||k==='sword'||k==='ball');
    for(const k in PR)PR[k].visible=on.includes(k);for(const k in acc)acc[k].visible=on.includes(k);
    if(PR.tball)PR.tball.visible=false;
  }
  let lastW=0,lastH=0;
  /* frame: viewport px, fracH = character height / viewport height, fx/fy = feet position fractions */
  let fitF=1,reserveR=0;
  R.frame=function(wpx,hpx,fracH,fx,fy,opt){
    if(!R.ready)return;
    wpx=Math.max(2,Math.round(wpx));hpx=Math.max(2,Math.round(hpx));
    if(wpx!==lastW||hpx!==lastH){renderer.setSize(wpx,hpx,false);lastW=wpx;lastH=hpx;}
    reserveR=opt&&opt.reserveR||0;
    camera.aspect=wpx/hpx;
    const t=Math.tan(camera.fov*Math.PI/360),h=R.height,dist=h/(fracH*2*t)*fitF,camY=(fy-0.5)*2*dist*t;
    camera.position.set(0,camY,dist);camera.lookAt(0,camY,0);camera.updateProjectionMatrix();camera.updateMatrixWorld();
    root.position.x=(fx-0.5)*2*dist*t*camera.aspect;
    R.view={dist,t,camY};
  };
  R.fit=function(){return fitF;};
  const FITB=['Head','HeadTop_End','LeftHand','RightHand','LeftToeBase','RightToeBase','LeftFoot','RightFoot','LeftLeg','RightLeg','Hips'];
  const fp=new THREE.Vector3();
  function autoFit(dt){
    root.updateMatrixWorld(true);fp.copy(root.position);fp.y=0;fp.project(camera);const xr=fp.x,yf=fp.y;
    let need=1;const roomR=Math.max(0.2,0.92-reserveR-xr),roomL=Math.max(0.2,xr+0.92),roomT=Math.max(0.2,0.9-yf);
    const chk=v=>{v.project(camera);const dx=v.x-xr,dy=v.y-yf;need=Math.max(need,dx>0?dx/roomR:-dx/roomL,dy/roomT);};
    for(const n of FITB){const b=bones[n];if(!b)continue;b.getWorldPosition(fp);chk(fp);}
    for(const k of ['racket','sword']){const o=PR[k];if(o&&o.visible){fp.set(0,k==='racket'?0.56:0.8,0).applyQuaternion(o.quaternion).add(o.position);chk(fp);}}
    const tgt=Math.max(1,need*fitF);
    fitF+=(tgt-fitF)*Math.min(1,dt*(tgt>fitF?3.5:0.35));
  }
  R.drag=function(dx,dt){dragging=true;yaw+=dx*0.035;yawV=dt>0?dx*0.035/dt:0;idleT=0;};
  R.release=function(){dragging=false;};
  R.react=function(kind){
    if(kind==='back'){flinch=1;if(R.kind==='meshy')startEp('zap');}
    else if(kind==='head'){if(act.shake){act.shake.reset();act.shake.setEffectiveWeight(1);act.shake.play();oneShot=act.shake;}else shakeT=1;}
    else{if(act.agree){act.agree.reset();act.agree.setEffectiveWeight(1);act.agree.play();oneShot=act.agree;}else nodT=1;}
  };
  /* nx,ny in 0..1 of the viewport */
  R.pick=function(nx,ny){
    if(!R.ready||R.busy)return null;
    ray.setFromCamera(new THREE.Vector2(nx*2-1,-(ny*2-1)),camera);
    const hits=ray.intersectObject(model,true);
    let p=null;if(hits.length)p=hits[0].point;
    const test=(name,pt)=>{const b=bones[name];if(!b)return 99;b.getWorldPosition(v1);return v1.distanceTo(pt);};
    if(!p){// screen-space fallback
      let best=null,bd=1e9;for(const n of ['Hips','Spine','Spine1','Spine2','Head','LeftHand','RightHand']){const b=bones[n];if(!b)continue;b.getWorldPosition(v1);v1.project(camera);const d=Math.hypot((v1.x+1)/2-nx,(1-v1.y)/2-ny);if(d<bd){bd=d;best=n;}}
      if(bd>0.12)return null;return /Spine|Hips/.test(best)?'back':best==='Head'?'head':'body';
    }
    const dBack=Math.min(test('Spine',p),test('Hips',p)+0.04,test('Spine1',p)+0.02);
    if(test('Head',p)<0.2)return 'head';
    if(dBack<0.24)return 'back';
    return 'body';
  };
  R.project=function(name){if(!R.ready)return null;let o;if(name==='feet'){v2.set(0,0,0);root.localToWorld(v2);o=v2;}else{const b=bones[name];if(!b)return null;b.getWorldPosition(v2);o=v2;}const q=o.clone().project(camera);return[(q.x+1)/2,(1-q.y)/2];};
  /* o: {pain 0..100, mode:'play'|'clear'|'fail'|'title', attempt 0..1} */
  R.update=function(dt,o){
    if(!R.ready||R.busy)return;
    dt=Math.min(dt,0.1);clk+=dt;idleT+=dt;
    const pid=R.pid||'yoga',MO=MOT[pid]||MOT.yoga,clear=o.mode==='clear',fail=o.mode==='fail';
    const hy=clear&&MO.face!=null?MO.face:homeYaw;
    if(!dragging){yaw+=yawV*dt;yawV*=Math.pow(0.03,dt);if(Math.abs(yawV)<0.15&&idleT>2.5)yaw+=(hy-yaw)*Math.min(1,dt*(clear?1.6:0.8));}
    if(R._fixYaw!=null)yaw=R._fixYaw;
    root.rotation.y=yaw;
    const p=Math.max(0,Math.min(1,((o.pain||0)-22)/55));
    painW=spr2('pain',painW,p*0.9,dt,5);
    flinch=Math.max(0,flinch-dt*1.3);
    /* which motion */
    const att=!clear&&!fail&&o.attT!=null&&(o.attempt||0)>0,amp=o.attAmp||0.6;
    let tgt=0,list=null,loop=false,t=0;
    if(clear){if(!inMot){inMot=true;mT=0;}mT+=dt;list=MO.loop;loop=true;t=mT;tgt=1;}
    else{inMot=false;if(att){list=MO.att;t=o.attT;tgt=Math.min(1,o.attempt)*Math.min(1,amp*1.15);}}
    if(att&&amp<0.7&&lastAttT<1.05&&o.attT>=1.05)flinch=1;
    lastAttT=att?o.attT:0;
    flE=Math.max(0,spr2('fl',flE,flinch,dt,13));
    if(list){lastL=list;lastLT=t;lastLoop=loop;}else if(lastL&&mW>0.002){list=lastL;t=lastLT;loop=lastLoop;}
    mW=Math.max(0,Math.min(1.05,spr2('mW',mW,tgt,dt,9)));
    /* base clip weights (always sum to 1 → never blends toward the bind T-pose) */
    const isRun=pid==='run';
    runW=Math.max(0,Math.min(1,spr2('run',runW,isRun&&clear?1:0,dt,6)));
    walkW=Math.max(0,Math.min(1,spr2('walk',walkW,isRun&&att?Math.min(1,o.attempt)*amp:0,dt,8)));
    if(act.run)act.run.setEffectiveWeight(runW);
    if(act.walk)act.walk.setEffectiveWeight(walkW);
    if(act.idle)act.idle.setEffectiveWeight(Math.max(0,1-runW-walkW));
    sadW=Math.max(0,Math.min(1,spr2('sad',sadW,clear?0:fail?1:Math.min(1,painW+flE*0.8)*(1-(isRun?walkW:Math.min(1,mW))),dt,6)));
    if(act.sad)act.sad.setEffectiveWeight(sadW);
    if(oneShot&&!oneShot.isRunning()){oneShot.setEffectiveWeight(0);oneShot=null;}
    mixer.update(dt);snapPose();
    const B=bones;
    const fl=flE>0?Math.sin(Math.min(1,flE)*Math.PI*0.5):0;
    const real=R.kind==='meshy';
    if(!real){if(B.Spine)B.Spine.rotateX(fl*0.32);if(B.Spine1)B.Spine1.rotateX(fl*0.12);if(B.Head)B.Head.rotateX(fl*0.22);}
    else if(sadW>0.01)applyBlend(P.slump,P.slump,0,Math.min(1,sadW*0.85+fl*0.3));
    if(B.Spine2){const s=1+Math.sin(clk*2.3)*0.012;if(!B.Spine2.userData.s0)B.Spine2.userData.s0=B.Spine2.scale.clone();B.Spine2.scale.copy(B.Spine2.userData.s0).multiplyScalar(s);}
    root.position.y=0;root.updateMatrixWorld(true);
    const g0=MO.ground?ground('feet'):0;
    /* activity motion */
    let twoW=0;const quadOn=pid==='yoga'&&real&&loop&&list===MO.loop&&mW>0.002;
    if(quadOn)quadUpdate(t,Math.min(1,mW));
    else if(list&&mW>0.002&&!isRun){const mWc=Math.min(1,mW);let L2=list,t2=t,lp=loop;if(loop&&MO.intro){const iL=MO.intro[MO.intro.length-1][0];if(t<iL){L2=MO.intro;lp=false;}else t2=t-iL;}const [pa,pb,k]=evalMot(L2,t2,lp);applyBlend(pa,pb,k,mWc);untwist(mWc,(pa._turn||0)*(1-k)+(pb._turn||0)*k);twoW=((pa._two||0)*(1-k)+(pb._two||0)*k)*mWc;}
    /* hurt: left hand to the lower back */
    const hT=clear?0:fail?1:Math.min(1,Math.max(0,(o.pain-38)/40)*0.85+flE*0.9);
    hurtW=Math.max(0,Math.min(1,spr2('hurt',hurtW,hT*(1-Math.min(1,mW)),dt,8)));
    if(!real){if(hurtW>0.01)applyBlend(P.hurtL,P.hurtL,0,hurtW);}
    else{const lvl=fail?1:Math.min(1,painW/0.9+flE*0.3);painUpdate(dt,o,clear?0:(1-Math.min(1,mW))*(isRun?1-walkW:1),lvl,fail,pid);}
    if(nodT>0){nodT=Math.max(0,nodT-dt*1.25);const e=Math.sin((1-nodT)*Math.PI*2)*Math.sin((1-nodT)*Math.PI);if(e>0)applyBlend(P.nod,P.nod,0,e*0.8);}
    if(shakeT>0){shakeT=Math.max(0,shakeT-dt*1.1);turn('Neck',Math.sin((1-shakeT)*Math.PI*6)*0.45*Math.sin((1-shakeT)*Math.PI),1);}
    /* keep contact with the floor */
    if(MO.ground&&mW>0.002&&!isRun&&!quadOn){let off=g0-ground('feet');if(MO.ground==='all'){const k=groundKH();off=Math.max(off,g0+0.045-k);}root.position.y=off*Math.min(1,mW*1.4);}
    root.updateMatrixWorld(true);
    if(real){R.hinge=R._noHinge?0:hingesAll();
      twoS=spr2('two',twoS,twoW,dt,9);
      if(pid==='hero'&&PR.sword&&PR.sword.visible&&twoS>0.01){alongArm(PR.sword,'Right',0.02,0.55);const ax=new THREE.Vector3(0,1,0).applyQuaternion(PR.sword.quaternion);
        model.getWorldQuaternion(qB);const side=new THREE.Vector3(1,0,0).applyQuaternion(qB),dn=new THREE.Vector3(0,-1,0);
        const tgt=PR.sword.position.clone().addScaledVector(ax,-0.11).addScaledVector(side,0.015);const pole=dn.clone().addScaledVector(side,0.8);
        ik2('LeftArm','LeftForeArm','LeftHand',tgt,pole,Math.min(1,twoS));const fd=side.clone().negate().addScaledVector(ax,0.25).normalize();aimW('LeftHand',fd,Math.min(1,twoS),'LeftHandMiddle1');}
      R.pen=armsOut(dt);root.updateMatrixWorld(true);}
    /* props */
    if(PR.mat)PR.mat.position.y=0.006-root.position.y;
    if(PR.racket&&PR.racket.visible)alongArm(PR.racket,'Right',0.02,0.25);
    if(PR.sword&&PR.sword.visible)alongArm(PR.sword,'Right',0.02,0.55);
    if(PR.ball&&PR.ball.visible){ballK+=((clear?1:0)-ballK)*Math.min(1,dt*7);placeBall(list&&!isRun?t:0,loop,MO);}
    if(PR.tball){let vis=false;if(pid==='tennis'&&clear&&mW>0.6){const L=MO.loop[MO.loop.length-1][0],tt=mT%L,h=MO.hit;
        model.getWorldQuaternion(qB);const head=v1.set(0,0.43,0).applyQuaternion(PR.racket.quaternion).add(PR.racket.position);
        if(tt>h-0.45&&tt<h){vis=true;const s0=(tt-(h-0.45))/0.45;pA.set(-0.3,1.3,5).applyQuaternion(qB).add(root.position);PR.tball.position.lerpVectors(pA,head,s0);PR.tball.position.y+=Math.sin(s0*Math.PI)*0.35;tHit.copy(head);}
        else if(tt>=h&&tt<h+0.5){vis=true;const s1=(tt-h)/0.5;pB.set(0.8,2.2,7).applyQuaternion(qB).add(root.position);PR.tball.position.lerpVectors(tHit,pB,s1);}}
      PR.tball.visible=vis;}
    if(acc.cape&&acc.cape.visible)updCape();
    if(R.view)autoFit(dt);
    if(B.Spine&&glow){
      B.Spine.getWorldPosition(v1);v2.set(0,0,-0.16).applyAxisAngle(new THREE.Vector3(0,1,0),yaw);v1.add(v2);glow.position.copy(v1);
      const back=Math.max(0,-Math.cos(yaw)),pulse=0.75+0.25*Math.sin(clk*7);
      glowMat.opacity=clear?0:Math.min(1,(0.18+0.6*p)*(0.45+0.55*back)*pulse+flinch*0.9);
      glow.scale.setScalar(0.38+0.18*p+flinch*0.2);
    }
  };
  function placeBall(t,loop,MO){
    const B=bones;model.getWorldQuaternion(qB);fwd.set(0,0,1).applyQuaternion(qB);
    B.LeftHand.getWorldPosition(pA);B.RightHand.getWorldPosition(pB);
    const hands=v1.addVectors(pA,pB).multiplyScalar(0.5).addScaledVector(fwd,R.kind==='meshy'?0.13:0.07);hands.y+=R.kind==='meshy'?-0.03:0.02;
    const floor=v2.set(-0.38,0.168,0.22).applyQuaternion(qB).add(root.position);floor.y=0.168;
    const k=ballK,e=k*k*(3-2*k);
    const P0=PR.ball.position;P0.lerpVectors(floor,hands,e);
    if(loop&&MO.ball){const L=MO.loop[MO.loop.length-1][0],tt=t%L,[r0,r1]=MO.ball;
      if(tt>r0&&tt<r1){const s=(tt-r0)/(r1-r0);P0.y+=Math.sin(s*Math.PI)*2.0*e;P0.addScaledVector(fwd,Math.sin(s*Math.PI)*0.35*e);}}
    PR.ball.rotation.y+=0.02;
  }
  R._PM=()=>({P,MOT});R._BD=()=>PN.body;R._dbg={get bones(){return bones;},get root(){return root;},get model(){return model;},P,MOT};
  /* how fast the ground should slide under the runner, in body-heights per second toward screen-right (clip stance-foot speeds: run 4.9, walk 1.41 m/s) */
  R.groundSpeed=function(){if(!R.ready||R.busy||R.pid!=='run'||R.kind!=='meshy')return 0;return (runW*4.9+walkW*1.41)*root.scale.x*Math.sin(root.rotation.y)/R.height;};
  R.phase=function(){const MO=MOT[R.pid]||{};if(!inMot||!MO.loop)return{t:0,hit:99,L:1};const iL=MO.intro?MO.intro[MO.intro.length-1][0]:0;return{t:mT-iL,hit:MO.hit||99,L:MO.loop[MO.loop.length-1][0]};};
  R.reset=function(){for(const k in SV)SV[k]=0;PN.ep=null;PN.next=3;PN.w=0;PN.arm[1]={w:0,init:false};PN.arm[-1]={w:0,init:false};lastL=null;fitF=1;ballK=0;mW=0;mT=0;inMot=false;runW=0;walkW=0;hurtW=0;painW=0;flinch=0;flE=0;sadW=0;twoS=0;lastAttT=0;idleT=9;yawV=0;};
  /* ---------- back-care demos: the patient acts out good vs bad posture (rendered into small tiles) ---------- */
  const SNAP=[];let SNAPB=null;
  function snapPose(){if(SNAPB!==bones){SNAP.length=0;for(const k in bones){const b=bones[k];SNAP.push([b,b.position.clone(),b.quaternion.clone(),b.scale.clone()]);}SNAPB=bones;}
    else for(const s of SNAP){s[1].copy(s[0].position);s[2].copy(s[0].quaternion);s[3].copy(s[0].scale);}}
  function restorePose(){for(const s of SNAP){s[0].position.copy(s[1]);s[0].quaternion.copy(s[2]);s[0].scale.copy(s[3]);}}
  let DP=null,demoCam=null;
  function demoProps(){if(DP)return DP;DP={};
    const box=new THREE.Group(),bm=new THREE.Mesh(new THREE.BoxGeometry(0.34,0.26,0.3),new THREE.MeshStandardMaterial({color:0xc8975c,roughness:0.85}));box.add(bm);
    const tape=new THREE.Mesh(new THREE.BoxGeometry(0.345,0.012,0.07),new THREE.MeshStandardMaterial({color:0xe9d6a4,roughness:0.6}));tape.position.y=0.131;box.add(tape);DP.box=box;
    const ch=new THREE.Group(),cm=new THREE.MeshStandardMaterial({color:0x5b6170,roughness:0.6}),cw=new THREE.MeshStandardMaterial({color:0x8a6a4a,roughness:0.7});
    const seat=new THREE.Mesh(new THREE.BoxGeometry(0.46,0.05,0.44),cw);seat.position.set(0,0.445,0);ch.add(seat);
    const back=new THREE.Mesh(new THREE.BoxGeometry(0.46,0.46,0.04),cw);back.position.set(0,0.72,-0.21);ch.add(back);
    for(const [x,z] of [[0.2,0.19],[-0.2,0.19],[0.2,-0.19],[-0.2,-0.19]]){const l=new THREE.Mesh(new THREE.CylinderGeometry(0.015,0.015,0.43,8),cm);l.position.set(x,0.21,z);ch.add(l);}DP.chair=ch;
    const ph=new THREE.Group(),pb=new THREE.Mesh(new THREE.BoxGeometry(0.075,0.15,0.012),new THREE.MeshStandardMaterial({color:0x1d1f25,roughness:0.4})),sc=new THREE.Mesh(new THREE.PlaneGeometry(0.065,0.13),new THREE.MeshBasicMaterial({color:0x8fd0ff}));
    sc.position.z=0.0065;ph.add(pb);ph.add(sc);DP.phone=ph;
    DP.ball=new THREE.Mesh(new THREE.SphereGeometry(0.045,16,12),new THREE.MeshStandardMaterial({color:0xff7a8c,roughness:0.5}));
    for(const k in DP){DP[k].visible=false;DP[k].traverse(o=>{if(o.isMesh)o.castShadow=true;});root.add(DP[k]);}
    return DP;}
  const v3=a=>new THREE.Vector3(a[0],a[1],a[2]);
  function lerpA(a,b,k){if(a==null||b==null)return k<0.5?a:b;if(typeof a==='number')return a+(b-a)*k;if(Array.isArray(a))return a.map((x,i)=>lerpA(x,b[i],k));const o={};for(const key in a)o[key]=lerpA(a[key],b[key],k);return o;}
  function keyPose(K,t){const L=K[K.length-1][0];t=((t%L)+L)%L;let i=0;while(i<K.length-2&&K[i+1][0]<=t)i++;const a=K[i],b=K[i+1],k=sm(t,a[0],b[0]);return lerpA(a[1],b[1],k);}
  /* posture solver: hips, trunk line, spine curl, twist, head, planted feet, hand targets (all in the character's own frame) */
  function applyPosture(ps,D){
    const B=bones;model.getWorldQuaternion(qB);const Lx=new THREE.Vector3(1,0,0).applyQuaternion(qB);
    const P=n=>B[n].getWorldPosition(new THREE.Vector3()),mid=(a,b)=>P(a).add(P(b)).multiplyScalar(0.5),L2Wv=a=>root.localToWorld(v3(a)),dirW=a=>v3(a).normalize().applyQuaternion(qB);
    const footQ={};for(const s of [1,-1]){const S=s>0?'Left':'Right';B[S+'Foot'].getWorldQuaternion(footQ[s]=new THREE.Quaternion());}
    /* curl (+ rounds the back forward) and twist */
    const c=ps.curl||0;rotW('Spine',Lx,c*0.4);rotW('Spine1',Lx,c*0.35);rotW('Spine2',Lx,c*0.35);
    if(ps.tw){const up=mid('LeftArm','RightArm').sub(mid('LeftUpLeg','RightUpLeg')).normalize();rotW('Spine1',up,ps.tw*0.6);rotW('Spine2',up,ps.tw*0.4);}
    const mkBasis=(t,l)=>{const T=t.clone().normalize(),Lq=l.clone().addScaledVector(T,-l.dot(T)).normalize(),N=new THREE.Vector3().crossVectors(Lq,T);return new THREE.Matrix4().makeBasis(Lq,T,N);};
    for(let it=0;it<2;it++){const cur=mid('LeftArm','RightArm').sub(mid('LeftUpLeg','RightUpLeg')).normalize(),lat=P('LeftUpLeg').sub(P('RightUpLeg'));
      qQ.setFromRotationMatrix(mkBasis(dirW(ps.tr),Lx).multiply(mkBasis(cur,lat).invert()));rotWq('Hips',qQ,1);}
    const hj=mid('LeftUpLeg','RightUpLeg');moveHipsW(L2Wv(ps.hip).sub(hj));
    if(ps.head)aimW('Head',dirW(ps.head),1);
    for(const s of [1,-1]){const S=s>0?'Left':'Right',f=ps.feet&&ps.feet[s>0?0:1];if(!f)continue;
      ik2(S+'UpLeg',S+'Leg',S+'Foot',L2Wv(f),dirW([s*0.12,0,1]),1);
      const pit=(ps.fp&&ps.fp[s>0?0:1])||0;qW3.setFromAxisAngle(Lx,pit);qW.copy(footQ[s]).premultiply(qW3);setWorldQuat(B[S+'Foot'],qW,1);}
    for(const s of [1,-1]){const S=s>0?'Left':'Right',hd=ps.hands&&ps.hands[s>0?0:1];
      if(!hd){aimW(S+'Arm',dirW([s*0.12,-1,0.06]),0.85);aimW(S+'ForeArm',dirW([s*0.05,-1,0.18]),0.85);continue;}
      ik2(S+'Arm',S+'ForeArm',S+'Hand',L2Wv(hd[0]),dirW(hd[2]||[s*0.8,-0.3,-0.5]),1);if(hd[1])aimW(S+'Hand',dirW(hd[1]),1,S+'HandMiddle1');}
    hingesAll();
  }
  /* key postures; numbers are metres in the character's frame (+z forward, +x her/his left) — built from each model's own leg/arm lengths */
  function demoKeys(id){
    const B=bones,P=n=>{const v=B[n].getWorldPosition(new THREE.Vector3());root.worldToLocal(v);return v;};
    const Hh=(P('LeftUpLeg').y+P('RightUpLeg').y)/2,aY=0.075,lT=P('LeftUpLeg').distanceTo(P('LeftLeg')),lS=P('LeftLeg').distanceTo(P('LeftFoot'));
    const st={hip:[0,Hh,0],tr:[0,1,0.04],curl:0,tw:0,head:[0,1,0.1],feet:[[0.11,aY,0.03],[-0.11,aY,0.03]],fp:[0,0],hands:null};
    const S=o=>Object.assign({},st,o);
    const hands=(l,r)=>[l,r];
    switch(id){
      case 'lift_good':{const sq=S({hip:[0,Hh*0.52,-0.2],tr:[0,0.78,0.62],curl:-0.08,head:[0,0.72,0.7],feet:[[0.16,aY,0.06],[-0.16,aY,0.06]],
          hands:hands([[0.15,0.2,0.3],[0,-0.4,0.6],[0.9,0,-0.3]],[[-0.15,0.2,0.3],[0,-0.4,0.6],[-0.9,0,-0.3]])});
        const up=S({feet:[[0.14,aY,0.04],[-0.14,aY,0.04]],hands:hands([[0.15,Hh+0.12,0.24],[-0.3,0,1],[0.9,-0.5,-0.2]],[[-0.15,Hh+0.12,0.24],[0.3,0,1],[-0.9,-0.5,-0.2]])});
        return {box:{floor:[0,0.13,0.31],hold:[1.4,3.5]},K:[[0,S({})],[0.5,S({})],[1.3,sq],[1.7,sq],[2.6,up],[3.2,up],[4.0,sq],[4.4,sq],[5.2,S({})]]};}
      case 'lift_bad':{const st2=S({feet:[[0.09,aY,0.03],[-0.09,aY,0.03]]});const bend=S({hip:[0,Hh*0.98,-0.1],tr:[0,-0.25,0.97],curl:0.6,head:[0,0.05,1],feet:[[0.09,aY,0.03],[-0.09,aY,0.03]],
          hands:hands([[0.15,0.24,0.48],[0,-0.6,0.5],[0.9,0,-0.3]],[[-0.15,0.24,0.48],[0,-0.6,0.5],[-0.9,0,-0.3]])});
        const up=S({feet:[[0.09,aY,0.03],[-0.09,aY,0.03]],tr:[0,1,-0.12],curl:0.1,hands:hands([[0.15,Hh+0.18,0.45],[-0.3,0,1],[0.9,-0.6,0]],[[-0.15,Hh+0.18,0.45],[0.3,0,1],[-0.9,-0.6,0]])});
        return {box:{floor:[0,0.13,0.5],hold:[1.4,3.5]},spark:[1.5,2.6],K:[[0,st2],[0.5,st2],[1.3,bend],[1.7,bend],[2.6,up],[3.2,up],[4.0,bend],[4.4,bend],[5.2,st2]]};}
      case 'pick_good':{const hinge=S({hip:[0.02,Hh*0.96,-0.05],tr:[0,-0.12,0.99],curl:-0.05,head:[0,0.3,1],feet:[[0.1,0.46,-0.58],[-0.1,aY,0.05]],fp:[0.9,0],
          hands:hands([[-0.02,Hh*0.62,0.2],[0,-1,0.2],[0.9,0.2,0]],[[-0.1,0.07,0.5],[0,-0.9,0.4],[-0.9,0.2,-0.2]])});
        return {ball:{floor:[-0.1,0.045,0.52],hold:[1.6,3.2],hand:-1},K:[[0,S({})],[0.5,S({})],[1.4,hinge],[1.8,hinge],[2.7,S({hands:hands(null,[[-0.12,Hh+0.05,0.2],[0,1,0.3],[-0.9,-0.4,0]])})],[3.4,S({})],[4.2,S({})]]};}
      case 'pick_bad':{const tw=S({hip:[0,Hh*0.98,-0.08],tr:[0.3,-0.2,0.93],curl:0.6,tw:0.55,head:[0.35,-0.1,1],feet:[[0.09,aY,0.03],[-0.09,aY,0.03]],
          hands:hands([[0.42,0.1,0.32],[0.3,-0.9,0.3],[0.9,0,-0.3]],[[0.3,0.12,0.38],[0.3,-0.9,0.3],[-0.9,0,-0.3]])});
        return {ball:{floor:[0.42,0.045,0.36],hold:[1.6,3.2],hand:1},spark:[1.5,2.4],K:[[0,S({})],[0.5,S({})],[1.4,tw],[1.8,tw],[2.7,S({})],[3.4,S({})],[4.2,S({})]]};}
      case 'sit_good':{const seat=0.47,s0=S({hip:[0,seat+0.08,-0.08],tr:[0,1,-0.06],curl:-0.05,head:[0,1,0.06],feet:[[0.13,aY,0.38],[-0.13,aY,0.38]],
          hands:hands([[0.13,seat+0.12,0.22],[0,-0.3,1],[0.9,0,-0.3]],[[-0.13,seat+0.12,0.22],[0,-0.3,1],[-0.9,0,-0.3]])});
        const s1=Object.assign({},s0,{head:[0.12,1,0.08]});return {chair:[0,0,-0.08],K:[[0,s0],[1.6,s1],[3.2,s0]]};}
      case 'sit_bad':{const seat=0.47,s0=S({hip:[0,seat+0.06,0.08],tr:[0,0.93,-0.38],curl:0.75,head:[0,0.5,0.9],feet:[[0.15,aY,0.56],[-0.15,aY,0.56]],
          hands:hands([[0.1,seat+0.14,0.34],[0,-0.4,1],[0.9,0,-0.3]],[[-0.1,seat+0.14,0.34],[0,-0.4,1],[-0.9,0,-0.3]])});
        return {chair:[0,0,-0.08],K:[[0,s0],[1.6,Object.assign({},s0,{curl:0.85,head:[0,0.4,0.95]})],[3.2,s0]]};}
      case 'phone_good':{const s0=S({head:[0,1,0.06],hands:hands([[0.08,Hh+0.42,0.28],[-0.4,0.5,0.7],[0.9,-0.6,0]],[[-0.06,Hh+0.5,0.3],[0.2,0.9,0.3],[-0.9,-0.6,0]])});
        return {phone:-1,K:[[0,s0],[1.6,Object.assign({},s0,{head:[0.06,1,0.1]})],[3.2,s0]]};}
      case 'phone_bad':{const s0=S({tr:[0,1,0.18],curl:0.5,head:[0,0.5,0.87],hands:hands([[0.08,Hh+0.12,0.26],[-0.4,0.6,0.6],[0.9,-0.6,0]],[[-0.06,Hh+0.18,0.27],[0.2,0.9,0.3],[-0.9,-0.6,0]])});
        return {phone:-1,K:[[0,s0],[1.6,Object.assign({},s0,{head:[0,0.42,0.9]})],[3.2,s0]]};}
    }
    return {K:[[0,st],[1,st]]};
  }
  const DK={};
  R.renderDemo=function(id,t,vp,yaw){
    if(!R.ready||R.busy||R.kind!=='meshy'||!SNAP.length)return false;
    const key=R.pid+':'+id;const D=DK[key]||(restorePose(),root.rotation.y=0,root.position.y=0,root.updateMatrixWorld(true),DK[key]=demoKeys(id));
    const props=demoProps();
    /* save main-scene state */
    const ry=root.rotation.y,rp=root.position.y,gv=glow.visible,vis={};for(const k in PR){vis[k]=PR[k].visible;PR[k].visible=false;}
    glow.visible=false;restorePose();root.rotation.y=yaw==null?1.15:yaw;root.position.y=0;root.updateMatrixWorld(true);
    applyPosture(keyPose(D.K,t),D);root.updateMatrixWorld(true);
    /* props */
    const B=bones,LH=B.LeftHand.getWorldPosition(new THREE.Vector3()),RH=B.RightHand.getWorldPosition(new THREE.Vector3());
    const tl=((t%D.K[D.K.length-1][0])+D.K[D.K.length-1][0])%D.K[D.K.length-1][0];
    if(D.box){const held=tl>D.box.hold[0]&&tl<D.box.hold[1];props.box.visible=true;if(held){const m=LH.clone().add(RH).multiplyScalar(0.5);root.worldToLocal(m);props.box.position.set(m.x,m.y-0.04,m.z+0.0);}else props.box.position.set(...D.box.floor);props.box.rotation.set(0,0,0);}
    if(D.ball){const held=tl>D.ball.hold[0]&&tl<D.ball.hold[1];props.ball.visible=true;if(held){const m=(D.ball.hand>0?LH:RH).clone();root.worldToLocal(m);props.ball.position.set(m.x,m.y-0.03,m.z+0.04);}else props.ball.position.set(...D.ball.floor);}
    if(D.chair){props.chair.visible=true;props.chair.position.set(...D.chair);}
    if(D.phone){props.phone.visible=true;const S=D.phone>0?'Left':'Right',h=B[S+'Hand'],m=B[S+'HandMiddle1'];const a=h.getWorldPosition(new THREE.Vector3()),b=m.getWorldPosition(new THREE.Vector3());
      const hp=B.Head.getWorldPosition(new THREE.Vector3()),p=a.lerp(b,0.55);p.addScaledVector(hp.clone().sub(p).normalize(),0.035);root.worldToLocal(p);props.phone.position.copy(p);props.phone.scale.setScalar(1.35);props.phone.lookAt(hp);}
    if(D.spark){const on=tl>D.spark[0]&&tl<D.spark[1];if(on){B.Spine.getWorldPosition(glow.position);glow.visible=true;glowMat.opacity=0.55+0.35*Math.sin(tl*18);glow.scale.setScalar(0.42);}}
    /* camera for the tile */
    if(!demoCam)demoCam=new THREE.PerspectiveCamera(26,1,0.1,40);demoCam.aspect=vp.w/vp.h;
    const fit=Math.max(1.95,1.7/demoCam.aspect),dist=fit/(2*Math.tan(demoCam.fov*Math.PI/360));demoCam.position.set(0.2,0.95,dist);demoCam.lookAt(0.12,0.82,0);demoCam.updateProjectionMatrix();
    const H=renderer.domElement.height;renderer.setScissorTest(true);renderer.setViewport(vp.x,H-vp.y-vp.h,vp.w,vp.h);renderer.setScissor(vp.x,H-vp.y-vp.h,vp.w,vp.h);
    renderer.setClearColor(0x000000,0);renderer.clear();renderer.render(scene,demoCam);renderer.setScissorTest(false);renderer.setViewport(0,0,renderer.domElement.width,renderer.domElement.height);
    /* restore */
    for(const k in DP)DP[k].visible=false;for(const k in vis)PR[k].visible=vis[k];glow.visible=gv;root.rotation.y=ry;root.position.y=rp;restorePose();root.updateMatrixWorld(true);
    return true;
  };
  R.demoClear=function(){if(!R.ready)return;renderer.setClearColor(0x000000,0);renderer.clear();};
  R.render=function(){if(!R.ready)return;if(R.busy){renderer.clear();return;}renderer.render(scene,camera);};
  window.Char3D=R;
})();
