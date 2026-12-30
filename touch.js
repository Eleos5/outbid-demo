// The Godot UI always uses 1280 × 720. Translate CSS pixels once here, including
// phones with portrait lock, letterboxing, the safe area and manual zoom.
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const stage=el('stage'), canvas=el('canvas'), screen=el('screen'), panel=el('pals');
  const active = matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints>0 && !canvas.requestPointerLock) ||
    new URLSearchParams(location.search).get('touch')==='1';
  window.OutbidTouch={active};
  if (!active) return;
  document.documentElement.classList.add('touch');
  el('device-hint').textContent='Play sideways · Touch controls · Saves in this browser';
  el('mic-live').textContent='● Tap to mute';
  el('mic-live').onclick=()=>window.OutbidNet.mute();
  const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
  const pad=el('walk-pad'), stick=el('stick'), knob=stick.firstElementChild;
  const pointers=new Map();
  let mode='', plane='', side=false, width=0, height=0, scale=1, x=0, y=0, zoom=1, base=1;
  let moveX=0,moveY=0,dx=0,dy=0,dirty=false,action=null;
  function reset() {
    pointers.clear();
    moveX=moveY=dx=dy=0;
    knob.style.transform='';
    stick.style.left=stick.style.top='';
    action=null;
    dirty=true;
  }
  function position() {
    const w=1280*scale*zoom,h=720*scale*zoom;
    x=w<=width ? (width-w)/2 : clamp(x,width-w,0);
    y=h<=height ? (height-h)/2 : clamp(y,height-h,0);
    canvas.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')';
    el('fit').hidden=zoom<=base+0.01;
  }
  function fit() {
    zoom=base;
    x=(width-1280*scale*zoom)/2;
    y=(height-720*scale*zoom)/2;
    position();
  }
  function resize() {
    const w=screen.clientWidth,h=screen.clientHeight;
    side=h>w;
    width=Math.max(w,h);
    height=Math.min(w,h);
    if (!height) return;
    stage.classList.toggle('sideways',side);
    stage.style.width=width+'px';
    stage.style.height=height+'px';
    stage.style.setProperty('--stick',clamp(height*.32,88,146)+'px');
    stage.style.setProperty('--use',clamp(height*.21,63,92)+'px');
    scale=Math.min(width/1280,height/720);
    canvas.style.width=1280*scale+'px';
    canvas.style.height=720*scale+'px';
    reset();
    fit();
  }
  new ResizeObserver(resize).observe(screen);
  resize();
  function keyboard() {
    const v=window.visualViewport;
    const h=Math.min(screen.clientHeight,v?.height||innerHeight);
    const top=Math.max(screen.getBoundingClientRect().top,v?.offsetTop||0);
    panel.style.setProperty('--panel-height',h+'px');
    panel.style.setProperty('--panel-mid',(top+h/2)+'px');
    if(panel.open && document.activeElement.tagName==='INPUT')
      document.activeElement.scrollIntoView({block:'nearest'});
  }
  window.visualViewport?.addEventListener('resize',keyboard);
  window.visualViewport?.addEventListener('scroll',keyboard);
  new MutationObserver(()=>{reset();keyboard();}).observe(panel,{attributes:true,attributeFilter:['open']});
  keyboard();
  window.addEventListener('blur',reset);
  document.addEventListener('visibilitychange',reset);
  el('fit').onclick=fit;
  // A second thumb does not always generate a click while holding the stick.
  for(const id of ['use','pause','friends']) {
    const button=el(id);
    button.onpointerup=e=>{
      if(!button.disabled && document.elementFromPoint(e.clientX,e.clientY)?.closest('button')===button)
        action=[id];
    };
    button.onclick=e=>{if(!e.detail) action=[id];};
  }
  function point(event) {
    const r=stage.getBoundingClientRect();
    return side ? {x:event.clientY-r.top,y:r.right-event.clientX} : {x:event.clientX-r.left,y:event.clientY-r.top};
  }
  function logical(p) {return [(p.x-x)/(scale*zoom),(p.y-y)/(scale*zoom)];}
  function moveStick(p) {
    const distance=Math.hypot(p.x-p.start.x,p.y-p.start.y);
    const radius=stick.offsetWidth*.36;
    const range=Math.min(radius,distance)/Math.max(distance,1);
    const a=(p.x-p.start.x)*range,b=(p.y-p.start.y)*range;
    knob.style.transform='translate('+a+'px,'+b+'px)';
    const strength=clamp((distance/radius-.12)/.88,0,1);
    moveX=strength*a/Math.max(1,Math.min(radius,distance));
    moveY=strength*b/Math.max(1,Math.min(radius,distance));
    dirty=true;
  }
  stage.addEventListener('pointerdown',e=>{
    if(panel.open || e.target.closest('button') || e.button!==0 || pointers.size>=2) return;
    const p=point(e);
    p.start={...p};
    p.moved=false;
    const [u,v]=logical(p);
    if(mode==='walk') {
      p.type=p.x<width*.42 && p.y>height*.31 ? 'stick' : 'look';
      if([...pointers.values()].some(t=>t.type===p.type)) return;
      if(p.type==='stick') {
        const r=stick.offsetWidth/2;
        stick.style.left=clamp(p.x-r,1,width-2*r)+'px';
        stick.style.top=clamp(p.y-r,1,height-2*r)+'px';
      }
    } else {
      p.type=mode==='opened' && u>124 && u<630 && v>116 && v<539?'item':'menu';
      if(pointers.size) {
        for(const t of pointers.values()) {t.moved=true;t.type='menu';}
        p.moved=true;
        p.type='menu';
      }
    }
    pointers.set(e.pointerId,p);
    stage.setPointerCapture(e.pointerId);
  },true);
  stage.addEventListener('pointermove',e=>{
    const p=pointers.get(e.pointerId);
    if(!p) return;
    const q=point(e),a=q.x-p.x,b=q.y-p.y;
    if(Math.hypot(q.x-p.start.x,q.y-p.start.y)>6) p.moved=true;
    if(p.type==='menu' && pointers.size===2) {
      const other=[...pointers.values()].find(t=>t!==p);
      const from=Math.hypot(p.x-other.x,p.y-other.y);
      const to=Math.hypot(q.x-other.x,q.y-other.y);
      const next=clamp(zoom*to/Math.max(1,from),base,3.5);
      x=(q.x+other.x)/2-((p.x+other.x)/2-x)*next/zoom;
      y=(q.y+other.y)/2-((p.y+other.y)/2-y)*next/zoom;
      zoom=next;
      position();
    } else if(p.type==='menu' && p.moved && zoom>base) {
      x+=a;y+=b;
      position();
    } else if(p.type==='look' || p.type==='item') {
      dx+=a/(scale*zoom);
      dy+=b/(scale*zoom);
      dirty=true;
    }
    p.x=q.x;p.y=q.y;
    if(p.type==='stick') moveStick(p);
  },true);
  function release(e) {
    const p=pointers.get(e.pointerId);
    if(!p) return;
    pointers.delete(e.pointerId);
    if(p.type==='menu' && zoom<=base+0.01) fit();
    const q=point(e);
    if(p.type==='stick') {
      moveX=moveY=0;
      dirty=true;
      knob.style.transform=stick.style.left=stick.style.top='';
    } else if(e.type==='pointerup' && !p.moved && Math.hypot(q.x-p.start.x,q.y-p.start.y)<8) {
      if(p.type==='look') action=['use'];
      if(p.type==='menu') action=['tap',...logical(q)];
    }
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(name,release,true);
  window.OutbidTouch.view=(next,dialog,usable)=>{
    const page=next+'/'+dialog;
    if(el('use').disabled===Boolean(usable)) el('use').disabled=!usable;
    if(page===plane) return;
    reset();
    mode=next;
    plane=page;
    stage.dataset.mode=mode;
    stage.dataset.dialog=dialog;
    pad.hidden=mode!=='walk';
    // Enlarge small dialogs, keeping every button visible without panning.
    base=({offer:2.05,install:2.05,auction:1.19})[dialog] ||
      ({pause:1.55,sleep:1.55,clean:1.55,meal:1.55,evicted:1.55,confirm:1.9,
        title_settings:1.55,settings:1.55,help:1.3,receipt:1.13,roles:1.12,opened:1.1})[mode] || 1;
    fit();
  };
  window.OutbidTouch.poll=()=>{
    if(!dirty && !action) return '';
    const state=JSON.stringify([moveX,moveY,dx,dy,action]);
    dirty=false;action=null;dx=dy=0;
    return state;
  };
})();
