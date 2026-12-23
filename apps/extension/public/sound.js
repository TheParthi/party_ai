/* global AudioWorkletProcessor, registerProcessor */
// Runs beside the sound. Collects a tenth of a second, as 16-bit samples after one byte that names the source.
const SAMPLES = 1600

class Sound extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.index = processorOptions.index
    this.start()
  }

  start() {
    this.piece = new DataView(new ArrayBuffer(1 + SAMPLES * 2))
    this.piece.setUint8(0, this.index)
    this.filled = 0
  }

  process([[channel]]) {
    for (const value of channel ?? []) {
      this.piece.setInt16(1 + this.filled * 2, Math.max(-1, Math.min(1, value)) * 32767, true)
      this.filled += 1
      if (this.filled === SAMPLES) {
        this.port.postMessage(this.piece.buffer, [this.piece.buffer])
        this.start()
      }
    }
    return true
  }
}
registerProcessor('quickassist-sound', Sound)
