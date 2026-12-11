import { revokeSession, signIn, type PlayerSession } from './session.ts';
import { CampaignQueue, ProgressRequestError, campaignLevels, loadProgress, saveCompletedRun, type CampaignProgress, type CompletedRun } from './progress.ts';

const mainMenu = document.querySelector<HTMLElement>('#main-menu')!;
const playButton = document.querySelector<HTMLButtonElement>('#menu-play')!;
const accountStatus = document.querySelector<HTMLParagraphElement>('#account-status')!;
const progressStatus = document.querySelector<HTMLParagraphElement>('#progress-status')!;
const loginButton = document.querySelector<HTMLButtonElement>('#open-login')!;
const signOutButton = document.querySelector<HTMLButtonElement>('#sign-out')!;
const dialog = document.querySelector<HTMLDialogElement>('#registration')!;
const form = document.querySelector<HTMLFormElement>('#registration-form')!;
const username = document.querySelector<HTMLInputElement>('#registration-username')!;
const password = document.querySelector<HTMLInputElement>('#registration-password')!;
const status = document.querySelector<HTMLParagraphElement>('#registration-status')!;
const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
const heading = document.querySelector<HTMLHeadingElement>('#registration-title')!;
const title = heading.querySelector('canvas')!;
const registrationArt = document.createElement('canvas');
const switchPrompt = document.querySelector<HTMLSpanElement>('#registration-switch-prompt')!;
const switchButton = document.querySelector<HTMLButtonElement>('#registration-switch')!;
const hints = [document.querySelector('#username-hint')!, document.querySelector('#password-hint')!] as HTMLElement[];
let mode: 'register' | 'login' = 'login';
let pending: AbortController | undefined;
let session: PlayerSession | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
let campaign: CampaignProgress | undefined;
let syncingSession: PlayerSession | undefined;
let restartAsGuest = false;
const queuedRuns = new CampaignQueue(() => localStorage);

const BUTTON_WIDTH = 140;
const BUTTON_HEIGHT = 56;
const SIGN_UP_GLYPHS = [
  { x: 113, y: 71, width: 15, height: 17 }, // S from OPTIONS
  { x: 62, y: 71, width: 15, height: 17 },  // I from OPTIONS
  { x: 96, y: 71, width: 15, height: 17 },  // N from OPTIONS
  { x: 45, y: 125, width: 20, height: 22 }, // U from QUIT
  { x: 18, y: 12, width: 20, height: 22 },  // P from PLAY
] as const;

