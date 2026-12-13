// Termin-Dialog: erkannte Termine aus einem Meeting prüfen/bearbeiten, direkt per EventKit
// in Apple Kalender pushen oder für Google Kalender, Microsoft Outlook / 365 und als .ics exportieren.
import {
  buildGoogleCalendarUrl,
  buildIcs,
  buildOutlookWebUrl,
  defaultEventDraft,
  parseLocalDateTimeInput,
  toLocalDateTimeInput,
} from '../shared/calendar';
import type { AppleCalendarInfo, CalendarEventDraft } from '../shared/types';
import { el, errorMessage, hideBanner, showBanner, vd } from './dom';
import { icon, setButtonContent } from './icons';

type SelectableDraft = CalendarEventDraft & { selected: boolean };

export function calendarIconTitle(saved: boolean): string {
  return saved ? 'Termin angelegt' : 'Als Termin anlegen';
}

function normalizeLocalInput(value: string, fallbackMs: number): string {
  const parsed = parseLocalDateTimeInput(value);
  return toLocalDateTimeInput(parsed ? parsed.getTime() : fallbackMs);
}

function toCleanDraft(item: SelectableDraft): CalendarEventDraft {
  return {
    title: item.title,
    startIso: item.startIso,
    endIso: item.endIso,
    allDay: item.allDay,
    location: item.location,
    description: item.description,
  };
}

