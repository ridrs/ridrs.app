// SPDX-License-Identifier: AGPL-3.0-or-later

import type { DataSourceStatus } from '@ridrs/contracts';
import type { Messages } from './en.ts';

/** The settings' texts in German (ADR 0072). */
export const de: Messages = {
  title: 'Einstellungen',
  intro: 'Jede Änderung gilt sofort.',
  basics: 'Grundlagen',
  units: 'Einheiten',
  metric: 'Metrisch',
  imperial: 'Imperial',
  language: 'Sprache',
  sounds: 'Töne',
  on: 'An',
  off: 'Aus',
  advanced: 'Erweitert',
  reset: 'Auf Standard zurücksetzen',
  smoothing: 'Leistungsglättung',
  seconds: (n: number) => `${n} s`,
  frameRate: 'Bildrate',
  showFrameRate: 'Bildrate anzeigen',
  shown: 'Sichtbar',
  hidden: 'Verborgen',
  about: 'Über ridrs',
  appName: 'ridrs',
  version: (version: string) => `Version ${version}`,
  licensedUnder: 'Lizenziert unter der GNU AGPL v3 oder neuer',
  sourceCode: 'Quellcode',
  licensesAndCredits: 'Lizenzen & Danksagungen',
  licensesIntro:
    'ridrs ist freie Software. Hier stehen die Komponenten und Inhalte Dritter, die es enthält, jeweils mit ihrer Lizenz.',
  loading: 'Lädt…',
  back: 'Zurück',
  appEntry: 'ridrs selbst',
  contentSection: 'Drittinhalte',
  componentsSection: 'Komponenten',
  contentBy: (author: string) => `Von ${author}`,
  licenseName: (license: string) => `Lizenz: ${license}`,
  trainer: 'Trainer',
  shifting: 'Virtuelle Gänge',
  shiftingApp: 'ridrs (FTMS)',
  shiftingTrainer: 'Trainer (Zwift)',
  shiftingStatus: (
    chosen: 'app' | 'trainer',
    active: 'app' | 'trainer',
    zwift: 'idle' | 'not-offered' | 'handshaking' | 'ready' | 'no-answer' | 'gears-out-of-range',
    connected: boolean,
  ) => {
    if (chosen === 'app') {
      return 'ridrs schaltet die Gänge und schickt dem Trainer die Last über FTMS.';
    }
    if (!connected) {
      return 'Der Trainer schaltet die Gänge selbst, sobald ein Trainer verbunden ist.';
    }
    if (active === 'trainer') {
      return 'Der Trainer schaltet die Gänge selbst (Zwift-Protokoll); seine Geschwindigkeit ist die Fahrtgeschwindigkeit.';
    }
    return {
      idle: 'Warte auf den Trainer.',
      handshaking: 'Verbinde mit dem eigenen Schalten des Trainers …',
      ready: 'Warte auf den Trainer.',
      'not-offered': 'Dieser Trainer bietet kein Zwift-Schalten an: ridrs schaltet die Gänge stattdessen über FTMS.',
      'no-answer': 'Der Trainer hat den Zwift-Handshake nicht beantwortet: ridrs schaltet die Gänge stattdessen über FTMS.',
      'gears-out-of-range': 'Dein Fahrrad hat Gänge außerhalb des Zwift-Bereichs (0,75 bis 5,49): ridrs schaltet die Gänge stattdessen über FTMS.',
    }[zwift];
  },
  freewheel: 'Virtueller Freilauf',
  freewheelOff: 'Die Leistung treibt das virtuelle Rad immer an, wie bisher.',
  freewheelOn:
    'Ausrollen ist echt: Sind die Pedale langsamer als das virtuelle Rad, treibt deine Leistung es nicht an, und der Trainer bekommt seine leichteste Last; holen sie auf, kommt die Last zurück. Vorläufig: modelliert, noch nicht an einem Trainer getestet.',
  compensationNeeds: 'Nur wenn der Trainer selbst schaltet und der virtuelle Freilauf an ist.',
  trainerOnly: 'Nur wenn der Trainer selbst schaltet (Zwift).',
  waitingForTrainerShifting: 'An. Wirkt, sobald der Trainer die Gänge selbst schaltet.',
  compensationWaitingForFreewheel: 'An, wirkt aber nur mit eingeschaltetem virtuellem Freilauf.',
  compensation: 'Trägheitsausgleich',
  compensationOff: 'Das Schwungrad des Trainers gibt die Trägheit, wie bisher.',
  compensationOn:
    'Bergab, solange du beschleunigst, gibt ridrs den Widerstand dazu, den die fehlende Trägheit des Trainers gäbe, damit hartes Treten im harten Gang nicht davonläuft. Nur wenn der Trainer selbst schaltet und der virtuelle Freilauf an ist. Experimentell, und das Modell zeigt nicht, dass es hilft; probiere es nur, wenn dein Trainer keine Trägheit emuliert.',
  catchUp: 'Einkuppelhilfe',
  catchUpOff:
    'Nach dem Hochschalten belasten die Pedale die Beine erst wieder, wenn sie das Rad eingeholt haben, wie auf der Straße.',
  catchUpOn:
    'Nach dem Hochschalten schickt ridrs dem Trainer etwas mehr Steigung, solange deine Pedale langsamer sind als das Rad. So wird das Rad früher langsamer und der Widerstand kommt früher zurück. Das Rad wird dabei etwas langsamer als auf der Straße. Experimentell.',
  catchUpWaitingForFreewheel: 'An, wirkt aber nur mit ausgeschaltetem virtuellem Freilauf.',
  dataSources: 'Datenquellen',
  athleteProfile: 'Athletenprofil',
  plannedWorkouts: 'Geplante Trainings',
  workoutLibrary: 'Trainingsbibliothek',
  rideUploads: 'Fahrten-Uploads',
  allReadOnly: 'alle Anbieter, nur lesbar',
  thisDevice: 'ridrs (dieses Gerät)',
  status: (status: DataSourceStatus, loadedAt?: string) =>
    ({
      ready: 'Bereit',
      offline: loadedAt === undefined ? 'Offline' : `Offline · zuletzt geladen ${loadedAt}`,
      unavailable: 'Nicht verfügbar',
      loading: 'Lädt …',
    })[status],
  riding: 'Eine Fahrt läuft: Eine neue Quelle gilt ab der nächsten Fahrt.',
  placeholder:
    'Einheiten, Töne und Glättung werden noch nicht ausgewertet; die Fahrt bleibt bei metrischen Einheiten.',
  mediaPlace: {
    title: 'Heruntergeladene Medien',
    intro:
      'Hier speichert ridrs Videos und Musik. An einen neuen Ort ziehen alle Medien sofort um; du kannst sie währenddessen weiter nutzen.',
    device: 'Auf diesem Gerät',
    folder: 'In deinem Ordner',
    choose: 'Ordner wählen…',
    useDevice: 'Zurück auf dieses Gerät',
    moveOn: 'Rest verschieben',
    moving: 'Die Medien werden hierher verschoben. Den Fortschritt siehst du unter Jobs.',
    rest: 'Einige Medien liegen noch am vorigen Ort. Du kannst sie von dort weiter nutzen.',
    notConnected: 'Nicht verbunden. Schließ das Laufwerk an und starte ridrs neu.',
  },
  connections: 'Verbundene Dienste',
  connectionsIntro:
    'Verbinde die Dienste, aus denen ridrs Profil, Plan und Fahrten liest und an die es fertige Fahrten hochlädt.',
  tabs: { general: 'Allgemein', connections: 'Daten & Verbindungen', controller: 'Controller', plugins: 'Plugins' },
  plugins: {
    intro: 'Die Plugins von ridrs und die, die du installiert hast. Zieh das ZIP eines Plugins auf das Fenster, um es zu installieren.',
    bundled: 'Teil von ridrs',
    installed: 'installiert',
    locked: 'bleibt an',
    startsNext: 'startet beim nächsten Start',
    stopsNext: 'stoppt beim nächsten Start',
    neededBy: (ids: string) => `gebraucht von ${ids}`,
    programs: (names: string) => `startet ${names}`,
    pending: 'Wirkt beim nächsten Start',
    reload: 'Neu laden',
    remove: 'Entfernen',
    removeOf: (name: string) => `${name} entfernen`,
  },
  controller: {
    navigation: 'Zwift Ride: Menüs',
    intro:
      'Welche Taste des Controllers für welche Taste der Tastatur steht. Wähle einen Befehl und drücke dann die Taste am Controller.',
    command: 'Befehl',
    button: 'Taste',
    commands: {
      up: 'Hoch',
      down: 'Runter',
      left: 'Links',
      right: 'Rechts',
      confirm: 'Bestätigen (Enter)',
      back: 'Zurück (Escape)',
    },
    buttonNames: {
      left: 'Links',
      up: 'Hoch',
      right: 'Rechts',
      down: 'Runter',
      a: 'A',
      b: 'B',
      y: 'Y',
      z: 'Z',
      'shift-up-left': 'Hochschalten, links',
      'shift-down-left': 'Runterschalten, links',
      'power-up-left': 'Power-up, links',
      'on-off-left': 'Ein/Aus, links',
      'shift-up-right': 'Hochschalten, rechts',
      'shift-down-right': 'Runterschalten, rechts',
      'power-up-right': 'Power-up, rechts',
      'on-off-right': 'Ein/Aus, rechts',
    },
    slot: (command: string, button: string) => `${command}: ${button}`,
    waitingFor: (command: string) => `${command}: drücke eine Taste am Controller`,
    pressButton: 'Taste drücken …',
    change: 'Ändern',
    cancelHint: 'Esc: abbrechen',
    bound: (command: string, button: string) => `${command} liegt jetzt auf ${button}.`,
    swapped: (command: string, button: string, other: string, otherButton: string) =>
      `${command} liegt jetzt auf ${button}; ${other} ist auf ${otherButton} gewechselt.`,
    notBindable: (button: string) => `${button} behält seine Funktion beim Fahren. Drücke eine andere Taste.`,
    reset: 'Standard wiederherstellen',
    resetDone: 'Der Controller hat wieder seine Standardbelegung.',
    ride: 'Zwift Ride: Fahren',
    rideIntro: 'Diese Tasten behalten beim Fahren ihre Funktion.',
    fixed: {
      shiftUp: 'Schwerer schalten',
      shiftDown: 'Leichter schalten',
      powerUp: 'ERG-Ziel: senken (links), erhöhen (rechts)',
    },
    fixedHint: 'fest',
  },
};