export function drawRegistrationArt(atlas: CanvasImageSource, completed: CanvasImageSource, menu: HTMLImageElement): void {
  const canvas = registrationArt;
  canvas.width = BUTTON_WIDTH * 3;
  canvas.height = BUTTON_HEIGHT;
  const image = canvas.getContext('2d')!;
  image.imageSmoothingEnabled = false;
  const loginCanvas = loginButton.querySelector('canvas')!;
  loginCanvas.width = canvas.width;
  loginCanvas.height = canvas.height;
  const loginImage = loginCanvas.getContext('2d')!;
  loginImage.imageSmoothingEnabled = false;

  const panel = document.createElement('canvas');
  const topBeam = 23;
  const planks = 94;
  panel.width = menu.naturalWidth;
  panel.height = topBeam + menu.naturalHeight - planks;
  const board = panel.getContext('2d')!;
  // Join the original top beam to the planks below the baked-in MENU title.
  board.drawImage(menu, 0, 0, panel.width, topBeam, 0, 0, panel.width, topBeam);
  board.drawImage(menu, 0, planks, panel.width, panel.height - topBeam, 0, topBeam, panel.width, panel.height - topBeam);
  const boardImage = `url(${panel.toDataURL()})`;
  dialog.style.setProperty('--registration-board', boardImage);
  mainMenu.style.setProperty('--registration-board', boardImage);

  const plate = document.createElement('canvas');
  plate.width = BUTTON_WIDTH;
  plate.height = BUTTON_HEIGHT;
  const plateImage = plate.getContext('2d')!;

  const glyph = document.createElement('canvas');
  glyph.width = 23;
  glyph.height = 24;
  const letter = glyph.getContext('2d')!;
  // Use the G from GAME COMPLETED and match each button state's palette.
  letter.drawImage(completed, 79, 29, 23, 24, 0, 0, 23, 24);
  const original = letter.getImageData(0, 0, glyph.width, glyph.height).data;
  const pixels = letter.createImageData(glyph.width, glyph.height);

  for (let state = 0; state < 3; state++) {
    const frameX = state * BUTTON_WIDTH;
    const shift = state === 2 ? 4 : 0;
    image.drawImage(atlas, frameX, 0, BUTTON_WIDTH, BUTTON_HEIGHT, frameX, 0, BUTTON_WIDTH, BUTTON_HEIGHT);
    // The gap between L and A contains a clean strip of the original button.
    image.drawImage(atlas, frameX + 70, 12, 1, 26, frameX + 18, 12, 102, 26);
    plateImage.clearRect(0, 0, BUTTON_WIDTH, BUTTON_HEIGHT);
    plateImage.drawImage(canvas, frameX, 0, BUTTON_WIDTH, BUTTON_HEIGHT, 0, 0, BUTTON_WIDTH, BUTTON_HEIGHT);
    const art = `url(${plate.toDataURL()})`;
    dialog.style.setProperty(`--registration-button-${state}`, art);
    mainMenu.style.setProperty(`--registration-button-${state}`, art);
    SIGN_UP_GLYPHS.forEach(({ x, y, width, height }, index) => {
      const left = [17, 34, 68, 91, 108][index];
      image.drawImage(atlas, frameX + x, y + shift, width, height, frameX + left, 14 + shift, 15, 17);
    });

    const colors = new Map<number, number[]>([
      [0x33323d, [51, 50, 61]],
      [0xf0c088, state ? [243, 207, 172] : [240, 192, 136]],
      [0xdd8f61, state ? [228, 177, 153] : [221, 143, 97]],
      [0xd4645a, state ? [224, 156, 151] : [212, 100, 90]],
    ]);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const rgb = (original[i] << 16) | (original[i + 1] << 8) | original[i + 2];
      const color = colors.get(rgb);
      pixels.data.set(color ? [...color, 255] : [0, 0, 0, 0], i);
    }
    letter.putImageData(pixels, 0, 0);
    image.drawImage(glyph, frameX + 51, 14 + shift, 15, 17);
    loginImage.drawImage(canvas, frameX, 0, BUTTON_WIDTH, BUTTON_HEIGHT, frameX, 0, BUTTON_WIDTH, BUTTON_HEIGHT);
    loginImage.drawImage(plate, 91, 12, 32, 26, frameX + 91, 12, 32, 26);
    loginImage.drawImage(canvas, frameX + 34, 14 + shift, 15, 17, frameX + 91, 14 + shift, 15, 17);
    loginImage.drawImage(canvas, frameX + 68, 14 + shift, 15, 17, frameX + 108, 14 + shift, 15, 17);
  }

  title.width = BUTTON_WIDTH;
  title.height = BUTTON_HEIGHT;
}

function endSession(message = 'Session expired. Playing as guest.'): void {
  session = undefined;
  campaign = undefined;
  restartAsGuest = true;
  updatePlayButton();
  progressStatus.textContent = '';
  clearTimeout(expiry);
  expiry = undefined;
  loginButton.hidden = false;
  signOutButton.hidden = true;
  accountStatus.textContent = message;
}

signOutButton.addEventListener('click', async () => {
  const current = session;
  if (!current) return;
  const localNotice = 'Signed out. Playing as guest.';
  endSession(localNotice);
  loginButton.focus();
  try {
    await revokeSession(current.token);
  } catch {
    if (!session && accountStatus.textContent === localNotice) {
      accountStatus.textContent = 'Signed out here. Could not end the server session.';
    }
  }
});

export function refreshAccountSession(): void {
  if (!session) return;
  const current = session;
  if (current.expiresAt <= Date.now()) {
    endSession();
    return;
  }
  if (syncingSession !== current) void synchronizeCampaign(current);
}

function campaignStartIndex(): number | undefined {
  if (!session) return undefined;
  return Math.max(0, campaignLevels.indexOf(campaign?.nextLevelId ?? ''));
}

export function takeMenuStartIndex(): number | undefined {
  const index = campaignStartIndex() ?? (restartAsGuest ? 0 : undefined);
  restartAsGuest = false;
  return index;
}

export function currentRunOwner(): string | undefined {
  return session && session.expiresAt > Date.now() ? session.account.id : undefined;
}

export function recordCampaignWin(run: CompletedRun): void {
  queuedRuns.add(run);
  if (currentRunOwner() === run.accountId) refreshAccountSession();
}

function updatePlayButton(): void {
  const continuing = !!campaign?.clearedLevelIds.length && (campaignStartIndex() ?? 0) > 0;
  playButton.classList.toggle('continue', continuing);
  playButton.textContent = continuing ? 'Continue' : '';
  playButton.setAttribute('aria-label', continuing ? 'Continue' : 'Play');
  playButton.disabled = !!session && syncingSession === session &&
    (!campaign || !!queuedRuns.next(session.account.id));
}

