// No WASM startup, decoding, storage, waiting or per-frame messages on the
// audio thread. A fixed set of transferable buffers circulates between this
// sink and the dedicated synthesis worker. Every frame is on the host clock.
export const directStreamCode = `
class DirectStream extends AudioWorkletProcessor {
  constructor({processorOptions}){
    super();
    this.bufferFrames=processorOptions.bufferFrames;
    this.originFrame=processorOptions.originFrame;
    this.preOrigin=0;
    this.firstFrame=-1;
    this.pool = new Array(64);
    this.ready = new Array(64);
    this.free = 0;
    this.queued = 0;
    this.epoch = 0;
    this.expected = -1;
    this.next = -1;
    this.started = Infinity;
    this.missing = 0;
    this.repeated = 0;
    this.gaps = 0;
    this.quantum = 0;
    this.closed = false;
    this.port.onmessage = ({data}) => {
      if(data === "close"){ this.closed=true; this.worker?.close(); return; }
      if(data === "stats"){
        this.port.postMessage({origin:this.originFrame,preOrigin:this.preOrigin,first:this.firstFrame,missing:this.missing,repeated:this.repeated,gaps:this.gaps,quantum:this.quantum,lead:this.lead});
        return;
      }
      if(typeof data === "number"){this.reset(data);return;}
      this.worker=data;
      this.worker.onmessage=({data:p})=>{
        if(typeof p === "number"){this.ack=p;return}
        if(p.epoch!==this.epoch || p.frame+this.size<=this.expected){this.recycle(p);return}
        this.ready[this.queued++]=p;
      };
      this.ack=0;
    };
    for(let i=0;i<this.pool.length;i++){
      const pcm=new Float32Array(2*1024);
      this.recycle({pcm,epoch:0,frame:0,transfer:[pcm.buffer],length:0});
    }
  }
  reset(epoch){
    this.epoch=epoch;
    this.started=Infinity;
    this.next=-1;
    while(this.queued)this.recycle(this.ready[--this.queued]);
  }
  recycle(p){this.pool[this.free++]=p;}
  process(_,outputs){
    if(this.closed)return false;
    if(!this.worker || this.ack!==this.epoch){this.expected=-1;return true;}
    const left=outputs[0][0],right=outputs[0][1],n=left.length;
    let frame=currentFrame;
    // WebKit can report frame zero during registration on an already
    // running context. Never request DSP for time before this node existed.
    if(this.firstFrame<0){
      if(frame+n<=this.originFrame){this.preOrigin++;return true}
      this.firstFrame=frame;
    }
    if(this.expected>=0 && frame!==this.expected){
      if(frame===this.expected-n){this.repeated++;frame=this.expected}
      else this.gaps++;
    }
    this.expected=frame+n;
    this.quantum=n;
    if(this.next<0){
      this.size=Math.min(1024,Math.max(sampleRate>64000?512:256,n));
      this.lead=Math.min(60*this.size, Math.ceil((this.bufferFrames+sampleRate*.011)/this.size)*this.size);
      // A key pressed now must clear already rendered audio, including
      // a partially consumed packet. Scheduled events keep absolute times.
      // The main thread can see the previous device callback's clock
      // (e.g. Firefox after Stop). Allow another 10 ms for that handoff.
      this.port.postMessage(this.lead+this.size+Math.ceil(.010*sampleRate));
      this.started=this.next=frame+this.lead;
    }
    let pos=0;
    while(pos<n){
      const p=this.queued?this.ready[0]:null;
      if(p && p.frame+this.size<=frame+pos){
        this.recycle(p);
        for(let i=1;i<this.queued;i++)this.ready[i-1]=this.ready[i];
        this.queued--;
        continue;
      }
      if(!p || p.frame>frame+pos){
        const stop=p?Math.min(n,p.frame-frame):n;
        this.missing+=Math.max(0,frame+stop-Math.max(this.started,frame+pos));
        pos=stop;
        continue;
      }
      const offset=frame+pos-p.frame;
      const count=Math.min(n-pos,this.size-offset);
      for(let i=0;i<count;i++){
        left[pos+i]=p.pcm[(offset+i)*2];
        right[pos+i]=p.pcm[(offset+i)*2+1];
      }
      pos+=count;
    }
    while(this.free && this.next<frame+this.lead+n){
      const p=this.pool[--this.free];
      p.frame=this.next;p.epoch=this.epoch;p.length=this.size;
      this.next+=this.size;
      this.worker.postMessage(p,p.transfer);
    }
    return true;
  }
}
registerProcessor("sn-direct-stream",DirectStream);
`;
