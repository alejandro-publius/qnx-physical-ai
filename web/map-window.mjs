// Keep one live map. Moving the actual node preserves controls, focus and
// listeners. Return it to its slot when the separate window closes.
export function mapWindow(panel,slot,notify) {
  let popup=null,drag=null,disposed=false;
  const controller=new AbortController();
  const on=(el,type,handler)=>el.addEventListener(type,handler,{signal:controller.signal});
  const grip=panel.querySelector('.pm-grip');
  const place=(x,y)=>{
    if(popup || innerWidth<700)return;
    panel.classList.add('pm-floating');
    const w=panel.offsetWidth,h=panel.offsetHeight;
    panel.style.left=Math.max(4,Math.min(x,innerWidth-w-5))+'px';
    panel.style.top=Math.max(4,Math.min(y,innerHeight-h-5))+'px';
    slot.classList.add('pm-away');
  };
  const dock=()=>{
    const previous=popup;
    popup=null;drag=null;
    panel.classList.remove('pm-floating','pm-detached','pm-min');
    panel.style.removeProperty('left');
    panel.style.removeProperty('top');
    slot.classList.remove('pm-away');
    if(panel.parentElement!==slot)slot.append(panel);
    if(previous && !previous.closed)previous.close();
    panel.querySelector('[data-map="min"]').setAttribute('aria-expanded','true');
  };
  on(grip,'pointerdown',event=>{
    if(popup || innerWidth<700 || event.button!==0)return;
    const r=panel.getBoundingClientRect();
    drag={id:event.pointerId,x:event.clientX-r.left,y:event.clientY-r.top};
    grip.setPointerCapture(event.pointerId);
  });
  on(grip,'pointermove',event=>{
    if(event.pointerId===drag?.id)place(event.clientX-drag.x,event.clientY-drag.y);
  });
  on(grip,'lostpointercapture',()=>{drag=null;});
  on(grip,'dblclick',dock);
  on(grip,'keydown',event=>{
    if(popup)return;
    const shift={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[event.key];
    if(!shift)return;
    event.preventDefault();
    const r=panel.getBoundingClientRect();
    place(r.left+shift[0],r.top+shift[1]);
  });
  on(window,'resize',()=>{
    if(!panel.classList.contains('pm-floating'))return;
    if(innerWidth<700)dock();
    else place(panel.offsetLeft,panel.offsetTop);
  });
  on(window,'keydown',event=>{
    if(event.key==='Escape' && (popup || panel.classList.contains('pm-floating')))dock();
  });
  async function open() {
    if(popup)return dock();
    dock();
    let target;
    try {
      if(window.documentPictureInPicture?.requestWindow) {
        target=await window.documentPictureInPicture.requestWindow({width:505,height:580});
      } else {
        target=window.open('about:blank','_blank','popup,width=505,height=580');
      }
      if(!target)throw Error('popup');
      if(disposed || !slot.isConnected){target.close();return;}
      const d=target.document;
      d.title='QNX Hub · Project map';
      d.documentElement.setAttribute('data-workspace','');
      d.body.className='pm-popout';
      for(const style of document.querySelectorAll('style,link[rel="stylesheet"]')){
        const copy=style.cloneNode(true);
        if(style.href)copy.href=style.href;
        d.head.append(copy);
      }
      popup=target;
      panel.classList.add('pm-detached');
      slot.classList.add('pm-away');
      d.body.append(panel);
      target.addEventListener('pagehide',()=>{if(popup===target)dock();},{once:true});
      target.addEventListener('keydown',e=>{if(e.key==='Escape')dock();});
    } catch {
      if(target)target.close();
      dock();
      notify('Could not open a separate window. Allow pop-ups or drag the top bar inside Hub.');
    }
  }
  return {open,dock,dispose(){disposed=true;controller.abort();dock();}};
}

// This connection is local to one map. A disconnected window stops polling.
// The server expires an abandoned code even if the browser was killed.
export function editorSession(request,onFocus,onError) {
  let code=null,timer,revision=0,last;
  function stop(){
    ++revision;
    clearTimeout(timer);
    if(code)request('editor',{action:'stop',code}).catch(()=>{});
    code=null;last=undefined;
  }
  async function start(){
    stop();
    const rev=revision;
    const result=await request('editor',{action:'pair'});
    const [port,token]=result.code.split('-');
    if(rev!==revision){request('editor',{action:'stop',code:token}).catch(()=>{});return;}
    code=token;
    const poll=async()=>{
      try{
        const state=await request('editor',{action:'read',code});
        if(rev!==revision)return;
        const key=JSON.stringify(state);
        if(last!==key){last=key;onFocus(state);}
        timer=setTimeout(poll,400);
      } catch(e){
        if(rev===revision){stop();onError(e);}
      }
    };
    timer=setTimeout(poll,400);
    return port+'-'+token;
  }
  return {start,stop};
}