async function synchronizeCampaign(current: PlayerSession): Promise<void> {
  const restorePlayFocus = document.activeElement === playButton;
  syncingSession = current;
  updatePlayButton();
  progressStatus.textContent = queuedRuns.next(current.account.id) ? 'Syncing progress…' : 'Loading progress…';
  try {
    if (!campaign || !queuedRuns.next(current.account.id)) {
      const loaded = await loadProgress(current.token);
      if (session !== current) return;
      campaign = loaded;
      updatePlayButton();
    }
    let run: CompletedRun | undefined;
    while (session === current && (run = queuedRuns.next(current.account.id))) {
      const saved = await saveCompletedRun(current.token, run);
      queuedRuns.remove(run);
      if (session === current) {
        campaign = saved;
        updatePlayButton();
      }
    }
    if (session === current) progressStatus.textContent = '';
  } catch (error) {
    if (session !== current) return;
    if (error instanceof ProgressRequestError && error.status === 401) endSession();
    else progressStatus.textContent = queuedRuns.next(current.account.id)
      ? 'Progress sync pending.'
      : 'Could not load online progress.';
  } finally {
    if (syncingSession === current) syncingSession = undefined;
    updatePlayButton();
    if (restorePlayFocus && !mainMenu.hidden && document.activeElement === document.body) playButton.focus();
  }
}

window.addEventListener('online', refreshAccountSession);

function showAccountForm(nextMode: 'register' | 'login'): void {
  pending?.abort();
  pending = undefined;
  mode = nextMode;
  const registering = mode === 'register';
  const label = registering ? 'Sign up' : 'Sign in';
  heading.setAttribute('aria-label', label);
  const image = title.getContext('2d')!;
  image.clearRect(0, 0, BUTTON_WIDTH, BUTTON_HEIGHT);
  const art = registering ? registrationArt : loginButton.querySelector('canvas')!;
  image.drawImage(art, 0, 0, BUTTON_WIDTH, BUTTON_HEIGHT, 0, 0, BUTTON_WIDTH, BUTTON_HEIGHT);
  password.value = '';
  username.minLength = registering ? 3 : 0;
  password.minLength = registering ? 12 : 0;
  password.autocomplete = registering ? 'new-password' : 'current-password';
  [username, password].forEach((input, index) => {
    const hint = hints[index];
    hint.hidden = !registering;
    if (registering) input.setAttribute('aria-describedby', hint.id);
    else input.removeAttribute('aria-describedby');
  });
  submit.textContent = registering ? 'Create account' : 'Sign in';
  switchPrompt.textContent = registering ? 'Already have an account?' : 'New here?';
  switchButton.textContent = registering ? 'Sign in' : 'Create an account';
  submit.disabled = false;
  status.textContent = '';
  if (!dialog.open) dialog.showModal();
  (username.value ? password : username).focus();
}

loginButton.addEventListener('click', () => {
  form.reset();
  showAccountForm('login');
});
switchButton.addEventListener('click', () => showAccountForm(mode === 'login' ? 'register' : 'login'));
document.querySelector('#close-registration')!.addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  pending?.abort();
  password.value = '';
});
// Phaser also handles mouse and touch events on window, outside its canvas.
for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchcancel']) {
  dialog.addEventListener(type, event => event.stopPropagation());
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;

  const request = new AbortController();
  pending = request;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10000)]);
  submit.disabled = true;
  status.textContent = mode === 'login' ? 'Signing in…' : 'Creating account…';
  try {
    if (mode === 'login') {
      const next = await signIn(username.value, password.value, signal);
      if (request.signal.aborted) return;
      if (!next) {
        status.textContent = 'Sign-in failed. Check your username and password.';
        return;
      }
      clearTimeout(expiry);
      session = next;
      campaign = undefined;
      expiry = setTimeout(endSession, Math.max(0, next.expiresAt - Date.now()));
      accountStatus.textContent = `Signed in as ${next.account.username}`;
      loginButton.hidden = true;
      signOutButton.hidden = false;
      dialog.close();
      playButton.focus();
      refreshAccountSession();
      return;
    }

    const response = await fetch('/v1/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.value, password: password.value }),
      signal,
    });
    if (request.signal.aborted) return;

    if (response.status === 201) {
      showAccountForm('login');
      status.textContent = 'Account created. Sign in to continue.';
    } else if (response.status === 409) {
      status.textContent = 'That username is already taken.';
    } else if (response.status === 400) {
      status.textContent = 'Check the username and password requirements.';
    } else {
      status.textContent = 'Could not create your account. Try again.';
    }
  } catch {
    if (!request.signal.aborted) status.textContent = 'Could not complete the request. Try again.';
  } finally {
    if (pending === request) {
      pending = undefined;
      submit.disabled = false;
    }
  }
});
