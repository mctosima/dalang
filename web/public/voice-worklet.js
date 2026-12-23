// Collects microphone samples into 40 ms blocks for the relayed voice path.
registerProcessor('blocks', class extends AudioWorkletProcessor {
  buf = new Float32Array(1920);
  at = 0;
  process([input]) {
    const ch = input[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.at++] = ch[i];
      if (this.at === this.buf.length) {
        this.port.postMessage(this.buf);
        this.buf = new Float32Array(1920);
        this.at = 0;
      }
    }
    return true;
  }
});
