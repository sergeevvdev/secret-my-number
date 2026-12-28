let audio: AudioContext | undefined;
export function sound(volume: number, result: boolean) {
  try {
    audio ??= new AudioContext();
    const context = audio;
    void context
      .resume()
      .then(() => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(result ? 440 : 300, context.currentTime);
        oscillator.frequency.exponentialRampToValueAtTime(
          result ? 660 : 240,
          context.currentTime + 0.12,
        );
        gain.gain.setValueAtTime(volume * 0.0009, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.16);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.17);
      })
      .catch(() => undefined);
  } catch {
    // Sound is optional on browsers without Web Audio.
  }
}
