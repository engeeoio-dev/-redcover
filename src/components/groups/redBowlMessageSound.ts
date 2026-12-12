export function playRedBowlMessageSound(): void {
  try {
    if (localStorage.getItem('redball:sounds-muted') === 'true') return;
    const AudioContextConstructor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextConstructor) return;
    const audio = new AudioContextConstructor();
    void audio.resume().then(() => {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = 740;
      gain.gain.setValueAtTime(0.045, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.12);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.start();
      oscillator.stop(audio.currentTime + 0.12);
      oscillator.onended = () => void audio.close();
    }).catch(() => { void audio.close(); });
  } catch { /* Audio may be unavailable or blocked by browser settings. */ }
}
