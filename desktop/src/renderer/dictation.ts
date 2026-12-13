// Einsprechen-Knopf (Aufgaben, Notizen): Mikrofon → Transkription → Text an den Aufrufer.
// Der Knopf wird über findButton gesucht, weil die Ansichten ihn beim Neuzeichnen ersetzen.
import { errorMessage, showBanner, vd } from './dom';
import { MemoRecorder } from './memo';

export class Dictation {
  private readonly memo = new MemoRecorder();
  private timer: number | undefined;
  private transcribing = false;

  constructor(
    private readonly findButton: () => HTMLButtonElement | null,
    private readonly onText: (text: string) => void,
  ) {}

  // Beschriftung und Zustand des (ggf. neu erzeugten) Knopfs setzen.
  update(): void {
    const btn = this.findButton();
    if (!btn) return;
    const seconds = Math.floor(this.memo.durationMs / 1000);
    btn.textContent = this.transcribing
      ? 'Transkribiere…'
      : this.memo.recording
        ? `■ Stopp ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
        : '● Einsprechen';
    btn.classList.toggle('on', this.memo.recording);
    btn.disabled = this.transcribing;
  }

  async toggle(): Promise<void> {
    if (!this.memo.recording) {
      const btn = this.findButton();
      if (btn) btn.disabled = true; // kein zweiter Start, solange das Mikrofon öffnet
      try {
        await this.memo.start(() => void this.toggle());
      } catch (e) {
        showBanner(`Mikrofon nicht verfügbar: ${errorMessage(e)}`);
        this.update();
        return;
      }
      this.timer = window.setInterval(() => this.update(), 250);
      this.update();
      return;
    }
    clearInterval(this.timer);
    this.transcribing = true;
    this.update();
    let text = '';
    try {
      const pcm = await this.memo.stop();
      if (pcm.length < 16000) throw new Error('Aufnahme zu kurz.');
      text = (await vd.transcribe(pcm)).trim();
      if (!text) throw new Error('Kein Text erkannt – bitte erneut einsprechen.');
    } catch (e) {
      showBanner(errorMessage(e));
    } finally {
      this.transcribing = false;
      this.update();
    }
    if (text) this.onText(text);
  }
}
