import { MemoRecorder } from './memo';
import { vd, showBanner, errorMessage } from './dom';
import { setButtonContent } from './icons';

export class Dictation {
  private memo = new MemoRecorder();
  private transcribing = false;
  private timer?: number;

  constructor(
    private readonly findButton: () => HTMLButtonElement | null,
    private readonly onText: (text: string) => void,
  ) {}

  update(): void {
    const btn = this.findButton();
    if (!btn) return;
    if (this.transcribing) {
      setButtonContent(btn, null, 'Transkribiere…');
    } else if (this.memo.recording) {
      const totalSec = Math.floor(this.memo.durationMs / 1000);
      const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const ss = String(totalSec % 60).padStart(2, '0');
      setButtonContent(btn, 'square', `Stopp ${mm}:${ss}`);
    } else {
      setButtonContent(btn, 'mic', 'Einsprechen');
    }
    btn.classList.toggle('on', this.memo.recording);
    btn.disabled = this.transcribing;
  }

  async toggle(): Promise<void> {
    if (this.transcribing) return;
    const btn = this.findButton();
    if (!btn) return;

    if (this.memo.recording) {
      window.clearInterval(this.timer);
      this.timer = undefined;
      this.transcribing = true;
      this.update();
      try {
        const pcm = await this.memo.stop();
        if (pcm.length > 0) {
          const text = await vd.transcribe(pcm);
          if (text.trim()) {
            this.onText(text.trim());
          }
        }
      } catch (e) {
        showBanner(`Diktat fehlgeschlagen: ${errorMessage(e)}`, 'error');
      } finally {
        this.transcribing = false;
        this.update();
      }
    } else {
      try {
        await this.memo.start(() => void this.toggle());
        this.timer = window.setInterval(() => this.update(), 250);
        this.update();
      } catch (e) {
        showBanner(`Mikrofon-Zugriff fehlgeschlagen: ${errorMessage(e)}`, 'error');
      }
    }
  }
}
