// PeerJS 1.5.5 (MIT) is bundled locally. No signaling or mic access in solo play.
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const panel = el('pals');
  const hostPrefix = 'outbid-4b-v1-';
  const codePattern = /^[a-f0-9]{16}$/;
  const events = [];
  const moves = new Map();
  let latestState;
  const links = new Map();
  const roster = Array(4).fill(null);
  const positions = new Map();
  let peer, uplink, code, myself = -1, playing = false, started = false;
  let deadline, noteTimeout, reconnect, hostAway = false;
  const hosting = () => myself === 0;
  const clean = (s,n) => typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,n) : '';
  const validSeat = n => Number.isInteger(n) && n>=0 && n<4;
  const inviteCode = value => value.trim().toLowerCase().split('#join=').pop();
  const status = text => {
    el('network-status').textContent = text;
    el('network-status').hidden = !text;
  };
  function note(text) {
    clearTimeout(noteTimeout);
    const node = el('online-note');
    node.hidden = !text;
    node.textContent = text;
    if (text && !hostAway) noteTimeout = setTimeout(()=>note(''),4300);
  }
  function show() {
    if (!panel.open) panel.showModal();
    if (window.OutbidTouch.active) {
      el('hide-pals').focus({preventScroll:true});
      panel.scrollTop=0;
      return;
    }
    if (!peer) el('handle').focus();
    else if (playing) el('line').focus();
  }
  function close() {
    panel.close();
    el('canvas').focus();
  }
  function send(conn,packet) {
    if (conn?.open) conn.send(packet);
  }
  function broadcast(packet, except=-1) {
    for (const [seat,conn] of links) if (seat!==except) send(conn,packet);
  }
  function line(seat,text) {
    const who = roster[seat];
    if (!who) return;
    const node = document.createElement('div');
    const label = document.createElement('b');
    label.textContent = who.name + ': ';
    node.append(label,text);
    const log = el('messages');
    log.append(node);
    if (log.children.length>40) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    if (!panel.open && !hostAway) note(node.textContent);
  }
  function chat(seat,text) {
    text = clean(text,160);
    if (!text) return;
    line(seat,text);
    broadcast({type:'chat',seat,text});
  }

  // Voice is opt-in and independent of the host's game-state channel.
  // Only send audio while in range. Receiving browsers also attenuate it.
  let stream, micPending = false;
  const outbound = new Map(), inbound = new Map();
  function distance(seat) {
    const a=positions.get(myself), b=positions.get(seat);
    return a && b ? Math.hypot(a[0]-b[0],a[1]-b[1]) : Infinity;
  }
  function updateVoice() {
    for (const [seat,record] of inbound) {
      const member=roster[seat];
      if (!member?.online || member.id!==record.call.peer) {
        record.call.close();
        continue;
      }
      record.audio.volume = Math.max(0,Math.min(1,(7-distance(seat))/5));
    }
    for (const [seat,member] of roster.entries()) {
      if (seat===myself) continue;
      const call = outbound.get(seat);
      const audible = stream && member?.online && distance(seat)<7;
      if (call && (!audible || call.peer!==member.id)) {
        outbound.delete(seat);
        call.close();
      } else if (!call && audible && peer?.open) {
        const voice=peer.call(member.id,stream);
        if (!voice) continue;
        outbound.set(seat,voice);
        const ended=()=>{ if (outbound.get(seat)===voice) outbound.delete(seat); };
        voice.on('close',ended);
        voice.on('error',ended);
      }
    }
  }
  function hear(call) {
    const seat=roster.findIndex(m=>m?.online && m.id===call.peer);
    if (!playing || seat<0 || seat===myself) { call.close(); return; }
    inbound.get(seat)?.call.close();
    const audio = new Audio();
    audio.volume=0;
    inbound.set(seat,{call,audio});
    call.on('stream',remote=>{
      audio.srcObject=remote;
      audio.play().catch(()=>note(window.OutbidTouch.active?'Tap to hear your roommates.':'Click to hear your roommates.'));
      updateVoice();
    });
    const ended=()=>{
      audio.pause();
      audio.srcObject=null;
      if (inbound.get(seat)?.call===call) inbound.delete(seat);
    };
    call.on('close',ended);
    call.on('error',ended);
    call.answer();
  }
  document.addEventListener('click',()=>{
    for(const {audio} of inbound.values()) if(audio.srcObject && audio.paused) audio.play().catch(()=>{});
  });
  function mute() {
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;
    for(const call of outbound.values()) call.close();
    outbound.clear();
    el('mic-live').hidden=true;
    el('voice').textContent='Turn on mic';
  }
  el('voice').onclick=async()=>{
    if(stream) { mute(); return; }
    if(!playing || micPending) return;
    const owner=peer;
    micPending=true;
    try {
      const mic=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
      if(peer!==owner || !playing) { mic.getTracks().forEach(t=>t.stop()); return; }
      stream=mic;
      mic.getAudioTracks()[0].onended=mute;
      el('mic-live').hidden=false;
      el('voice').textContent='Mute mic';
      status('Mic on. Roommates nearby can hear you. '+(window.OutbidTouch.active?'Tap the mic indicator to mute.':'Press M in game to mute.'));
      updateVoice();
    } catch {status('Mic unavailable. Check your browser permissions or type a message.');}
    finally {micPending=false;}
  };
  function drawRoster() {
    el('room-count').textContent='· '+roster.filter(m=>m?.online).length+' of 4 online';
    el('roommates').replaceChildren();
    const names=[];
    for(const [seat,member] of roster.entries()) {
      const row=document.createElement('li'), num=document.createElement('span');
      num.textContent='Room 0'+(seat+1);
      row.append(num,member?.name || 'Available');
      if(!member?.online) {row.className='offline';positions.delete(seat);}
      if(member) {
        const tag=document.createElement('span');
        tag.textContent=[seat===0?'Host':'',seat===myself?'You':'',!member.online?'Reconnecting':''].filter(Boolean).join(' · ');
        row.append(tag);
        if(playing && member.online && seat!==myself) {
          const gift=document.createElement('button');
          gift.textContent='Send $10';
          gift.onclick=()=>{events.push(['gift',seat]); close();};
          row.append(gift);
        }
      }
      el('roommates').append(row);
      names.push(member?.online ? member.name : '');
    }
    if(playing) events.push(['names',names]);
    el('move-in').hidden=true;
    el('lobby').hidden=false;
    el('heading').textContent=playing?'Apartment 4B':'Meet your roommates';
    el('invite').value=location.origin+location.pathname+'#join='+code;
    el('play').hidden=!hosting()&&!playing;
    el('play').textContent=playing?'Back to game':'Start game';
    el('leave').textContent=hosting()?'Close apartment':'Leave';
    el('voice').hidden=!playing;
    el('hint').textContent=playing?(window.OutbidTouch.active?'Tap 4B Pals':'Press Tab')+' for chat and gifts. Only nearby roommates can hear your mic. The clock keeps running.':
      (hosting()?'Keep this tab open and active. Up to three friends can join, even after you start.':'Waiting for the host to start. Only the host receives your lifestyle choice.');
    updateVoice();
  }
  function announce() {
    const members=roster.map(m=>m && ({id:m.id,name:m.name,online:m.online}));
    for(const [seat,conn] of links) send(conn,{type:'members',seat,members,started,away:document.hidden});
    drawRoster();
  }
  function enter() {
    if(playing) return;
    playing=true;
    if(hosting()) {
      for(const [i,m] of roster.entries()) if(m?.online) events.push(['seat',i,m.role]);
      events.push(['host']);
    } else events.push(['guest',myself]);
    status('');
    drawRoster();
    close();
  }
  function disconnect(message='') {
    clearTimeout(deadline);
    clearTimeout(reconnect);
    const old=peer;
    peer=null;
    mute();
    for (const {audio,call} of inbound.values()) {audio.pause();call.close();}
    inbound.clear();
    old?.destroy();
    links.clear();
    roster.fill(null);
    positions.clear();
    moves.clear();
    latestState=null;
    events.length=0;
    if(playing) events.push(['end']);
    myself=-1;
    started=playing=hostAway=false;
    uplink=null;
    note('');
    el('messages').replaceChildren();
    el('room-count').textContent='';
    el('lobby').hidden=true;
    el('move-in').hidden=false;
    el('join').disabled=el('host').disabled=false;
    status(message);
    if(message) show(); else close();
  }
  function leave() {
    if(!peer){disconnect();return;}
    if(playing && hosting() && !window.confirm('Close the apartment? Everyone will lose this run.')) return;
    if(hosting()) broadcast({type:'end'});
    disconnect();
  }
  function setAway(away) {
    if (hostAway===away) return;
    hostAway=away;
    note(away?'The host switched tabs. Waiting for them to come back.':'Host is back');
  }
  document.addEventListener('visibilitychange',()=>{
    if(hosting()) broadcast({type:'away',away:document.hidden});
    if(document.hidden && stream) mute();
  });
  window.addEventListener('pagehide',()=>{if(peer) disconnect();});

  function position(seat,pose) {
    if (!validSeat(seat) || !roster[seat]?.online || !Array.isArray(pose) || pose.length!==5 ||
        !pose.every(Number.isFinite) || Math.abs(pose[0])>9 || Math.abs(pose[1])>8) return;
    positions.set(seat,pose);
    if(seat!==myself) moves.set(seat,['pose',seat,...pose]);
    if(hosting()) broadcast({type:'pose',seat,pose},seat);
    else if(seat===myself) send(uplink,{type:'pose',pose});
    updateVoice();
  }
  function refuse(c,reason) {
    send(c,{type:'denied',reason});
    setTimeout(()=>c.close(),500);
  }
  function accept(c) {
    const owner=peer;
    let seat=-1, count=0, actions=0, since=performance.now(), lastLine=0;
    const timeout=setTimeout(()=>{if(seat<0)c.close();},15000);
    const dropped=()=>{
      clearTimeout(timeout);
      if(peer!==owner || seat<0 || links.get(seat)!==c) return;
      links.delete(seat);
      if(started) {
        roster[seat].online=false;
        events.push(['gone',seat]);
      } else roster[seat]=null;
      announce();
    };
    c.on('close',dropped);
    c.on('error',dropped);
    c.on('data',packet=>{
      if(peer!==owner || !packet || !c.open) return;
      const now=performance.now();
      if(now-since>=1000) {since=now;count=actions=0;}
      if(++count>70) {c.close();return;}
      if(seat<0) {
        if(packet.type!=='hello' || typeof packet.ticket!=='string' || !/^[a-f0-9-]{36}$/.test(packet.ticket)
            || ![0,1,2].includes(packet.role) || !clean(packet.name,16)) return refuse(c,'Invalid invitation.');
        const existing=roster.findIndex(m=>m?.ticket===packet.ticket);
        const index=existing>0 ? existing : roster.indexOf(null);
        if(index<1) return refuse(c,'All four rooms are taken.');
        if(roster[index]?.online) return refuse(c,'Already connected. Close the other tab or retry in a moment.');
        seat=index;
        clearTimeout(timeout);
        roster[seat]??={name:clean(packet.name,16),ticket:packet.ticket,role:packet.role};
        Object.assign(roster[seat],{online:true,id:c.peer});
        links.set(seat,c);
        if(started) events.push(['seat',seat,roster[seat].role]);
        announce();
        return;
      }
      if(links.get(seat)!==c) return;
      if(packet.type==='chat' && now-lastLine>350) {chat(seat,packet.text);lastLine=now;}
      if(!started) return;
      if(packet.type==='pose') position(seat,packet.pose);
      if(packet.type==='act' && typeof packet.op==='string' && packet.op.length<=12 &&
          Array.isArray(packet.args) && packet.args.length===3 && packet.args.every(Number.isSafeInteger)) {
        if(++actions>12 || events.length>128) {c.close();return;}
        events.push(['act',seat,packet.op,packet.args]);
      }
    });
  }

  function receive(msg) {
    if(!msg) return;
    switch(msg.type) {
      case 'denied': disconnect(clean(msg.reason,100)); break;
      case 'end': disconnect('The host closed the apartment.'); break;
      case 'members':
        if(!validSeat(msg.seat)||msg.seat===0||!Array.isArray(msg.members)||msg.members.length!==4) return;
        clearTimeout(deadline);
        myself=msg.seat;
        msg.members.forEach((m,i)=>roster[i]=m && {name:clean(m.name,16),id:clean(m.id,90),online:!!m.online});
        status('');
        if(msg.started && !playing) enter(); else drawRoster();
        setAway(!!msg.away);
        break;
      case 'chat': if(validSeat(msg.seat)) line(msg.seat,clean(msg.text,160)); break;
      case 'away': setAway(!!msg.away); break;
      case 'pose': if(playing && msg.seat!==myself) position(msg.seat,msg.pose); break;
      case 'state':
        // A suspended tab only needs the latest periodic snapshot. Never lose
        // an acknowledgement for an in-flight transaction.
        if(playing && typeof msg.text==='string' && msg.text.length<512000) {
          if(msg.reply) {
            latestState=null;
            events.push(['state',msg.text]);
          } else latestState=msg.text;
        }
        break;
    }
  }
  function connect(isHost) {
    if(peer) return;
    const name=clean(el('handle').value,16);
    const role=Number(el('move-in').elements.role.value);
    if(!name) return status('Choose a display name.');
    if(typeof Peer==='undefined' || !window.RTCPeerConnection) return status('This browser could not start WebRTC. Try another browser.');
    code=isHost?crypto.randomUUID().replaceAll('-','').slice(0,16):inviteCode(el('join-code').value);
    if(!codePattern.test(code)) return status('Paste a valid apartment link or 16-character code.');
    el('join').disabled=el('host').disabled=true;
    status(isHost?'Opening your apartment…':'Contacting the host…');
    const owner=peer=isHost?new Peer(hostPrefix+code):new Peer();
    const fail=reason=>{if(peer===owner)disconnect(reason);};
    deadline=setTimeout(()=>fail('Connection timed out. Check the host tab or try another network.'),30000);
    owner.on('error',err=>{
      if(peer!==owner) return;
      if(myself<0) fail(err.type==='peer-unavailable'?'Apartment not found. Check the link and make sure the host is online.':'Could not connect to PeerJS. Check your connection and try again.');
      else if(err.type==='network' || err.type==='server-error') note('Reconnecting to the invite service…');
    });
    owner.on('disconnected',()=>{
      const retry=()=>{
        if(peer!==owner || owner.destroyed || !owner.disconnected) return;
        owner.reconnect();
        reconnect=setTimeout(retry,5500);
      };
      clearTimeout(reconnect);
      reconnect=setTimeout(retry,2000);
    });
    owner.on('close',()=>fail('The connection closed. Open the invite to retry.'));
    owner.on('call',call=>{if(peer===owner)hear(call);});
    owner.on('connection',c=>{
      if(peer===owner && hosting() && links.size<4) accept(c);
      else c.on('open',()=>refuse(c,'This apartment is full.'));
    });
    owner.on('open',id=>{
      if(peer!==owner || myself!==-1 || uplink) return;
      if(isHost) {
        clearTimeout(deadline);
        myself=0;
        roster[0]={name,role,id,online:true};
        status('');
        drawRoster();
      } else {
        let ticket=crypto.randomUUID();
        try {
          const key='outbid-rejoin-'+code;
          ticket=sessionStorage.getItem(key)||ticket;
          sessionStorage.setItem(key,ticket);
        } catch {}
        const link=uplink=owner.connect(hostPrefix+code,{reliable:true});
        link.on('open',()=>send(link,{type:'hello',name,role,ticket}));
        link.on('data',packet=>{if(peer===owner)receive(packet);});
        link.on('close',()=>fail('Disconnected from the host. Rejoin from this tab to reclaim your room.'));
        link.on('error',()=>fail('Unable to reach the host. Check the connection and try again.'));
      }
    });
  }

  el('move-in').onsubmit=e=>{
    e.preventDefault();
    connect(e.submitter?.id!=='join' && !(!e.submitter && el('join-code').value));
  };
  el('move-in').addEventListener('keydown',e=>{
    if(e.key==='Enter' && e.target.tagName==='INPUT') {
      e.preventDefault();
      el(el('join-code').value.trim()?'join':'host').click();
    }
  });
  el('chat').onsubmit=e=>{
    e.preventDefault();
    const text=clean(el('line').value,160);
    if(hosting()) chat(0,text); else send(uplink,{type:'chat',text});
    el('line').value='';
  };
  el('copy').onclick=async()=>{
    el('invite').select();
    try {await navigator.clipboard.writeText(el('invite').value);status('Invite copied. Anyone with the link can join.');}
    catch { status(window.OutbidTouch.active?'Press and hold the link, then choose Copy.':'Press Ctrl+C to copy the selected invite.'); }
  };
  el('play').onclick=()=>{
    if(hosting() && !started) {
      started=true;
      announce();
      enter();
    } else close();
  };
  el('leave').onclick=leave;
  el('hide-pals').onclick=()=>playing?close():leave();
  panel.oncancel=e=>{e.preventDefault();el('hide-pals').click();};
  panel.addEventListener('keydown',e=>{
    if(e.key==='Tab' && playing && !e.shiftKey && document.activeElement===el('line')) {
      e.preventDefault();close();
    }
    e.stopPropagation();
  });
  window.OutbidNet={
    ready(){
      if(location.hash.startsWith('#join=')) {
        el('join-code').value=inviteCode(location.hash);
        el('host').classList.remove('primary');
        el('join').classList.add('primary');
        show();
      }
    },
    show,leave,mute,
    get visible(){return panel.open;},
    poll(){
      if(latestState) {events.push(['state',latestState]);latestState=null;}
      for(const pose of moves.values()) events.push(pose);
      moves.clear();
      return events.length?JSON.stringify(events.splice(0,128)):'';
    },
    action(op,args){send(uplink,{type:'act',op,args:JSON.parse(args)});},
    sync(seat,text,reply){send(links.get(seat),{type:'state',text,reply});},
    move(x,z,yaw,pitch,activity){if(playing)position(myself,[x,z,yaw,pitch,activity]);}
  };
})();
