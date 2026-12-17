class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = [];
    this.phase = 0;
  }
  process(inputs) {
    const x = inputs[0]?.[0];
    if (!x) return true;
    const ratio = sampleRate / 16000;
    for (let i = 0; i < x.length; i++) {
      this.phase += 1;
      if (this.phase >= ratio) {
        this.phase -= ratio;
        this.buf.push(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767));
      }
    }
    if (this.buf.length >= 1024) {
      const a = new Int16Array(this.buf);
      this.buf = [];
      this.port.postMessage(a.buffer, [a.buffer]);
    }
    return true;
  }
}
registerProcessor("capture", Capture);
