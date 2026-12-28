// Fixed 80 ms packets, independent of the input device's sample rate.
// Reset partial frames at both edges of a transmission.
class RadioMic extends AudioWorkletProcessor {
  constructor(){
    super();
    // 10 ms output hops at 16 kHz. Keep all scratch buffers off the render path.
    this.history=new Float64Array(640);
    this.overlap=new Float32Array(80);
    this.fade=Float32Array.from({length:80},(_,i)=>.5-.5*Math.cos(Math.PI*i/79));
    this.ratio=1;
    this.port.onmessage=({data})=>{
      if(Number.isFinite(data?.pitch)){
        this.ratio=2**(Math.max(-6,Math.min(6,data.pitch))/12);
        if(data.live===undefined)return;
      }
      this.live=data===true||data?.live===true;
      this.history.fill(0);
      this.overlap.fill(0);
      this.shifted=false;
      this.hop=0;
      this.phase=this.sum=this.count=this.offset=0;
      this.samples=new Int16Array(1280);
    };
  }
  // Resample short grains, aligning each overlap to the previous waveform
  // so speech changes pitch without changing the length of a radio packet.
  renderHop(){
    const h=this.history,tail=this.overlap,r=this.ratio;
    let at=176;
    if(r===1&&!this.shifted){
      for(let i=480;i<640;i++)this.samples[this.offset++]=h[i]*32767;
    }else{
      if(r===1)at=480;
      else if(this.shifted){
        // Search ±7 ms for the best normalized correlation, preferring
        // the centre when multiple periods match equally well.
        let best=-Infinity;
        for(let pos=64;pos<=288;pos++){
          let dot=0,power=1e-8;
          for(let i=0;i<80;i+=4){
            const x=h[pos+Math.round(i*r)];
            dot+=tail[i]*x;
            power+=x*x;
          }
          const score=dot/Math.sqrt(power)-Math.abs(pos-176)*1e-7;
          if(score>best){best=score;at=pos;}
        }
      }
      for(let i=0;i<(r===1?160:240);i++){
        const t=at+i*r,j=Math.floor(t);
        const x=r===1?h[j]:h[j]+(h[j+1]-h[j])*(t-j);
        if(i>=160)tail[i-160]=x;
        else{
          const y=i<80?tail[i]+this.fade[i]*(x-tail[i]):x;
          this.samples[this.offset++]=y*32767;
        }
      }
      if(r===1)tail.fill(0);
    }
    this.shifted=r!==1;
    h.copyWithin(0,160);
    this.hop=0;
  }
  process(inputs){
    const channel=inputs[0]?.[0];
    if(!this.live||!channel)return true;
    for(const v of channel){
      this.sum+=v;
      this.count++;
      this.phase+=16000;
      if(this.phase<sampleRate)continue;
      this.phase-=sampleRate;
      this.history[480+this.hop++]=Math.max(-1,Math.min(1,this.sum/this.count));
      if(this.hop===160)this.renderHop();
      this.sum=this.count=0;
      if(this.offset===1280){
        this.port.postMessage(this.samples.buffer,[this.samples.buffer]);
        this.samples=new Int16Array(1280);
        this.offset=0;
      }
    }
    return true;
  }
}
registerProcessor("radio-mic",RadioMic);