export async function openCalendarFromMeeting(
  text: string,
  referenceMs: number,
  meetingTitle: string,
): Promise<boolean> {
  showBanner('Suche Termine im Mitschnitt…', 'progress');
  let extracted: CalendarEventDraft[] = [];
  try {
    extracted = await vd.extractCalendarEvents(text, referenceMs, meetingTitle);
  } finally {
    hideBanner();
  }

  const events: SelectableDraft[] = (
    extracted.length ? extracted : [defaultEventDraft(referenceMs, `Folgetermin: ${meetingTitle}`)]
  ).map((ev) => ({
    ...ev,
    startIso: normalizeLocalInput(ev.startIso, referenceMs + 3600_000),
    endIso: normalizeLocalInput(ev.endIso, referenceMs + 7200_000),
    selected: true,
  }));

  let didExport = false;

  return new Promise<boolean>((resolve) => {
    const dialog = el('dialog', undefined, 'modal calendar-modal');
    dialog.append(el('h2', 'Termine aus Meeting'));

    const body = el('div', undefined, 'modal-body cal-events-list');
    const footer = el('div', undefined, 'cal-footer');
    dialog.append(body, footer);
    document.body.append(dialog);

    const calendarSelect = el('select');
    const defaultOption = el('option', 'Apple Kalender: Standardkalender');
    defaultOption.value = '';
    calendarSelect.append(defaultOption);

    const loadCalendars = async (announceErrors: boolean) => {
      try {
        const calendars: AppleCalendarInfo[] = await vd.listAppleCalendars();
        calendarSelect.replaceChildren(defaultOption);
        let defaultId = '';
        for (const cal of calendars) {
          const suffix = [cal.source ? ` (${cal.source})` : '', cal.isDefault ? ' · Standard' : ''].join('');
          const opt = el('option', `${cal.title}${suffix}`);
          opt.value = cal.id;
          if (cal.isDefault) defaultId = cal.id;
          calendarSelect.append(opt);
        }
        if (defaultId) calendarSelect.value = defaultId;
      } catch (e) {
        if (announceErrors) showBanner(errorMessage(e), 'error');
      }
    };
    void loadCalendars(false);

    const selectedDrafts = (): CalendarEventDraft[] =>
      events.filter((ev) => ev.selected).map(toCleanDraft);

    const renderEvents = () => {
      body.replaceChildren();

      events.forEach((ev, idx) => {
        const card = el('div', undefined, 'cal-event-card');
        const head = el('div', undefined, 'cal-event-head');

        const chk = el('input');
        chk.type = 'checkbox';
        chk.checked = ev.selected;
        chk.title = 'Termin für Export auswählen';
        chk.addEventListener('change', () => {
          ev.selected = chk.checked;
        });

        const titleInput = el('input');
        titleInput.type = 'text';
        titleInput.placeholder = 'Termin-Titel';
        titleInput.value = ev.title;
        titleInput.addEventListener('input', () => {
          ev.title = titleInput.value;
        });

        head.append(chk, titleInput);

        if (events.length > 1) {
          const removeBtn = el('button', undefined, 'icon-btn danger');
          removeBtn.type = 'button';
          removeBtn.title = 'Termin entfernen';
          removeBtn.setAttribute('aria-label', 'Termin entfernen');
          removeBtn.append(icon('x'));
          removeBtn.addEventListener('click', () => {
            events.splice(idx, 1);
            renderEvents();
          });
          head.append(removeBtn);
        }
        card.append(head);

        const timeGrid = el('div', undefined, 'cal-time-grid');

        const startGroup = el('label', 'Beginn', 'field-group');
        const startInput = el('input');
        startInput.type = 'datetime-local';
        startInput.value = ev.startIso;

        const endGroup = el('label', 'Ende', 'field-group');
        const endInput = el('input');
        endInput.type = 'datetime-local';
        endInput.value = ev.endIso;

        startInput.addEventListener('change', () => {
          if (!startInput.value) return;
          ev.startIso = startInput.value;
          const sDate = parseLocalDateTimeInput(ev.startIso);
          const eDate = parseLocalDateTimeInput(ev.endIso);
          if (sDate && (!eDate || eDate.getTime() <= sDate.getTime())) {
            ev.endIso = toLocalDateTimeInput(sDate.getTime() + 3600_000);
            endInput.value = ev.endIso;
          }
        });

        endInput.addEventListener('change', () => {
          if (!endInput.value) return;
          ev.endIso = endInput.value;
          const sDate = parseLocalDateTimeInput(ev.startIso);
          const eDate = parseLocalDateTimeInput(ev.endIso);
          if (sDate && eDate && eDate.getTime() < sDate.getTime()) {
            ev.startIso = ev.endIso;
            startInput.value = ev.startIso;
          }
        });

        startGroup.append(startInput);
        endGroup.append(endInput);

        const allDayLabel = el('label', undefined, 'cal-allday-label');
        const allDayChk = el('input');
        allDayChk.type = 'checkbox';
        allDayChk.checked = ev.allDay;
        allDayChk.addEventListener('change', () => {
          ev.allDay = allDayChk.checked;
        });
        allDayLabel.append(allDayChk, document.createTextNode('Ganztägig'));

        timeGrid.append(startGroup, endGroup, allDayLabel);
        card.append(timeGrid);

        const locInput = el('input');
        locInput.type = 'text';
        locInput.placeholder = 'Ort, Raum oder Meeting-Link (optional)';
        locInput.value = ev.location;
        locInput.addEventListener('input', () => {
          ev.location = locInput.value;
        });
        card.append(locInput);

        const descArea = el('textarea', undefined, 'cal-desc');
        descArea.placeholder = 'Beschreibung / Notiz zum Termin';
        descArea.value = ev.description;
        descArea.addEventListener('input', () => {
          ev.description = descArea.value;
        });
        card.append(descArea);

        const linksRow = el('div', undefined, 'cal-event-links');

        const gCalBtn = el('button');
        gCalBtn.type = 'button';
        setButtonContent(gCalBtn, 'external-link', 'Google Kalender');
        gCalBtn.addEventListener('click', () => {
          didExport = true;
          void vd.openExternal(buildGoogleCalendarUrl(toCleanDraft(ev)));
        });

        const o365Btn = el('button');
        o365Btn.type = 'button';
        setButtonContent(o365Btn, 'external-link', 'Outlook 365');
        o365Btn.addEventListener('click', () => {
          didExport = true;
          void vd.openExternal(buildOutlookWebUrl(toCleanDraft(ev), 'office365'));
        });

        const oLiveBtn = el('button');
        oLiveBtn.type = 'button';
        setButtonContent(oLiveBtn, 'external-link', 'Outlook.com');
        oLiveBtn.addEventListener('click', () => {
          didExport = true;
          void vd.openExternal(buildOutlookWebUrl(toCleanDraft(ev), 'live'));
        });

        linksRow.append(gCalBtn, o365Btn, oLiveBtn);
        card.append(linksRow);
        body.append(card);
      });

      const addMoreBtn = el('button');
      addMoreBtn.type = 'button';
      setButtonContent(addMoreBtn, 'plus', 'Weiterer Termin');
      addMoreBtn.addEventListener('click', () => {
        events.push({
          ...defaultEventDraft(referenceMs, `Folgetermin: ${meetingTitle}`),
          selected: true,
        });
        renderEvents();
      });
      body.append(addMoreBtn);
    };

    renderEvents();

    const appleRow = el('div', undefined, 'cal-apple-row');
    const loadCalBtn = el('button', 'Kalender wählen');
    loadCalBtn.type = 'button';
    loadCalBtn.title = 'Verfügbare Apple-Kalender laden';
    loadCalBtn.addEventListener('click', () => void loadCalendars(true));

    const pushBtn = el('button', undefined, 'primary');
    pushBtn.type = 'button';
    setButtonContent(pushBtn, 'calendar', 'Direkt in Apple Kalender eintragen');
    pushBtn.addEventListener('click', async () => {
      const selected = selectedDrafts();
      if (!selected.length) {
        showBanner('Bitte mindestens einen Termin auswählen', 'info');
        return;
      }
      pushBtn.disabled = true;
      try {
        const res = await vd.pushToAppleCalendar(selected, calendarSelect.value || undefined);
        didExport = true;
        dialog.close();
        showBanner(
          res.added === 1
            ? `Termin in Apple Kalender „${res.calendarTitle}“ eingetragen`
            : `${res.added} Termine in Apple Kalender „${res.calendarTitle}“ eingetragen`,
          'success',
        );
      } catch (e) {
        showBanner(errorMessage(e), 'error');
      } finally {
        pushBtn.disabled = false;
      }
    });

    appleRow.append(calendarSelect, loadCalBtn, pushBtn);

    const exportRow = el('div', undefined, 'cal-export-row');
    const leftExportGroup = el('div', undefined, 'toolbar-group');

    const icsBtn = el('button');
    icsBtn.type = 'button';
    setButtonContent(icsBtn, 'download', '.ics speichern (Apple, Outlook, Google)');
    icsBtn.addEventListener('click', async () => {
      const selected = selectedDrafts();
      if (!selected.length) {
        showBanner('Bitte mindestens einen Termin auswählen', 'info');
        return;
      }
      try {
        const saved = await vd.saveIcs(buildIcs(selected), `${meetingTitle}.ics`);
        if (saved) {
          didExport = true;
          showBanner('Kalenderdatei (.ics) gespeichert', 'success');
        }
      } catch (e) {
        showBanner(errorMessage(e), 'error');
      }
    });

    const openAppBtn = el('button');
    openAppBtn.type = 'button';
    setButtonContent(openAppBtn, 'external-link', 'In Kalender-App öffnen (.ics)');
    openAppBtn.addEventListener('click', async () => {
      const selected = selectedDrafts();
      if (!selected.length) {
        showBanner('Bitte mindestens einen Termin auswählen', 'info');
        return;
      }
      try {
        await vd.openIcsInCalendarApp(buildIcs(selected), selected[0]?.title || meetingTitle);
        didExport = true;
        showBanner('Termin in Standard-Kalender-App geöffnet', 'success');
      } catch (e) {
        showBanner(errorMessage(e), 'error');
      }
    });

    leftExportGroup.append(icsBtn, openAppBtn);

    const closeBtn = el('button', 'Schließen');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => dialog.close());

    exportRow.append(leftExportGroup, closeBtn);
    footer.append(appleRow, exportRow);

    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(didExport);
    });

    dialog.showModal();
  });
}
