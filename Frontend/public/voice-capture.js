// The recording context runs at 16 kHz and mixes the microphone down to mono.
class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(sampleRate * 120);
    this.length = 0;
    this.finished = false;
    this.port.onmessage = () => this.finish();
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    const recording = this.samples.subarray(0, this.length);
    this.port.postMessage(recording, [recording.buffer]);
  }

  process(inputs) {
    if (this.finished) return false;
    const channel = inputs[0][0];
    if (channel) {
      const count = Math.min(channel.length, this.samples.length - this.length);
      for (let i = 0; i < count; i++) {
        const value = Math.max(-1, Math.min(1, channel[i]));
        this.samples[this.length++] = Math.round(value * (value < 0 ? 32768 : 32767));
      }
      if (this.length === this.samples.length) this.finish();
    }
    return !this.finished;
  }
}

registerProcessor("voice-capture", VoiceCapture);
