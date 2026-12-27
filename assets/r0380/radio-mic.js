// Fixed 80 ms packets, independent of the input device's sample rate.
// Reset partial frames at both edges of a transmission.
class RadioMic extends AudioWorkletProcessor {
  constructor(){
    super();
    this.port.onmessage=e=>{
      this.live=e.data;
      this.phase=this.sum=this.count=this.offset=0;
      this.samples=new Int16Array(1280);
    };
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
      this.samples[this.offset++]=Math.max(-1,Math.min(1,this.sum/this.count))*32767;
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
