export const registrationButton = document.querySelector<HTMLButtonElement>('#open-registration')!;
const dialog = document.querySelector<HTMLDialogElement>('#registration')!;
const form = document.querySelector<HTMLFormElement>('#registration-form')!;
const username = document.querySelector<HTMLInputElement>('#registration-username')!;
const password = document.querySelector<HTMLInputElement>('#registration-password')!;
const status = document.querySelector<HTMLParagraphElement>('#registration-status')!;
const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;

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
  const canvas = registrationButton.querySelector('canvas')!;
  canvas.width = BUTTON_WIDTH * 3;
  canvas.height = BUTTON_HEIGHT;
  const image = canvas.getContext('2d')!;
  image.imageSmoothingEnabled = false;

  const panel = document.createElement('canvas');
  const topBeam = 23;
  const planks = 94;
  panel.width = menu.naturalWidth;
  panel.height = topBeam + menu.naturalHeight - planks;
  const board = panel.getContext('2d')!;
  // Join the original top beam to the planks below the baked-in MENU title.
  board.drawImage(menu, 0, 0, panel.width, topBeam, 0, 0, panel.width, topBeam);
  board.drawImage(menu, 0, planks, panel.width, panel.height - topBeam, 0, topBeam, panel.width, panel.height - topBeam);
  dialog.style.setProperty('--registration-board', `url(${panel.toDataURL()})`);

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
    dialog.style.setProperty(`--registration-button-${state}`, `url(${plate.toDataURL()})`);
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
  }

  const title = dialog.querySelector<HTMLCanvasElement>('h2 canvas')!;
  title.width = BUTTON_WIDTH;
  title.height = BUTTON_HEIGHT;
  title.getContext('2d')!.drawImage(canvas, 0, 0, BUTTON_WIDTH, BUTTON_HEIGHT, 0, 0, BUTTON_WIDTH, BUTTON_HEIGHT);
}

registrationButton.addEventListener('click', () => dialog.showModal());
document.querySelector('#close-registration')!.addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => { password.value = ''; });
// Phaser also handles mouse and touch events on window, outside its canvas.
for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchcancel']) {
  dialog.addEventListener(type, event => event.stopPropagation());
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;

  submit.disabled = true;
  status.textContent = 'Creating account…';
  try {
    const response = await fetch('/v1/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.value, password: password.value }),
      signal: AbortSignal.timeout(10000),
    });

    if (response.status === 201) {
      form.reset();
      status.textContent = 'Account created. Close this window to play.';
    } else if (response.status === 409) {
      status.textContent = 'That username is already taken.';
    } else if (response.status === 400) {
      status.textContent = 'Check the username and password requirements.';
    } else {
      status.textContent = 'Could not create your account. Try again.';
    }
  } catch {
    status.textContent = 'No response from the server. Try again.';
  } finally {
    submit.disabled = false;
  }
});
